// NFR Performance: 100 payments per second for one minute, against the mocks.
// Payments start on a fixed schedule, whatever the answers do, so a slow system
// cannot lower the load. Afterwards every balance is compared with the payments.
//   node scripts/load-test.mjs
//   RATE=50 SECONDS=10 node scripts/load-test.mjs
import { randomUUID } from "node:crypto";
import {
  createCustomer,
  getBalance,
  api,
  must,
  payBill,
  seededService,
  toCents,
} from "./lib.mjs";

const RATE = Number(process.env.RATE ?? 100);
const SECONDS = Number(process.env.SECONDS ?? 60);
const TOTAL = RATE * SECONDS;
const TOP_UP = "100.00";
const BILL = "10.00";
// The velocity rule allows 5 payments per customer in 60 seconds. With 4 each,
// the test measures payments and not the fraud rule.
const CUSTOMERS = Math.ceil(TOTAL / 4);
// Every 20th request is sent twice with one idempotency key (NFR Correctness).
const DUPLICATE_EVERY = 20;

async function inBatches(count, size, work) {
  const results = [];
  let next = 0;
  await Promise.all(
    Array.from({ length: size }, async () => {
      while (next < count) {
        const index = next++;
        results[index] = await work(index);
      }
    }),
  );
  return results;
}

const services = await Promise.all(
  ["ELECTROCO", "AQUACO", "TOPUPNET"].map(seededService),
);
console.log(`Creating ${CUSTOMERS} customers...`);
const customers = await inBatches(CUSTOMERS, 16, () => createCustomer(TOP_UP));

console.log(`Sending ${RATE} payments per second for ${SECONDS} seconds...`);
const latencies = [];
const errors = [];
const payments = [];
let duplicates = 0;
let duplicateProblems = 0;

async function send(index) {
  const customer = customers[index % CUSTOMERS];
  const service = services[index % services.length];
  const key = randomUUID();
  const repeated = index % DUPLICATE_EVERY === 0;
  const sentAt = performance.now();
  const attempts = await Promise.all(
    Array.from({ length: repeated ? 2 : 1 }, () =>
      payBill(customer.token, service, BILL, key).catch((error) => ({
        status: 0,
        data: error.message,
      })),
    ),
  );
  latencies.push(performance.now() - sentAt);

  const accepted = attempts.filter(({ status }) => status === 201);
  if (accepted.length === 0) errors.push(attempts[0]);
  else payments.push({ customer, ...accepted[0].data });
  if (repeated) {
    duplicates++;
    const ids = new Set(accepted.map(({ data }) => data.paymentId));
    // The second request may also be told that the first is still running.
    const others = attempts.filter(({ status }) => ![201, 409].includes(status));
    if (ids.size > 1 || others.length > 0) duplicateProblems++;
  }
}

const start = performance.now();
const running = [];
for (let index = 0; index < TOTAL; index++) {
  const wait = start + (index * 1000) / RATE - performance.now();
  if (wait > 1) await new Promise((resolve) => setTimeout(resolve, wait));
  running.push(send(index));
}
const sendSeconds = (performance.now() - start) / 1000;
await Promise.all(running);
const finishSeconds = (performance.now() - start) / 1000;

console.log("Waiting for callbacks, then checking every balance...");
const deadline = Date.now() + 120000;
const statuses = {};
let wrongBalances = 0;
let negativeBalances = 0;
let stillHeld = 0;

await inBatches(customers.length, 16, async (index) => {
  const customer = customers[index];
  let balance = await getBalance(customer.token);
  while (toCents(balance.heldBalance) > 0 && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 1000));
    balance = await getBalance(customer.token);
  }
  const mine = must(
    await api("GET", "/payments", { token: customer.token }),
    "List payments",
  );
  let expected = toCents(TOP_UP);
  for (const payment of mine) {
    statuses[payment.status] = (statuses[payment.status] ?? 0) + 1;
    if (payment.status === "Completed") expected -= toCents(payment.totalAmount);
  }
  if (toCents(balance.heldBalance) !== 0) stillHeld++;
  else if (toCents(balance.availableBalance) !== expected) wrongBalances++;
  if (toCents(balance.availableBalance) < 0) negativeBalances++;
});

latencies.sort((a, b) => a - b);
const percentile = (p) =>
  Math.round(latencies[Math.ceil(latencies.length * p) - 1]);
const report = {
  target: `${RATE} payments/s for ${SECONDS} s`,
  payments: TOTAL,
  startedPerSecond: Number((TOTAL / sendSeconds).toFixed(1)),
  allAnsweredAfterSeconds: Number(finishSeconds.toFixed(1)),
  latencyMs: {
    p50: percentile(0.5),
    p95: percentile(0.95),
    p99: percentile(0.99),
  },
  errors: errors.length,
  duplicatedRequests: duplicates,
  duplicateProblems,
  statuses,
  customersStillHeld: stillHeld,
  wrongBalances,
  negativeBalances,
};
console.log(JSON.stringify(report, null, 2));
if (errors.length) console.log("First error:", JSON.stringify(errors[0]));

const passed =
  errors.length === 0 &&
  duplicateProblems === 0 &&
  statuses.Completed === TOTAL &&
  wrongBalances + negativeBalances + stillHeld === 0 &&
  TOTAL / sendSeconds >= RATE * 0.99;
console.log(passed ? "PASS" : "FAIL");
process.exit(passed ? 0 : 1);
