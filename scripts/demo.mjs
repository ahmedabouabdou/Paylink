// End-to-end demonstration of the running stack. It also checks every result,
// so the pipeline uses it as its smoke test and the team can use it in the video.
//   node scripts/demo.mjs
//   PAUSE=1 node scripts/demo.mjs      wait for Enter between the steps
import { randomUUID } from "node:crypto";
import { createInterface } from "node:readline/promises";
import {
  api,
  BASE,
  createCustomer,
  createStaff,
  getBalance,
  loginAdmin,
  must,
  payBill,
  seededService,
} from "./lib.mjs";

const PORTS = {
  electro: process.env.ELECTROCO_PORT || 4001,
  aqua: process.env.AQUACO_PORT || 4002,
  gateway: process.env.GATEWAY_PORT || 4004,
};
let failures = 0;

const check = (name, actual, expected) => {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) failures++;
  console.log(
    `  ${ok ? "PASS" : "FAIL"}  ${name}: ${JSON.stringify(actual)}` +
      (ok ? "" : `, expected ${JSON.stringify(expected)}`),
  );
};

async function step(title) {
  if (process.env.PAUSE) {
    const input = createInterface({ input: process.stdin, output: process.stdout });
    await input.question("\nPress Enter to continue ");
    input.close();
  }
  console.log(`\n== ${title}`);
}

const control = (port, state) =>
  fetch(`http://localhost:${port}/__control`, {
    method: "POST",
    body: JSON.stringify(state),
  });

async function eventually(read, accept, timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await read();
    if (accept(value) || Date.now() > deadline) return value;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
}

const balance = async (account) => {
  const value = await getBalance(account.token);
  return [value.availableBalance, value.heldBalance];
};

const statusOf = async (token, id) =>
  must(await api("GET", `/payments/${id}`, { token }), "Get payment").status;

console.log(`Target: ${BASE}`);
const admin = await loginAdmin();
const [agent, support, customer] = await Promise.all([
  createStaff(admin, "AGENT"),
  createStaff(admin, "SUPPORT"),
  createCustomer("500.00"),
]);
const [electro, aqua, topUp] = await Promise.all(
  ["ELECTROCO", "AQUACO", "TOPUPNET"].map(seededService),
);

await step("Bill inquiry shows the amount, the fee and the total");
const inquiry = must(
  await api("POST", "/payments/inquiry", {
    token: customer.token,
    body: {
      billerId: electro.billerId,
      serviceId: electro.serviceId,
      customerInput: electro.customerInput,
    },
  }),
  "Inquiry",
);
console.log(" ", JSON.stringify(inquiry));

await step("The same payment sent twice is charged once (hard case 1)");
const key = randomUUID();
const [first, second] = [
  await payBill(customer.token, electro, "100.00", key),
  await payBill(customer.token, electro, "100.00", key),
];
check("status", first.data.status, "Completed");
check("same payment", second.data.paymentId === first.data.paymentId, true);
check("balance [available, held]", await balance(customer), ["397.50", "0.00"]);

await step("AquaCo speaks XML and TopUpNet answers later through a callback");
const [water, mobile] = await Promise.all([
  payBill(customer.token, aqua, "40.00"),
  payBill(customer.token, topUp, "100.00"),
]);
check("AquaCo", water.data.status, "Completed");
check("TopUpNet at first", mobile.data.status, "SentToBiller");
check(
  "TopUpNet after the callback",
  await eventually(
    () => statusOf(customer.token, mobile.data.paymentId),
    (status) => status === "Completed",
  ),
  "Completed",
);
check("balance [available, held]", await balance(customer), ["253.50", "0.00"]);

await step("AquaCo refuses a payment: it fails and the money comes back");
await control(PORTS.aqua, { failCode: "01" });
const refused = await payBill(customer.token, aqua, "40.00");
await control(PORTS.aqua, { failCode: "" });
check("status", await statusOf(customer.token, refused.data.paymentId), "Refunded");
console.log("  Reason:", refused.data.reason);
check("balance [available, held]", await balance(customer), ["253.50", "0.00"]);

await step("Money stays held while the result of a payment is Unknown");
await control(PORTS.electro, { failNext: 1 });
const unknown = await payBill(customer.token, electro, "50.00");
check("status", unknown.data.status, "Unknown");
check("balance [available, held]", await balance(customer), ["201.00", "52.50"]);

await step("The customer is told, through RabbitMQ and the worker");
const messages = await eventually(
  async () =>
    must(
      await api("GET", "/notifications", { token: customer.token }),
      "Notifications",
    ),
  (list) => list.length >= 8 && list.every((item) => item.status === "SENT"),
);
check("an SMS and a push for each of 4 payments", messages.length, 8);
console.log(" ", messages[0]?.message);

await step("An agent takes cash, pays for a customer and earns 40% of the fee");
must(
  await api("POST", "/wallet/top-up", {
    token: agent.token,
    headers: { "Idempotency-Key": randomUUID() },
    body: { amount: "500.00" },
  }),
  "Agent top-up",
);
const walkIn = await createCustomer("10.00");
must(
  await api("POST", `/wallet/customers/${walkIn.id}/cash-top-up`, {
    token: agent.token,
    headers: { "Idempotency-Key": randomUUID() },
    body: { amount: "100.00" },
  }),
  "Cash top-up",
);
await payBill(agent.token, electro, "80.00", randomUUID(), walkIn.id);
check("agent", await balance(agent), ["401.00", "0.00"]);
check("customer", await balance(walkIn), ["27.50", "0.00"]);

await step("A completed payment is refunded after support approves it");
const request = must(
  await api("POST", "/refund-requests", {
    token: customer.token,
    body: { paymentId: first.data.paymentId, reason: "Wrong meter number" },
  }),
  "Refund request",
);
must(
  await api("PATCH", `/refund-requests/${request.id}/approve`, {
    token: support.token,
    body: { reason: "Checked with the customer" },
  }),
  "Approve refund",
);
check("balance [available, held]", await balance(customer), ["303.50", "52.50"]);

await step("Support sees the full history of a payment");
const found = must(
  await api("GET", `/payments/reference/${first.data.reference}`, {
    token: support.token,
  }),
  "Search",
);
check(
  "history",
  found.statusHistory.map((item) => item.toStatus),
  ["Initiated", "FundsHeld", "SentToBiller", "Completed"],
);

await step("The administrator sees today's totals per biller");
console.log(
  JSON.stringify(
    must(await api("GET", "/admin/statistics/daily", { token: admin }), "Totals"),
    null,
    2,
  ),
);

console.log(failures ? `\n${failures} checks failed.` : "\nAll checks passed.");
process.exit(failures ? 1 : 0);
