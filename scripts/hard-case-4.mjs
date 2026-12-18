// Hard case 4: concurrent payments, only one fits the balance, the others are Rejected.
// Also checks: no double charge, no negative balance.
//
//   node scripts/hard-case-4.mjs
//   CONCURRENCY=4 node scripts/hard-case-4.mjs     (keep it at 4 or less: velocity limit is 5)
import {
  BASE,
  createCustomer,
  createDemoService,
  getBalance,
  loginAdmin,
  payBill,
  toCents,
} from "./lib.mjs";

const CONCURRENCY = Number(process.env.CONCURRENCY ?? 2);
const TOP_UP = "100.00";
const BILL = "60.00";
const FEE = "2.50";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const results = [];
const check = (name, ok, detail = "") => {
  results.push(ok);
  console.log(
    `${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`,
  );
};

console.log(`Target: ${BASE}`);
if (CONCURRENCY > 4) {
  console.log(
    "Warning: more than 4 attempts per minute trips the velocity rule (limit 5),",
  );
  console.log(
    "so some rejections would come from velocity, not from the balance.\n",
  );
}

const adminToken = await loginAdmin();
const service = await createDemoService(adminToken, { fee: FEE });
const customer = await createCustomer(TOP_UP);
const totalCents = toCents(BILL) + toCents(FEE);
console.log(
  `Customer ${customer.phone} has ${TOP_UP} EGP. ${CONCURRENCY} payments of ${BILL} + ${FEE} fee ` +
    `are sent at the same moment; only one can fit.\n`,
);

// Fire everything together.
const started = Date.now();
const responses = await Promise.all(
  Array.from({ length: CONCURRENCY }, (_, i) =>
    payBill(customer.token, service, BILL, `hc4-${customer.phone}-${i}`),
  ),
);
console.log(
  `All ${CONCURRENCY} answers came back in ${Date.now() - started} ms:\n`,
);

responses.forEach((res, i) => {
  const d = res.data ?? {};
  console.log(
    `  payment ${i + 1}: HTTP ${res.status}  status=${d.status ?? "-"}  ` +
      `${d.message ?? ""}`.trim(),
  );
});
console.log("");

// Wait until nothing is held any more (biller answers arrive in the background).
let balance = await getBalance(customer.token);
for (let i = 0; i < 20 && toCents(balance.heldBalance) > 0; i++) {
  await sleep(500);
  balance = await getBalance(customer.token);
}

const rejected = responses.filter((r) => r.data?.status === "Rejected");
const accepted = responses.filter(
  (r) => r.status < 300 && r.data?.status !== "Rejected",
);
const completed = responses.filter((r) => r.data?.status === "Completed");
const available = toCents(balance.availableBalance);
const held = toCents(balance.heldBalance);

check(
  "no server errors (no 5xx)",
  responses.every((r) => r.status < 500),
);
check(
  "exactly one payment accepted",
  accepted.length === 1,
  `accepted=${accepted.length}`,
);
check(
  `the other ${CONCURRENCY - 1} rejected`,
  rejected.length === CONCURRENCY - 1,
  `rejected=${rejected.length}`,
);
check(
  "balance never negative",
  available >= 0 && held >= 0,
  `available=${balance.availableBalance}`,
);
check(
  "customer charged exactly once (no double charge)",
  toCents(TOP_UP) - available - held === totalCents * completed.length,
  `spent=${((toCents(TOP_UP) - available - held) / 100).toFixed(2)} EGP`,
);

console.log(
  `\nFinal wallet: available=${balance.availableBalance} held=${balance.heldBalance}`,
);
const passed = results.every(Boolean);
console.log(passed ? "\nHARD CASE 4: PASS" : "\nHARD CASE 4: FAIL");
process.exit(passed ? 0 : 1);
