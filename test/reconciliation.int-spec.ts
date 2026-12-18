import { Account, Client, control, eventually, PORTS, startSystem, System } from './support';

type Line = { externalReference: string; paymentReference?: string; amount: string };
type Report = {
  id: string;
  matchedRecords: number;
  differenceCount: number;
  differences: { id: string; type: string; paymentId: string | null; status: string }[];
};

describe('reconciliation (FR-26)', () => {
  let system: System;
  let client: Client;
  let support: Account;
  let yesterday: string;

  beforeAll(async () => {
    system = await startSystem();
    client = new Client(system);
    support = await client.staff('SUPPORT');
    const rows = await system.db.query(
      `SELECT ((NOW() AT TIME ZONE 'Africa/Cairo')::date - 1)::text AS day`,
    );
    yesterday = rows[0].day;
  });

  afterAll(() => system.close());

  afterEach(() => control(PORTS.electro, { failNext: 0 }));

  /** Moves a payment to noon yesterday, so that its business day is over. */
  async function backdate(paymentId: string, requeries = 3) {
    await system.db.query(
      `UPDATE payments
       SET created_at = ($2::date + TIME '12:00') AT TIME ZONE 'Africa/Cairo',
           completed_at = CASE WHEN completed_at IS NULL THEN NULL
             ELSE ($2::date + TIME '12:00') AT TIME ZONE 'Africa/Cairo' END
       WHERE id = $1`,
      [paymentId, yesterday],
    );
    await system.db.query(
      `UPDATE biller_submission_jobs SET requery_count = $2 WHERE payment_id = $1`,
      [paymentId, requeries],
    );
  }

  async function unknownPayment(requeries = 3) {
    await control(PORTS.electro, { failNext: 1 });
    const customer = await client.customer('100.00');
    const { body } = await client.pay(customer, await client.service('ELECTROCO'), '40.00');
    expect(body.status).toBe('Unknown');
    await backdate(body.paymentId, requeries);
    return { customer, paymentId: body.paymentId, reference: body.reference };
  }

  /** Uploads a file and waits for the worker to publish the report. */
  async function reconcile(code: string, lines: Line[]): Promise<Report> {
    const { billerId } = await client.service(code);
    const upload = await client.call('post', '/reconciliation/settlements', {
      token: support.token,
      body: { billerId, fileName: 'settlement.csv', fileDate: yesterday, lines },
    });
    expect(upload.status).toBe(201);

    const list = await eventually<{ id: string }[]>(
      async () =>
        (
          await client.call(
            'get',
            `/reconciliation/reports?settlementFileId=${upload.body.settlementFileId}`,
            { token: support.token },
          )
        ).body,
      (reports) => reports.length === 1,
    );
    return (
      await client.call('get', `/reconciliation/reports/${list[0].id}`, {
        token: support.token,
      })
    ).body;
  }

  it('is closed to anonymous users and customers', async () => {
    const customer = await client.customer();

    expect((await client.call('post', '/reconciliation/process')).status).toBe(401);
    expect(
      (await client.call('post', '/reconciliation/process', { token: customer.token })).status,
    ).toBe(403);
  });

  it('hard case 7: a settled payment that PayLink has as Failed is flagged for review', async () => {
    const customer = await client.customer('200.00');
    const { body } = await client.pay(customer, await client.service('AQUACO'), '90.00');
    expect(body.status).toBe('Refunded');
    await backdate(body.paymentId);

    const report = await reconcile('AQUACO', [
      { externalReference: `AQUA-${body.reference}`, paymentReference: body.reference, amount: '90.00' },
    ]);

    const difference = report.differences.find((d) => d.paymentId === body.paymentId);
    expect(difference).toMatchObject({ type: 'PAYMENT_NOT_COMPLETED', status: 'OPEN' });
    expect(await client.paymentStatus(body.paymentId)).toBe('Refunded');

    const review = await client.call(
      'patch',
      `/reconciliation/differences/${difference?.id}/review`,
      { token: support.token, body: { reason: 'Contacted AquaCo' } },
    );
    expect(review.body.status).toBe('REVIEWED');
  });

  it('completes an Unknown payment that the biller settled', async () => {
    const { customer, paymentId, reference } = await unknownPayment();

    const report = await reconcile('ELECTROCO', [
      { externalReference: `ECO-V2-${reference}`, paymentReference: reference, amount: '40.00' },
    ]);

    expect(report.matchedRecords).toBe(1);
    expect(await client.paymentStatus(paymentId)).toBe('Completed');
    expect(await client.balance(customer)).toEqual(['57.50', '0.00']);
  });

  it('refunds an Unknown payment that the biller never received', async () => {
    const { customer, paymentId } = await unknownPayment();

    await reconcile('ELECTROCO', [{ externalReference: 'ECO-V2-OTHER-1', amount: '10.00' }]);

    expect(await client.paymentStatus(paymentId)).toBe('Refunded');
    expect(await client.balance(customer)).toEqual(['100.00', '0.00']);
  });

  it('never refunds an Unknown payment while re-queries are still running', async () => {
    const { customer, paymentId } = await unknownPayment(1);

    await reconcile('ELECTROCO', [{ externalReference: 'ECO-V2-OTHER-2', amount: '10.00' }]);

    expect(await client.paymentStatus(paymentId)).toBe('Unknown');
    expect(await client.balance(customer)).toEqual(['57.50', '42.50']);
  });

  it('does not settle an Unknown payment when the amounts differ', async () => {
    const { paymentId, reference } = await unknownPayment();

    const report = await reconcile('ELECTROCO', [
      { externalReference: `ECO-V2-${reference}`, paymentReference: reference, amount: '39.99' },
    ]);

    expect(await client.paymentStatus(paymentId)).toBe('Unknown');
    expect(report.differences.map((d) => d.paymentId)).toContain(paymentId);
  });
});
