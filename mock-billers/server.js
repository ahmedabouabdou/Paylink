// PayLink mock billers: three real HTTP servers, no dependencies.
//  ElectroCo :4001  REST/JSON, fast, can delay 12s
//  AquaCo    :4002  XML, 2-4s, error codes, rejects amount > bill
//  TopUpNet  :4003  replies ACCEPTED, then calls back (can duplicate)
//  SMS/push  :4004  notification gateway, can be switched off
// Switches: env vars at start, or at runtime via POST /__control (JSON body).
import http from "http";
import { createHmac, timingSafeEqual } from "node:crypto";
const state = {
  electro: {
  delayMs: Number(process.env.ELECTRO_DELAY_MS || 0),
  failNext: 0,
  billAmountPiasters: Number(
    process.env.ELECTRO_BILL_AMOUNT_PIASTERS || 12550
  ),
},
  aqua: { failCode: process.env.AQUA_FAIL_CODE || "", billAmount: 80.0 },
  topup: {
    callbackUrl:
      process.env.TOPUPNET_CALLBACK_URL || "http://app:3000/callbacks/topupnet",
    callbackDelayMs: Number(process.env.TOPUPNET_CALLBACK_DELAY_MS || 3000),
    duplicateCallbacks: Number(process.env.TOPUPNET_DUPLICATES || 0),
    result: process.env.TOPUPNET_RESULT || "SUCCESS",
  },
  gateway: { down: process.env.GATEWAY_DOWN === "true" },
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

function verifyElectroSignature(req, pathname, rawBody) {
  const secret = process.env.ELECTROCO_API_SECRET;
  const timestamp = req.headers["x-electroco-timestamp"];
  const signature = req.headers["x-electroco-signature"];

  if (
    !secret ||
    secret.length < 32 ||
    typeof timestamp !== "string" ||
    typeof signature !== "string" ||
    !/^\d+$/.test(timestamp) ||
    !/^[a-f0-9]{64}$/i.test(signature)
  ) {
    return false;
  }

  const requestTime = Number(timestamp);
  const currentTime = Math.floor(Date.now() / 1000);

  if (
    !Number.isSafeInteger(requestTime) ||
    Math.abs(currentTime - requestTime) > 300
  ) {
    return false;
  }

  const canonicalRequest = [
    req.method.toUpperCase(),
    pathname,
    timestamp,
    rawBody,
  ].join("\n");

  const expected = createHmac("sha256", secret)
    .update(canonicalRequest)
    .digest();

  const received = Buffer.from(signature, "hex");

  return (
    expected.length === received.length &&
    timingSafeEqual(expected, received)
  );
}


// ---------- ElectroCo API v2 (signed JSON / piasters) ----------
http
  .createServer(async (req, res) => {
    const s = state.electro;
    const pathname = new URL(
      req.url || "/",
      "http://localhost"
    ).pathname;

    if (pathname === "/health") {
      return send(res, 200, { ok: true });
    }

    if (pathname === "/__control" && req.method === "POST") {
      return control("electroco", s)(req, res);
    }

    const rawBody = await body(req);

    if (!verifyElectroSignature(req, pathname, rawBody)) {
      return send(res, 401, {
        errorCode: "INVALID_SIGNATURE",
        errorMessage: "Invalid or expired ElectroCo request signature",
      });
    }

    let data = {};

    if (rawBody) {
      try {
        data = JSON.parse(rawBody);
      } catch {
        return send(res, 400, {
          errorCode: "INVALID_JSON",
          errorMessage: "Request body must be valid JSON",
        });
      }
    }

    // Bill inquiry
    if (pathname === "/v2/inquiries" && req.method === "POST") {
      if (
        typeof data.serviceCode !== "string" ||
        typeof data.customerIdentifiers !== "object" ||
        data.customerIdentifiers === null
      ) {
        return send(res, 400, {
          errorCode: "INVALID_INQUIRY",
          errorMessage: "Service code and customer identifiers are required",
        });
      }

      return send(res, 200, {
        billAmountPiasters: s.billAmountPiasters,
        billerInquiryReference: `ECO-V2-INQ-${data.serviceCode}`,
      });
    }

    // Payment status re-query
    if (
      req.method === "GET" &&
      pathname.startsWith("/v2/payments/")
    ) {
      const clientReference = decodeURIComponent(
        pathname.slice("/v2/payments/".length)
      );

      const previous = seen.electro.get(clientReference);

      return previous
        ? send(res, 200, previous)
        : send(res, 404, {
            paymentStatus: "NOT_FOUND",
            errorCode: "PAYMENT_NOT_FOUND",
          });
    }

    // Submit payment
    if (pathname === "/v2/payments" && req.method === "POST") {
      if (
        typeof data.clientReference !== "string" ||
        !data.clientReference ||
        !Number.isSafeInteger(data.amountPiasters) ||
        data.amountPiasters <= 0
      ) {
        return send(res, 400, {
          errorCode: "INVALID_PAYMENT",
          errorMessage: "Invalid payment reference or piaster amount",
        });
      }

      if (s.delayMs) {
        await sleep(s.delayMs);
      }

      if (s.failNext > 0) {
        s.failNext--;

        return send(res, 500, {
          paymentStatus: "UNKNOWN",
          errorCode: "TEMPORARY_ERROR",
          errorMessage: "ElectroCo temporary failure",
        });
      }

      const previous = seen.electro.get(data.clientReference);

      if (previous) {
        return send(res, 200, {
          ...previous,
          duplicate: true,
        });
      }

      const result = {
        paymentStatus: "PAID",
        billerTransactionReference:
          `ECO-V2-${data.clientReference}`,
        amountPiasters: data.amountPiasters,
      };

      seen.electro.set(data.clientReference, result);

      return send(res, 200, result);
    }

    return send(res, 404, {
      errorCode: "NOT_FOUND",
      errorMessage: "ElectroCo v2 endpoint not found",
    });
  })
  .listen(Number(process.env.ELECTROCO_PORT || 4001));
  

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
  .listen(Number(process.env.AQUACO_PORT || 4002));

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
                headers: {
                  "Content-Type": "application/json",
                  "X-TopUpNet-Token": process.env.TOPUPNET_CALLBACK_SECRET || "",
                },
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
  .listen(Number(process.env.TOPUPNET_PORT || 4003));

// ---------- Notification gateway (SMS, email, push) ----------
const delivered = [];
http
  .createServer(async (req, res) => {
    const s = state.gateway;
    if (req.url === "/health") return send(res, 200, { ok: true });
    if (req.url === "/__control" && req.method === "POST")
      return control("gateway", s)(req, res);
    if (req.url === "/messages" && req.method === "GET")
      return send(res, 200, delivered);
    if (req.url === "/messages" && req.method === "POST") {
      const message = JSON.parse((await body(req)) || "{}");
      if (s.down) return send(res, 503, { error: "gateway is down" });
      delivered.push(message);
      if (delivered.length > 1000) delivered.shift();
      return send(res, 202, { accepted: true });
    }
    send(res, 404, { error: "not found" });
  })
  .listen(Number(process.env.GATEWAY_PORT || 4004));

console.log(
  "Mock billers up: ElectroCo, AquaCo, TopUpNet and the notification gateway",
);
