// PayLink mock billers: three real HTTP servers, no dependencies.
//  ElectroCo :4001  REST/JSON, fast, can delay 12s
//  AquaCo    :4002  XML, 2-4s, error codes, rejects amount > bill
//  TopUpNet  :4003  replies ACCEPTED, then calls back (can duplicate)
// Switches: env vars at start, or at runtime via POST /__control (JSON body).
import http from "http";

const state = {
  electro: { delayMs: Number(process.env.ELECTRO_DELAY_MS || 0), failNext: 0 },
  aqua: { failCode: process.env.AQUA_FAIL_CODE || "", billAmount: 80.0 },
  topup: {
    callbackUrl:
      process.env.TOPUPNET_CALLBACK_URL || "http://app:3000/callbacks/topupnet",
    callbackDelayMs: Number(process.env.TOPUPNET_CALLBACK_DELAY_MS || 3000),
    duplicateCallbacks: Number(process.env.TOPUPNET_DUPLICATES || 0),
    result: process.env.TOPUPNET_RESULT || "SUCCESS",
  },
};
const seen = { electro: new Map(), aqua: new Map(), topup: new Map() };

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const body = (req) =>
  new Promise((res) => {
    let d = "";
    req.on("data", (c) => (d += c));
    req.on("end", () => res(d));
  });
const send = (res, code, data, type = "application/json") => {
  res.writeHead(code, { "Content-Type": type });
  res.end(type === "application/json" ? JSON.stringify(data) : data);
};
const xmlTag = (xml, tag) =>
  (xml.match(new RegExp(`<${tag}>([^<]*)</${tag}>`)) || [])[1];
const xmlResp = (code, message, extra = "") =>
  `<?xml version="1.0"?><Response><Code>${code}</Code><Message>${message}</Message>${extra}</Response>`;
const lastSegment = (url) => decodeURIComponent(url.split("/")[2] || "");

function control(name, cfg) {
  return async (req, res) => {
    Object.assign(cfg, JSON.parse((await body(req)) || "{}"));
    send(res, 200, { biller: name, state: cfg });
  };
}

// ---------- ElectroCo (JSON) ----------
http
  .createServer(async (req, res) => {
    const s = state.electro;
    if (req.url === "/health") return send(res, 200, { ok: true });
    if (req.url === "/__control" && req.method === "POST")
      return control("electroco", s)(req, res);
    const data = JSON.parse((await body(req)) || "{}");
    if (req.url === "/inquiry" && req.method === "POST") {
      await sleep(50);
      return send(res, 200, {
        amountDue: "125.50",
        reference: `ECO-${data.serviceId}`,
      });
    }
    if (req.method === "GET" && req.url.startsWith("/payments/")) {
      const prev = seen.electro.get(lastSegment(req.url));
      return prev
        ? send(res, 200, prev)
        : send(res, 404, { status: "NOT_FOUND" });
    }
    if (req.url === "/payments" && req.method === "POST") {
      if (s.delayMs) await sleep(s.delayMs);
      if (s.failNext > 0) {
        s.failNext--;
        return send(res, 500, { status: "ERROR", message: "internal error" });
      }
      const prev = seen.electro.get(data.paymentReference);
      if (prev) return send(res, 200, { ...prev, duplicate: true });
      const out = {
        status: "SUCCESS",
        reference: `ECO-${data.paymentReference}`,
        amount: data.amount,
      };
      seen.electro.set(data.paymentReference, out);
      return send(res, 200, out);
    }
    send(res, 404, { error: "not found" });
  })
  .listen(4001);

// ---------- AquaCo (XML) ----------
http
  .createServer(async (req, res) => {
    const s = state.aqua;
    const X = "application/xml";
    if (req.url === "/health") return send(res, 200, { ok: true });
    if (req.url === "/__control" && req.method === "POST")
      return control("aquaco", s)(req, res);
    const xml = await body(req);
    await sleep(2000 + Math.random() * 2000); // 2-4 s
    if (s.failCode)
      return send(res, 200, xmlResp(s.failCode, "Forced failure"), X);
    if (req.url === "/inquiry") {
      return send(
        res,
        200,
        xmlResp(
          "00",
          "OK",
          `<AmountDue>${s.billAmount.toFixed(2)}</AmountDue><Reference>AQUA-${xmlTag(xml, "ServiceId")}</Reference>`,
        ),
        X,
      );
    }
    if (req.url === "/status") {
      const ref = xmlTag(xml, "PaymentReference");
      return seen.aqua.has(ref)
        ? send(
            res,
            200,
            xmlResp("00", "Paid", `<Reference>AQUA-${ref}</Reference>`),
            X,
          )
        : send(res, 200, xmlResp("03", "Payment not found"), X);
    }
    if (req.url === "/payments") {
      const amount = Number(xmlTag(xml, "Amount"));
      const ref = xmlTag(xml, "PaymentReference");
      if (!(amount > 0))
        return send(res, 200, xmlResp("02", "Invalid amount"), X);
      if (amount > s.billAmount)
        return send(res, 200, xmlResp("01", "Amount exceeds bill"), X);
      seen.aqua.set(ref, true);
      return send(
        res,
        200,
        xmlResp("00", "Paid", `<Reference>AQUA-${ref}</Reference>`),
        X,
      );
    }
    send(res, 404, xmlResp("99", "Not found"), X);
  })
  .listen(4002);

// ---------- TopUpNet (async + callback) ----------
http
  .createServer(async (req, res) => {
    const s = state.topup;
    if (req.url === "/health") return send(res, 200, { ok: true });
    if (req.url === "/__control" && req.method === "POST")
      return control("topupnet", s)(req, res);
    const data = JSON.parse((await body(req)) || "{}");
    if (req.url === "/inquiry" && req.method === "POST") {
      return send(res, 200, {
        amountDue: "50.00",
        reference: `TOPUP-${data.serviceId}`,
      });
    }
    if (req.method === "GET" && req.url.startsWith("/topup/")) {
      const ref = lastSegment(req.url);
      const st = seen.topup.get(ref);
      return st
        ? send(res, 200, { status: st, reference: `TOPUP-${ref}` })
        : send(res, 404, { status: "NOT_FOUND" });
    }
    if (req.url === "/topup" && req.method === "POST") {
      const reference = `TOPUP-${data.paymentReference}`;
      if (!seen.topup.has(data.paymentReference)) {
        seen.topup.set(data.paymentReference, "PENDING");
        setTimeout(async () => {
          seen.topup.set(data.paymentReference, s.result);
          const payload = JSON.stringify({
            reference,
            paymentReference: data.paymentReference,
            status: s.result,
          });
          for (let i = 0; i < 1 + s.duplicateCallbacks; i++) {
            try {
              await fetch(s.callbackUrl, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: payload,
              });
            } catch (e) {
              console.error("callback failed", e.message);
            }
          }
        }, s.callbackDelayMs);
      }
      return send(res, 202, { status: "ACCEPTED", reference });
    }
    send(res, 404, { error: "not found" });
  })
  .listen(4003);

console.log("Mock billers up: ElectroCo 4001, AquaCo 4002, TopUpNet 4003");
