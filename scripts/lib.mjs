// Small helpers shared by the check scripts. Node 18+, no dependencies.
export const BASE = process.env.BASE_URL ?? "http://localhost:3000";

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

export async function loginAdmin() {
  const phone = process.env.ADMIN_PHONE ?? "+201000000001";
  const password = process.env.ADMIN_PASSWORD ?? "SecurePass123";

  let res = await api("POST", "/auth/login", { body: { phone, password } });
  if (res.status === 401) {
    await api("POST", "/auth/register", {
      body: { fullName: "Demo Admin", phone, password },
    });
    res = await api("POST", "/auth/login", { body: { phone, password } });
  }
  must(res, "Admin login");

  if (res.data.account.role !== "ADMIN") {
    console.error(
      `\nThe account ${phone} exists but is not an ADMIN.\n` +
        `Run this once, then run the script again:\n\n` +
        `  docker compose exec db psql -U paylink -d paylink -c ` +
        `"UPDATE accounts SET role='ADMIN' WHERE phone='${phone}';"\n`,
    );
    process.exit(2);
  }
  return res.data.accessToken;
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
  const phone = `+2010${Math.floor(10000000 + Math.random() * 90000000)}`;
  const password = "SecurePass123";

  must(
    await api("POST", "/auth/register", {
      body: { fullName: "Demo Customer", phone, password },
    }),
    "Register customer",
  );
  const login = must(
    await api("POST", "/auth/login", { body: { phone, password } }),
    "Customer login",
  );
  must(
    await api("POST", "/wallet/top-up", {
      token: login.accessToken,
      headers: { "Idempotency-Key": `topup-${phone}` },
      body: { amount: topUp },
    }),
    "Top up",
  );

  return { phone, token: login.accessToken };
}

export function payBill(
  token,
  { billerId, serviceId },
  billAmount,
  idempotencyKey,
) {
  return api("POST", "/payments", {
    token,
    headers: { "Idempotency-Key": idempotencyKey },
    body: {
      billerId,
      serviceId,
      billAmount,
      customerInput: { accountNumber: "123456" },
    },
  });
}

export async function getBalance(token) {
  return must(await api("GET", "/wallet/balance", { token }), "Get balance");
}
