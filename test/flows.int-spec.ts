import { randomUUID } from 'crypto';

import { BillerSubmissionService } from '../src/payment/biller-submission.service';
import { PaymentRecoveryService } from '../src/payment/payment-recovery.service';
import {
  Account,
  Client,
  control,
  eventually,
  PORTS,
  startSystem,
  System,
} from './support';

describe('functional requirements', () => {
  let system: System;
  let client: Client;
  let admin: Account;
  let support: Account;
  let agent: Account;

  beforeAll(async () => {
    system = await startSystem();
    client = new Client(system);
    admin = await client.admin();
    support = await client.staff('SUPPORT');
    agent = await client.staff('AGENT');
    await client.topUp(agent, '1000.00');
  });

  afterAll(() => system.close());

  afterEach(async () => {
    await control(PORTS.electro, { failNext: 0 });
    await control(PORTS.topup, { callbackDelayMs: 300 });
  });

  it('serves the web page, which may only load its own files', async () => {
    const response = await fetch('http://localhost:4100/');

    expect(response.status).toBe(200);
    expect(response.headers.get('content-security-policy')).toContain(
      "default-src 'self'",
    );
    expect(await response.text()).toContain('<title>PayLink</title>');
  });

  const ledger = (paymentId: string) =>
    system.db.query(
      `SELECT a.role, l.entry_type AS type, SUM(l.amount)::text AS amount
       FROM ledger_entries l
       JOIN wallets w ON w.id = l.wallet_id
       JOIN accounts a ON a.id = w.account_id
       WHERE l.payment_id = $1 AND l.entry_type <> 'HOLD'
       GROUP BY 1, 2 ORDER BY 1, 2`,
      [paymentId],
    );

  describe('agent cash top-up (FR-4)', () => {
    const cashTopUp = (from: Account, to: string, amount: string, key: string) =>
      client.call('post', `/wallet/customers/${to}/cash-top-up`, {
        token: from.token,
        key,
        body: { amount },
      });

    it('moves the amount from the agent to the customer exactly once', async () => {
      const customer = await client.customer();
      const [before] = await client.balance(agent);
      const key = randomUUID();

      const first = await cashTopUp(agent, customer.id, '100.00', key);
      const repeated = await cashTopUp(agent, customer.id, '100.00', key);

      expect(first.status).toBe(201);
      expect(repeated.body).toEqual(first.body);
      expect(await client.balance(customer)).toEqual(['100.00', '0.00']);
      expect(Number(before) - Number((await client.balance(agent))[0])).toBe(100);
    });

    it('refuses more than the agent has, and refuses customers', async () => {
      const customer = await client.customer();
      const poorAgent = await client.staff('AGENT');

      expect(
        (await cashTopUp(poorAgent, customer.id, '50.00', randomUUID())).status,
      ).toBe(409);
      expect(
        (await cashTopUp(customer, customer.id, '50.00', randomUUID())).status,
      ).toBe(403);
      expect(await client.balance(customer)).toEqual(['0.00', '0.00']);
    });
  });

  describe('fees and commission (FR-16, FR-17)', () => {
    it('credits the fee to PayLink and 40% of it to the agent', async () => {
      const customer = await client.customer('100.00');

      const { body } = await client.pay(
        agent,
        await client.service('ELECTROCO'),
        '40.00',
        { customerAccountId: customer.id },
      );

      expect(body).toMatchObject({ status: 'Completed', feeAmount: '2.50' });
      expect(await ledger(body.paymentId)).toEqual([
        { role: 'AGENT', type: 'COMMISSION', amount: '1.00' },
        { role: 'CUSTOMER', type: 'CAPTURE', amount: '-42.50' },
        { role: 'PLATFORM', type: 'COMMISSION', amount: '-1.00' },
        { role: 'PLATFORM', type: 'FEE_INCOME', amount: '2.50' },
      ]);
    });

    it('charges no fee while a promotion runs', async () => {
      const { billerId } = await client.service('ELECTROCO');
      const body = {
        billerId,
        startDate: new Date(Date.now() - 60_000).toISOString(),
        endDate: new Date(Date.now() + 3_600_000).toISOString(),
        reason: 'Launch promotion',
      };
      const create = () =>
        client.call('post', '/admin/configuration/promotions', {
          token: admin.token,
          body,
        });

      const promotion = await create();
      expect(promotion.status).toBe(201);
      // The brief allows one chosen biller at a time.
      expect((await create()).status).toBe(409);

      const customer = await client.customer('100.00');
      const service = await client.service('ELECTROCO');
      const free = await client.pay(customer, service, '40.00');
      expect(free.body).toMatchObject({ feeAmount: '0.00', status: 'Completed' });

      await client.call(
        'patch',
        `/admin/configuration/promotions/${promotion.body.id}/end`,
        { token: admin.token, body: { reason: 'Promotion is over' } },
      );
      const paid = await client.pay(customer, service, '40.00');
      expect(paid.body.feeAmount).toBe('2.50');
    });
  });

  describe('refund of a completed payment (FR-27)', () => {
    async function completedPayment() {
      const customer = await client.customer('100.00');
      const { body } = await client.pay(
        customer,
        await client.service('ELECTROCO'),
        '40.00',
      );
      return { customer, paymentId: body.paymentId as string };
    }

    const requestRefund = (customer: Account, paymentId: string) =>
      client.call('post', '/refund-requests', {
        token: customer.token,
        body: { paymentId, reason: 'Paid the wrong meter' },
      });

    const decide = (by: Account, id: string, decision: string) =>
      client.call('patch', `/refund-requests/${id}/${decision}`, {
        token: by.token,
        body: { reason: 'Checked with the biller' },
      });

    it('returns the money once, after support approves', async () => {
      const { customer, paymentId } = await completedPayment();
      const { body, status } = await requestRefund(customer, paymentId);
      expect(status).toBe(201);
      expect((await requestRefund(customer, paymentId)).status).toBe(409);
      expect((await decide(customer, body.id, 'approve')).status).toBe(403);
      expect(await client.balance(customer)).toEqual(['57.50', '0.00']);

      const decisions = await Promise.all([
        decide(support, body.id, 'approve'),
        decide(support, body.id, 'approve'),
      ]);

      expect(decisions.map((d) => d.status).sort()).toEqual([200, 409]);
      expect(await client.balance(customer)).toEqual(['100.00', '0.00']);
      // Completed is a final state. The refund is a separate ledger movement.
      expect(await client.paymentStatus(paymentId)).toBe('Completed');
    });

    it('keeps the money when support rejects, and hides other payments', async () => {
      const { customer, paymentId } = await completedPayment();
      const stranger = await client.customer();
      expect((await requestRefund(stranger, paymentId)).status).toBe(404);

      const { body } = await requestRefund(customer, paymentId);
      expect((await decide(support, body.id, 'reject')).body.status).toBe('REJECTED');
      expect(await client.balance(customer)).toEqual(['57.50', '0.00']);
    });
  });

  it('reports daily totals per biller (FR-28)', async () => {
    const { status, body } = await client.call('get', '/admin/statistics/daily', {
      token: admin.token,
    });

    expect(status).toBe(200);
    const today = body.billers.find((b: { biller: string }) => b.biller === 'ElectroCo');
    expect(Number(today.completed)).toBeGreaterThan(0);
    expect(Number(body.totals.feesEarned)).toBeGreaterThanOrEqual(2.5);
    expect(Number(body.totals.commissionsPaid)).toBeGreaterThanOrEqual(1);
    expect(
      (await client.call('get', '/admin/statistics/daily', { token: support.token })).status,
    ).toBe(403);
  });

  describe('limits and fraud checks', () => {
    it('raises the daily limit when a customer is verified (FR-2, FR-18)', async () => {
      const customer = await client.customer('10000.00');
      const service = await client.service('ELECTROCO');

      const rejected = await client.pay(customer, service, '5500.00');
      expect(rejected.body).toMatchObject({
        status: 'Rejected',
        reason: 'Daily payment limit exceeded',
      });
      expect(await client.history(rejected.body.paymentId)).toHaveLength(2);

      const verified = await client.call(
        'patch',
        `/auth/customers/${customer.id}/verify`,
        { token: admin.token },
      );
      expect(verified.body.account.verification_level).toBe('VERIFIED');
      expect((await client.pay(customer, service, '5500.00')).body.status).toBe('Completed');
    });

    it('blocks the sixth payment in 60 seconds, and support can unblock (FR-19, FR-21)', async () => {
      const customer = await client.customer('1000.00');
      const service = await client.service('ELECTROCO');
      const statuses: string[] = [];

      for (let i = 0; i < 6; i++) {
        statuses.push((await client.pay(customer, service, '10.00')).body.status);
      }

      expect(statuses).toEqual([...Array(5).fill('Completed'), 'Rejected']);
      const unblocked = await client.call('patch', `/accounts/${customer.id}/unblock`, {
        token: support.token,
        body: { reason: 'Customer identified by phone' },
      });
      expect(unblocked.body.account.status).toBe('ACTIVE');
    });

    it('refuses input that the service does not accept', async () => {
      const customer = await client.customer('100.00');
      const service = await client.service('ELECTROCO');

      const { status } = await client.pay(
        customer,
        { ...service, input: { meterNumber: 'abc' } },
        '40.00',
      );

      expect(status).toBe(400);
      expect(await client.balance(customer)).toEqual(['100.00', '0.00']);
    });
  });

  it('shows amount, fee and total before paying (FR-8)', async () => {
    const customer = await client.customer();
    const service = await client.service('ELECTROCO');

    const { body } = await client.call('post', '/payments/inquiry', {
      token: customer.token,
      body: {
        billerId: service.billerId,
        serviceId: service.serviceId,
        customerInput: service.input,
      },
    });

    expect(body).toMatchObject({
      billAmount: '125.50',
      feeAmount: '2.50',
      totalAmount: '128.00',
    });
  });

  it('keeps other billers working while one is failing (NFR-03)', async () => {
    await control(PORTS.electro, { failNext: 5 });
    const customer = await client.customer('500.00');

    const [down, up] = await Promise.all([
      client.pay(customer, await client.service('ELECTROCO'), '40.00'),
      client.pay(customer, await client.service('AQUACO'), '40.00'),
    ]);

    expect(down.body.status).toBe('Unknown');
    expect(up.body.status).toBe('Completed');
  });

  it('refuses a forged TopUpNet callback', async () => {
    const { status } = await client.call('post', '/callbacks/topupnet', {
      body: { reference: 'X', paymentReference: 'PL-X', status: 'SUCCESS' },
    });

    expect(status).toBe(401);
  });

  it('makes a payment Unknown when its callback never arrives', async () => {
    await control(PORTS.topup, { callbackDelayMs: 3_600_000 });
    const customer = await client.customer('100.00');
    const { body } = await client.pay(
      customer,
      await client.service('TOPUPNET'),
      '40.00',
    );
    expect(body.status).toBe('SentToBiller');

    await system.db.query(
      `UPDATE biller_submission_jobs
       SET updated_at = NOW() - INTERVAL '1 hour' WHERE payment_id = $1`,
      [body.paymentId],
    );
    await system.app.get(PaymentRecoveryService).recover();

    expect(await client.paymentStatus(body.paymentId)).toBe('Unknown');
    expect(await client.balance(customer)).toEqual(['59.00', '41.00']);
  });

  it('submits a payment whose process stopped after the hold', async () => {
    const customer = await client.customer('100.00');
    const crash = jest
      .spyOn(system.app.get(BillerSubmissionService), 'submitPayment')
      .mockRejectedValueOnce(new Error('process stopped'));
    const { status } = await client.pay(
      customer,
      await client.service('ELECTROCO'),
      '40.00',
    );
    crash.mockRestore();
    expect(status).toBe(500);
    expect(await client.balance(customer)).toEqual(['57.50', '42.50']);

    await system.db.query(
      `UPDATE payments SET updated_at = NOW() - INTERVAL '1 hour'
       WHERE customer_account_id = $1`,
      [customer.id],
    );
    await system.app.get(PaymentRecoveryService).recover();

    expect(await client.balance(customer)).toEqual(['57.50', '0.00']);
  });

  it('lets support see the full history, but not customers (FR-20)', async () => {
    const customer = await client.customer('100.00');
    const { body } = await client.pay(customer, await client.service('ELECTROCO'), '40.00');
    const path = `/payments/reference/${body.reference}`;

    const found = await client.call('get', path, { token: support.token });
    expect(found.body.statusHistory.map((h: { toStatus: string }) => h.toStatus)).toEqual([
      'Initiated',
      'FundsHeld',
      'SentToBiller',
      'Completed',
    ]);
    expect((await client.call('get', path, { token: customer.token })).status).toBe(403);
  });

  it('documents at least 20 endpoints in OpenAPI', () => {
    const operations = Object.values(system.openapi.paths).flatMap((path) =>
      Object.keys(path),
    );

    expect(operations.length).toBeGreaterThanOrEqual(20);
  });

  it('audits every money movement and never goes negative (NFR-01, NFR-05)', async () => {
    const unaudited = () =>
      system.db.query(
        `SELECT l.id FROM ledger_entries l
         LEFT JOIN audit_log a ON a.entity_type = 'LEDGER_ENTRY' AND a.entity_id = l.id
         WHERE a.id IS NULL OR a.reason = ''`,
      );
    await eventually(unaudited, (rows) => rows.length === 0);

    const negative = await system.db.query(
      `SELECT l.wallet_id, l.bucket FROM ledger_entries l
       JOIN wallets w ON w.id = l.wallet_id
       JOIN accounts a ON a.id = w.account_id
       WHERE a.role <> 'PLATFORM'
       GROUP BY 1, 2 HAVING SUM(l.amount) < 0`,
    );
    expect(negative).toEqual([]);
  });
});
