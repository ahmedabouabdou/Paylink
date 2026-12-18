// A small client for the PayLink API. No framework and no build step.
// Text from the server is only ever set as text, never as HTML.
const page = document.getElementById("page");
const notice = document.getElementById("notice");
const logoutButton = document.getElementById("logout");

// One login per browser tab, so a customer and an agent can be open together.
let session = JSON.parse(sessionStorage.getItem("paylink") ?? "null");
let refreshTimer;

// ---------- Helpers ----------
function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.flat().filter((child) => child !== null && child !== undefined));
  return node;
}

function say(text, isError = false) {
  notice.textContent = text;
  notice.className = isError ? "error" : "";
  notice.hidden = !text;
}

async function api(method, path, body, idempotencyKey) {
  let response;
  try {
    response = await fetch(path, {
      method,
      headers: {
        "Content-Type": "application/json",
        ...(session && { Authorization: `Bearer ${session.token}` }),
        ...(idempotencyKey && { "Idempotency-Key": idempotencyKey }),
      },
      body: body && JSON.stringify(body),
    });
  } catch {
    throw new Error("PayLink did not answer. Try again.");
  }
  const data = await response.json().catch(() => null);
  if (response.ok) return data;
  if (response.status === 401 && session) {
    logout();
    throw new Error("Your session ended. Log in again.");
  }
  throw new Error([data?.message ?? `Error ${response.status}`].flat().join(". "));
}

// Runs an action once at a time and shows its result or its error. An action
// returns a text, or { text, isError } for a request that worked but was refused.
async function run(button, action) {
  button.disabled = true;
  say("");
  try {
    const result = await action();
    if (result) say(result.text ?? result, result.isError);
  } catch (error) {
    say(error.message, true);
  } finally {
    button.disabled = false;
  }
}

const card = (title, ...content) =>
  el("section", {}, el("h2", { textContent: title }), ...content);
const wide = (section) => {
  section.classList.add("wide");
  return section;
};

const field = (label, props) =>
  el("label", {}, label, el("input", { required: true, ...props }));
const choice = (label, name, options) =>
  el("label", {}, label, el("select", { name },
    options.map(([value, text]) => el("option", { value, textContent: text }))));
const amountField = (label = "Amount (EGP)") =>
  field(label, { name: "amount", inputMode: "decimal", placeholder: "100.00" });
const reasonField = () => field("Reason", { name: "reason", minLength: 5, maxLength: 255 });
const customerField = () =>
  field("Customer ID", { name: "customer", placeholder: "Shown on the customer's page" });

function form(fields, buttonText, submit) {
  const button = el("button", { textContent: buttonText });
  const node = el("form", {}, fields, el("div", { className: "row" }, button));
  node.addEventListener("submit", (event) => {
    event.preventDefault();
    const values = Object.fromEntries(
      [...new FormData(node)].map(([name, value]) => [name, name === "password" ? value : value.trim()]),
    );
    run(button, () => submit(values, node));
  });
  return node;
}

// A repeated click or a lost answer must not move money twice: the key changes
// only after the server has accepted the request.
function moneyForm(fields, buttonText, submit) {
  let key = crypto.randomUUID();
  return form(fields, buttonText, async (values, node) => {
    const message = await submit(values, key);
    key = crypto.randomUUID();
    node.reset();
    await refresh();
    return message;
  });
}

const GOOD = ["Completed", "SENT", "APPROVED"];
const BAD = ["Failed", "Rejected", "REJECTED", "UNDELIVERED"];
const status = (value) =>
  el("span", {
    className: `status ${GOOD.includes(value) ? "good" : BAD.includes(value) ? "bad" : "wait"}`,
    textContent: value,
  });
const time = (value) => (value ? new Date(value).toLocaleString() : "");

function table(headings, rows, empty) {
  if (!rows.length) return el("p", { className: "soft", textContent: empty });
  return el("div", { className: "scroll" },
    el("table", {},
      el("thead", {}, el("tr", {}, headings.map((text) => el("th", { textContent: text })))),
      el("tbody", {}, rows.map((cells) =>
        el("tr", {}, cells.map((cell) => el("td", {}, cell ?? "")))))));
}

const facts = (pairs) =>
  el("dl", {}, pairs.flatMap(([name, value]) =>
    [el("dt", { textContent: name }), el("dd", {}, value ?? "")]));

// ---------- Login ----------
async function login({ phone, password }) {
  const { account, accessToken } = await api("POST", "/auth/login", { phone, password });
  session = { id: account.id, name: account.full_name, role: account.role, token: accessToken };
  sessionStorage.setItem("paylink", JSON.stringify(session));
  await show();
}

function logout() {
  session = null;
  sessionStorage.removeItem("paylink");
  show();
}

const credentials = (autocomplete) => [
  field("Phone", { name: "phone", type: "tel", placeholder: "+201012345678", autocomplete: "username" }),
  field("Password", { name: "password", type: "password", minLength: 8, maxLength: 72, autocomplete }),
];

const loginPage = () => [
  card("Log in", form(credentials("current-password"), "Log in", login)),
  card("New customer", form(
    [field("Full name", { name: "fullName", minLength: 2, maxLength: 120, autocomplete: "name" }),
      ...credentials("new-password")],
    "Create account",
    async (values) => {
      await api("POST", "/auth/register", values);
      await login(values);
      return "Welcome to PayLink.";
    })),
];

// ---------- Pay a bill ----------
function payCard(billers) {
  const isAgent = session.role === "AGENT";
  const details = el("div");
  const offer = el("div");
  const select = choice("Biller", "biller", billers.map(({ id, name }) => [id, name]));
  let service;
  let inputs = [];

  // Every service defines its own input fields, so a new biller needs no change here.
  async function loadService() {
    offer.replaceChildren();
    details.replaceChildren();
    const billerId = select.querySelector("select").value;
    const [first] = await api("GET", `/billers/${billerId}/services`);
    if (!first) throw new Error("This biller has no active service.");
    const fields = await api("GET", `/billers/${billerId}/services/${first.id}/input-fields`);
    if (select.querySelector("select").value !== billerId) return;
    service = { billerId, serviceId: first.id };
    inputs = fields;
    details.replaceChildren(...fields.map((item) =>
      field(item.label, { name: `input:${item.name}`, required: item.required })));
  }

  function showOffer(bill, request, customerAccountId) {
    offer.replaceChildren(
      facts([
        ["Bill", `${bill.billAmount} EGP`],
        ["Fee", `${bill.feeAmount} EGP`],
        ["Total", `${bill.totalAmount} EGP`],
      ]),
      moneyForm(
        [field("Amount to pay (EGP)", { name: "amount", inputMode: "decimal", defaultValue: bill.billAmount })],
        "Pay now",
        async ({ amount }, key) => {
          const result = await api("POST", "/payments",
            { ...request, billAmount: amount, ...(customerAccountId && { customerAccountId }) }, key);
          offer.replaceChildren();
          return {
            text: `Payment ${result.reference}: ${result.reason ?? result.status}`,
            isError: ["Rejected", "Failed", "Refunded"].includes(result.status),
          };
        }),
    );
  }

  const inquiry = form(
    [isAgent ? customerField() : null, select, details],
    "Check the bill",
    async (values) => {
      offer.replaceChildren();
      const customerInput = Object.fromEntries(
        inputs.map(({ name }) => [name, values[`input:${name}`]]).filter(([, value]) => value));
      const request = { ...service, customerInput };
      showOffer(await api("POST", "/payments/inquiry", request), request, values.customer);
    });

  inquiry.addEventListener("input", () => offer.replaceChildren());
  select.addEventListener("change", () => loadService().catch((error) => say(error.message, true)));
  loadService().catch((error) => say(error.message, true));
  return card(isAgent ? "Pay for a customer" : "Pay a bill", inquiry, offer);
}

// ---------- Customer and agent ----------
const ACTIVE = ["Initiated", "FundsHeld", "SentToBiller", "Unknown", "Failed"];
let parts = {};

async function walletPage() {
  const isAgent = session.role === "AGENT";
  parts = {
    balance: card("Wallet"),
    payments: wide(card("Payments")),
    history: wide(card("Wallet history")),
    messages: wide(card("Messages")),
  };
  const topUp = card("Top up by card (simulated)", moneyForm([amountField()], "Top up",
    async ({ amount }, key) => {
      await api("POST", "/wallet/top-up", { amount }, key);
      return `${amount} EGP was added to the wallet.`;
    }));
  const cash = card("Take cash for a customer", moneyForm([customerField(), amountField()], "Take cash",
    async ({ customer, amount }, key) => {
      await api("POST", `/wallet/customers/${encodeURIComponent(customer)}/cash-top-up`, { amount }, key);
      return `${amount} EGP was moved to the customer.`;
    }));
  const billers = await api("GET", "/billers");
  await refresh();
  return [parts.balance, payCard(billers), topUp, isAgent ? cash : null,
    parts.payments, parts.history, isAgent ? null : parts.messages];
}

const fill = (section, ...content) =>
  section.replaceChildren(section.querySelector("h2"), ...content);

function refundButton(payment) {
  if (payment.status !== "Completed" || session.role !== "CUSTOMER") return null;
  const button = el("button", { className: "quiet", textContent: "Ask for a refund" });
  button.addEventListener("click", () => {
    const reason = prompt(`Why do you want a refund for ${payment.reference}? (5 letters or more)`);
    if (reason) {
      run(button, async () => {
        await api("POST", "/refund-requests", { paymentId: payment.paymentId, reason });
        return "Support will look at your request.";
      });
    }
  });
  return button;
}

// Reloads the wallet, and again while a payment or a message is still open.
async function refresh() {
  clearTimeout(refreshTimer);
  const owner = session?.token;
  const [balance, payments, history, messages] = await Promise.all([
    api("GET", "/wallet/balance"),
    api("GET", "/payments"),
    api("GET", "/wallet/transactions?limit=20"),
    api("GET", "/notifications"),
  ]);
  if (!owner || session?.token !== owner) return;

  fill(parts.balance,
    el("div", { className: "money", textContent: `${balance.availableBalance} ${balance.currency}` }),
    el("p", { className: "soft", textContent: `Held for open payments: ${balance.heldBalance}` }),
    el("p", { className: "soft", textContent: `${session.role === "AGENT" ? "Agent" : "Customer"} ID: ${session.id}` }));
  fill(parts.payments, table(
    ["Reference", "Biller", "Bill", "Fee", "Total", "Status", "Time", ""],
    payments.map((item) => [
      item.reference, item.biller, item.billAmount, item.feeAmount, item.totalAmount,
      el("div", {}, status(item.status), item.reason ? el("div", { className: "soft", textContent: item.reason }) : null),
      time(item.createdAt), refundButton(item),
    ]), "No payments yet."));
  fill(parts.history, table(
    ["Time", "Type", "Balance", "Amount", "Reason", "Payment"],
    history.transactions.map((item) => [
      time(item.createdAt), item.type, item.bucket, item.amount, item.reason, item.paymentReference,
    ]), "No movements yet."));
  fill(parts.messages, table(
    ["Time", "Channel", "Message", "Status"],
    messages.map((item) => [time(item.createdAt), item.channel, item.message, status(item.status)]),
    "No messages yet."));

  const newest = payments[0];
  const isOpen = payments.some((item) => ACTIVE.includes(item.status)) ||
    messages.some((item) => !["SENT", "UNDELIVERED"].includes(item.status)) ||
    (newest && Date.now() - new Date(newest.completedAt ?? newest.createdAt) < 15_000);
  if (isOpen) refreshTimer = setTimeout(() => refresh().catch(() => {}), 2000);
}

// ---------- Support and administrator ----------
function refundsCard() {
  const section = wide(card("Refund requests"));
  async function load() {
    const requests = await api("GET", "/refund-requests");
    fill(section, table(
      ["Payment", "Total", "Reason", "Status", "Asked", ""],
      requests.map((item) => [
        item.reference, item.totalAmount, item.reason, status(item.status), time(item.requestedAt),
        item.status === "PENDING"
          ? el("div", { className: "row" }, decide(item, "approve"), decide(item, "reject"))
          : null,
      ]), "No refund requests."));
  }
  function decide(item, decision) {
    const button = el("button", {
      textContent: decision === "approve" ? "Approve" : "Reject",
      className: decision === "approve" ? "" : "quiet",
    });
    button.addEventListener("click", () => {
      const reason = prompt(`Reason to ${decision} the refund of ${item.reference}? (5 letters or more)`);
      if (reason) {
        run(button, async () => {
          await api("PATCH", `/refund-requests/${item.id}/${decision}`, { reason });
          await load();
          return `The refund of ${item.reference} was ${decision === "approve" ? "approved" : "rejected"}.`;
        });
      }
    });
    return button;
  }
  return load().then(() => section);
}

function searchCard() {
  const result = el("div");
  return wide(card("Find a payment", form(
    [field("Payment reference", { name: "reference", maxLength: 50 })],
    "Search",
    async ({ reference }) => {
      result.replaceChildren();
      const found = await api("GET", `/payments/reference/${encodeURIComponent(reference)}`);
      const { payment } = found;
      result.replaceChildren(
        facts([
          ["Customer", `${payment.customer.fullName}, ${payment.customer.phone}`],
          ["Customer ID", payment.customer.accountId],
          ["Biller", `${payment.biller.name}, ${payment.service}`],
          ["Agent", payment.agent?.fullName ?? "None"],
          ["Bill + fee = total", `${payment.amounts.bill} + ${payment.amounts.fee} = ${payment.amounts.total} EGP`],
          ["Status", status(payment.status)],
        ]),
        table(["Time", "Status", "Reason"],
          found.statusHistory.map((item) => [time(item.createdAt), status(item.toStatus), item.reason]), ""),
        table(["Time", "Ledger entry", "Balance", "Amount"],
          found.ledgerEntries.map((item) => [time(item.createdAt), item.type, item.bucket, item.amount]), "No ledger entries."));
    }), result));
}

const accountCard = () =>
  card("Block or unblock an account", form(
    [field("Account ID", { name: "id" }), reasonField(),
      choice("Action", "action", [["block", "Block"], ["unblock", "Unblock"]])],
    "Save",
    async ({ id, reason, action }) => {
      await api("PATCH", `/accounts/${encodeURIComponent(id)}/${action}`, { reason });
      return `The account is ${action}ed.`;
    }));

async function adminCards() {
  const [daily, audit] = await Promise.all([
    api("GET", "/admin/statistics/daily"),
    api("GET", "/admin/audit-log"),
  ]);
  return [
    wide(card(`Totals of ${daily.date}`,
      el("p", {}, `Fees earned: ${daily.totals.feesEarned} EGP. Commission paid: ${daily.totals.commissionsPaid} EGP.`),
      table(["Biller", "Payments", "Completed", "Failed", "Rejected", "Unknown", "Completed amount"],
        daily.billers.map((item) => [item.biller, item.payments, item.completed, item.failed,
          item.rejected, item.unknown, item.completedAmount]), "No payments today."))),
    card("Add a staff account", form(
      [field("Full name", { name: "fullName", minLength: 2, maxLength: 120 }), ...credentials("new-password"),
        choice("Role", "role", [["AGENT", "Agent"], ["SUPPORT", "Support"], ["ADMIN", "Administrator"]])],
      "Create account",
      async (values, node) => {
        await api("POST", "/accounts", values);
        node.reset();
        return `${values.fullName} can log in now.`;
      })),
    card("Verify a customer", form([customerField()], "Verify", async ({ customer }) => {
      await api("PATCH", `/auth/customers/${encodeURIComponent(customer)}/verify`);
      return "The customer is verified and has the higher daily limit.";
    })),
    wide(card("Audit log, latest 20",
      table(["Time", "Who", "Action", "On", "Reason"],
        audit.slice(0, 20).map((item) => [time(item.createdAt), item.actor ?? "PayLink", item.action,
          item.entityType, item.reason]), "No entries."))),
  ];
}

async function staffPage() {
  const [refunds, admin] = await Promise.all([
    refundsCard(),
    session.role === "ADMIN" ? adminCards() : [],
  ]);
  return [refunds, searchCard(), accountCard(), ...admin];
}

// ---------- Start ----------
async function show() {
  clearTimeout(refreshTimer);
  document.getElementById("who").textContent = session ? `${session.name} (${session.role.toLowerCase()})` : "";
  logoutButton.hidden = !session;
  if (!session) return page.replaceChildren(...loginPage());
  const isStaff = ["SUPPORT", "ADMIN"].includes(session.role);
  const cards = await (isStaff ? staffPage() : walletPage());
  page.replaceChildren(...cards.filter(Boolean));
}

logoutButton.addEventListener("click", () => {
  say("");
  logout();
});
show().catch((error) => say(error.message, true));
