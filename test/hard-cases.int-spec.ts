import { randomUUID } from 'crypto';

import { BILLER_ADAPTERS } from '../src/integration/interfaces/biller-adapter.constants';
import { BillerAdapter } from '../src/integration/interfaces/biller-adapter.interface';
import { UnknownRequeryService } from '../src/payment/unknown-requery.service';
import {
  Client,
  control,
  eventually,
  PORTS,
  startSystem,
  System,
} from './support';

// A biller that exists nowhere else in the code base (hard case 8).
const gasCo: BillerAdapter = {
  providerCode: 'GASCO',
  inquire: async () => ({ amountDue: '75.00', billerReference: 'GAS-INQ' }),
  submitPayment: async ({ paymentReference }) => ({
    status: 'COMPLETED',
    billerReference: `GAS-${paymentReference}`,
  }),
  queryStatus: async () => ({ status: 'UNKNOWN' }),
};

describe('hard cases (brief, section 2.7)', () => {
  let system: System;
  let client: Client;

  beforeAll(async () => {
    system = await startSystem();
    client = new Client(system);
  });

  afterAll(() => system.close());

  afterEach(async () => {
    await control(PORTS.electro, { delayMs: 0, failNext: 0 });
    await control(PORTS.aqua, { failCode: '' });
    await control(PORTS.topup, { duplicateCallbacks: 0, result: 'SUCCESS' });
    await control(PORTS.gateway, { down: false });
  });

  it('1: the same request sent twice gives one payment and one charge', async () => {
    const customer = await client.customer('100.00');
    const service = await client.service('ELECTROCO');
    const key = randomUUID();

    const [first, second] = await Promise.all([
      client.pay(customer, service, '40.00', { key }),
      client.pay(customer, service, '40.00', { key }),
    ]);
    const third = await client.pay(customer, service, '40.00', { key });

    expect([first.status, second.status, third.status]).toEqual([
      201, 201, 201,
    ]);
    expect(second.body.paymentId).toBe(first.body.paymentId);
    expect(third.body).toMatchObject({
      paymentId: first.body.paymentId,
      status: 'Completed',
    });
    expect(await client.balance(customer)).toEqual(['57.50', '0.00']);

    const submissions = await system.db.query(
      `SELECT attempt_count FROM biller_submission_jobs WHERE payment_id = $1`,
      [first.body.paymentId],
    );
    expect(submissions).toEqual([{ attempt_count: 1 }]);
  });

  it('2: ElectroCo takes 12 seconds: Unknown, money stays held, re-query settles it', async () => {
    await control(PORTS.electro, { delayMs: 12_000 });
    const customer = await client.customer('100.00');

    const { body } = await client.pay(
      customer,
      await client.service('ELECTROCO'),
      '40.00',
    );

    expect(body.status).toBe('Unknown');
    expect(body.message).toContain('being processed');
    expect(await client.balance(customer)).toEqual(['57.50', '42.50']);

    // ElectroCo finishes after PayLink gave up. Make the 1-minute re-query due.
    const requery = system.app.get(UnknownRequeryService);
    await eventually(
      async () => {
        await system.db.query(
          `UPDATE biller_submission_jobs
           SET next_requery_at = NOW(), requery_count = 0 WHERE payment_id = $1`,
          [body.paymentId],
        );
        await requery.processDueJobs();
        return client.paymentStatus(body.paymentId);
      },
      (status) => status === 'Completed',
    );
    expect(await client.balance(customer)).toEqual(['57.50', '0.00']);
  });

  it('3: AquaCo refuses: Failed, hold released, SMS with the reason', async () => {
    const customer = await client.customer('200.00');

    // The AquaCo bill is 80 EGP and it refuses anything above the bill.
    const { body } = await client.pay(
      customer,
      await client.service('AQUACO'),
      '90.00',
    );

    expect(body.status).toBe('Refunded');
    expect(await client.history(body.paymentId)).toEqual([
      'Initiated',
      'FundsHeld',
      'SentToBiller',
      'Failed',
      'Refunded',
    ]);
    expect(await client.balance(customer)).toEqual(['200.00', '0.00']);

    const sent = await client.notifications(
      customer,
      (n) => n.status === 'SENT',
    );
    expect(sent.map((n) => n.channel).sort()).toEqual(['PUSH', 'SMS']);
    expect(sent[0].message).toContain('Amount exceeds bill');
  });

  it('4: simultaneous payments and a balance for one: one succeeds, the rest are Rejected', async () => {
    const customer = await client.customer('100.00');
    const service = await client.service('ELECTROCO');

    const responses = await Promise.all(
      Array.from({ length: 4 }, () => client.pay(customer, service, '60.00')),
    );

    expect(responses.map((r) => r.status)).toEqual([201, 201, 201, 201]);
    expect(responses.map((r) => r.body.status).sort()).toEqual([
      'Completed',
      'Rejected',
      'Rejected',
      'Rejected',
    ]);
    expect(await client.balance(customer)).toEqual(['37.50', '0.00']);
  });

  it('5: the SMS provider is down: the payment completes, the SMS ends undelivered', async () => {
    await control(PORTS.gateway, { down: true });
    const customer = await client.customer('100.00');

    const { body } = await client.pay(
      customer,
      await client.service('ELECTROCO'),
      '40.00',
    );

    expect(body.status).toBe('Completed');
    const failed = await client.notifications(
      customer,
      (n) => n.status === 'UNDELIVERED',
    );
    // One attempt plus three retries.
    expect(failed.map((n) => n.attempts)).toEqual([4, 4]);
    expect(await client.paymentStatus(body.paymentId)).toBe('Completed');
  });

  it('6: TopUpNet calls back twice: completed once, the duplicate is ignored', async () => {
    await control(PORTS.topup, { duplicateCallbacks: 1 });
    const customer = await client.customer('100.00');

    const { body } = await client.pay(
      customer,
      await client.service('TOPUPNET'),
      '40.00',
    );
    expect(body.status).toBe('SentToBiller');

    await eventually(
      () => client.paymentStatus(body.paymentId),
      (status) => status === 'Completed',
    );

    const duplicate = await fetch('http://localhost:4100/callbacks/topupnet', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-TopUpNet-Token': process.env.TOPUPNET_CALLBACK_SECRET as string,
      },
      body: JSON.stringify({
        reference: `TOPUP-${body.reference}`,
        paymentReference: body.reference,
        status: 'SUCCESS',
      }),
    });
    expect(await duplicate.json()).toMatchObject({ duplicate: true });

    const captures = await system.db.query(
      `SELECT amount::text FROM ledger_entries
       WHERE payment_id = $1 AND entry_type = 'CAPTURE'`,
      [body.paymentId],
    );
    expect(captures).toEqual([{ amount: '-41.00' }]);
    expect(await client.balance(customer)).toEqual(['59.00', '0.00']);
  });
});

describe('hard case 8: a new biller needs only an adapter and configuration', () => {
  let system: System;
  let client: Client;

  beforeAll(async () => {
    system = await startSystem((builder) =>
      builder.overrideProvider(BILLER_ADAPTERS).useValue([gasCo]),
    );
    client = new Client(system);
  });

  afterAll(() => system.close());

  it('8: GasCo is configured through the API and paid', async () => {
    const { token } = await client.admin();
    const post = async (path: string, body: object) =>
      (await client.call('post', path, { token, body })).body[0];

    const biller = await post('/billers', {
      code: 'GASCO',
      name: 'GasCo',
      category: 'GAS',
    });
    const service = await post(`/billers/${biller.id}/services`, {
      name: 'Gas bill',
      minAmount: 5,
      maxAmount: 10000,
    });
    await post(`/billers/${biller.id}/services/${service.id}/input-fields`, {
      name: 'meterNumber',
      label: 'Meter number',
      required: true,
    });
    const integration = await client.call(
      'patch',
      `/billers/${biller.id}/integration`,
      { token, body: { providerCode: 'GASCO', active: true } },
    );
    expect(integration.status).toBe(200);
    await client.call(
      'patch',
      `/admin/configuration/services/${service.id}/fee-rule`,
      {
        token,
        body: { strategy: 'FIXED', fixedAmount: '3.00', reason: 'New biller' },
      },
    );

    const customer = await client.customer('100.00');
    const payment = await client.pay(
      customer,
      {
        billerId: biller.id,
        serviceId: service.id,
        input: { meterNumber: '123456' },
      },
      '50.00',
    );

    expect(payment.body.status).toBe('Completed');
    expect(await client.balance(customer)).toEqual(['47.00', '0.00']);
  });

  it('refuses a provider that has no adapter', async () => {
    const { token } = await client.admin();
    const { billerId } = await client.service('NETCO');

    const { status } = await client.call(
      'patch',
      `/billers/${billerId}/integration`,
      { token, body: { providerCode: 'NETCO', active: true } },
    );

    expect(status).toBe(400);
  });
});
