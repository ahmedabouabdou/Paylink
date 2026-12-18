// Small helpers shared by the check scripts. Node 20+, no dependencies.
import { randomUUID } from "node:crypto";

// Administrator credentials and ports come from .env, like in docker compose.
try {
  process.loadEnvFile();
} catch {
  // No .env: the variables must come from the shell.
}

export const BASE =
  process.env.BASE_URL ?? `http://localhost:${process.env.APP_PORT || 3000}`;

export async function api(method, path, { token, body, headers = {} } = {}) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  return { status: res.status, data };
}

// Create endpoints return a one-row array.
export const row = (data) => (Array.isArray(data) ? data[0] : data);

export function must(res, what) {
  if (res.status >= 300) {
    throw new Error(
      `${what} failed: HTTP ${res.status} ${JSON.stringify(res.data)}`,
    );
  }
  return res.data;
}

export const toCents = (amount) => {
  const [whole, fraction = ""] = String(amount).split(".");
  return Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
};

export async function login(phone, password) {
  const data = must(
    await api("POST", "/auth/login", { body: { phone, password } }),
    `Login of ${phone}`,
  );
  return { id: data.account.id, phone, token: data.accessToken };
}

// The API creates this administrator at its first start.
export async function loginAdmin() {
  const { ADMIN_PHONE: phone, ADMIN_PASSWORD: password } = process.env;
  if (!phone || !password) {
    console.error("Set ADMIN_PHONE and ADMIN_PASSWORD, or run setup-env.mjs.");
    process.exit(2);
  }
  return (await login(phone, password)).token;
}

export const randomPhone = () =>
  `+2010${Math.floor(10000000 + Math.random() * 90000000)}`;

export async function createStaff(adminToken, role) {
  const phone = randomPhone();
  const password = randomUUID();
  must(
    await api("POST", "/accounts", {
      token: adminToken,
      body: { fullName: `Demo ${role}`, phone, password, role },
    }),
    `Create ${role}`,
  );
  return login(phone, password);
}

// A service of the seeded catalogue, for example "ELECTROCO".
export async function seededService(code) {
  const billers = must(await api("GET", "/billers"), "List billers");
  const biller = billers.find((item) => item.code === code);
  const [service] = must(
    await api("GET", `/billers/${biller.id}/services`),
    "List services",
  );
  const [field] = must(
    await api(
      "GET",
      `/billers/${biller.id}/services/${service.id}/input-fields`,
    ),
    "List input fields",
  );
  return {
    billerId: biller.id,
    serviceId: service.id,
    customerInput: { [field.name]: "01012345678" },
  };
}

// Creates a fresh biller + service + input field + integration + fee rule.
export async function createDemoService(
  token,
  { provider = "ELECTROCO", fee = "2.50" } = {},
) {
  const suffix = Date.now().toString(36).slice(-8).toUpperCase();

  const biller = row(
    must(
      await api("POST", "/billers", {
        token,
        body: {
          code: `DEMO${suffix}`,
          name: `Demo biller ${suffix}`,
          category: "UTILITY",
        },
      }),
      "Create biller",
    ),
  );
  const service = row(
    must(
      await api("POST", `/billers/${biller.id}/services`, {
        token,
        body: { name: "Monthly bill", minAmount: 5, maxAmount: 10000 },
      }),
      "Create service",
    ),
  );
  must(
    await api(
      "POST",
      `/billers/${biller.id}/services/${service.id}/input-fields`,
      {
        token,
        body: {
          name: "accountNumber",
          label: "Account number",
          required: true,
        },
      },
    ),
    "Create input field",
  );
  must(
    await api("PATCH", `/billers/${biller.id}/integration`, {
      token,
      body: { providerCode: provider, active: true },
    }),
    "Set biller integration",
  );
  must(
    await api("PATCH", `/admin/configuration/services/${service.id}/fee-rule`, {
      token,
      body: { strategy: "FIXED", fixedAmount: fee, reason: "Demo setup" },
    }),
    "Set fee rule",
  );

  return { billerId: biller.id, serviceId: service.id, fee };
}

export async function createCustomer(topUp = "100.00") {
  const phone = randomPhone();
  const password = "SecurePass123";

  must(
    await api("POST", "/auth/register", {
      body: { fullName: "Demo Customer", phone, password },
    }),
    "Register customer",
  );
  const customer = await login(phone, password);
  must(
    await api("POST", "/wallet/top-up", {
      token: customer.token,
      headers: { "Idempotency-Key": `topup-${phone}` },
      body: { amount: topUp },
    }),
    "Top up",
  );

  return customer;
}

export function payBill(
  token,
  { billerId, serviceId, customerInput = { accountNumber: "123456" } },
  billAmount,
  idempotencyKey = randomUUID(),
  customerAccountId,
) {
  return api("POST", "/payments", {
    token,
    headers: { "Idempotency-Key": idempotencyKey },
    body: {
      billerId,
      serviceId,
      billAmount,
      customerInput,
      customerAccountId,
    },
  });
}

export async function getBalance(token) {
  return must(await api("GET", "/wallet/balance", { token }), "Get balance");
}
