import {
  createCustomer,
  createDemoService,
  loginAdmin,
  payBill,
  api,
} from "./lib.mjs";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const admin = await loginAdmin();

for (const provider of ["ELECTROCO", "AQUACO", "TOPUPNET"]) {
  const service = await createDemoService(admin, { provider });
  const customer = await createCustomer("100.00");
  const res = await payBill(
    customer.token,
    service,
    "50.00",
    `three-${provider}-${Date.now()}`,
  );
  console.log(`\n${provider}: HTTP ${res.status}`);
  console.log(JSON.stringify(res.data, null, 2));

  const reference = res.data?.reference ?? res.data?.payment?.reference;
  if (reference) {
    await sleep(provider === "TOPUPNET" ? 6000 : 500);
    const found = await api("GET", `/payments/reference/${reference}`, {
      token: admin,
    });
    console.log(
      `${provider} status after waiting:`,
      found.data?.payment?.status ?? found.data,
    );
  }
}
