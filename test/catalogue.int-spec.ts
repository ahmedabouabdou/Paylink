import { Account, Client, startSystem, System } from './support';

describe('catalogue and configuration (FR-6, FR-7, FR-24)', () => {
  let system: System;
  let client: Client;
  let admin: Account;
  let sequence = 0;

  beforeAll(async () => {
    system = await startSystem();
    client = new Client(system);
    admin = await client.admin();
  });

  afterAll(() => system.close());

  const asAdmin = async (
    method: 'get' | 'post' | 'patch',
    path: string,
    body?: object,
  ) => {
    const response = await client.call(method, path, {
      token: admin.token,
      body,
    });
    const value = response.body;
    return {
      status: response.status,
      body: Array.isArray(value) && method !== 'get' ? value[0] : value,
    };
  };

  const newBiller = async () =>
    (
      await asAdmin('post', '/billers', {
        code: `CAT${Date.now().toString(36)}${sequence++}`.slice(0, 20),
        name: 'Catalogue biller',
        category: 'WATER',
      })
    ).body;

  const newService = async (billerId: string) =>
    (
      await asAdmin('post', `/billers/${billerId}/services`, {
        name: 'Bill',
        minAmount: 10,
        maxAmount: 100,
      })
    ).body;

  it('adds, edits and disables a biller', async () => {
    const biller = await newBiller();

    const renamed = await asAdmin('patch', `/billers/${biller.id}`, {
      name: 'New name',
    });
    expect(renamed.body).toMatchObject({ name: 'New name', active: true });

    const disabled = await asAdmin('patch', `/billers/${biller.id}/deactivate`);
    expect(disabled.body.active).toBe(false);

    const listed = (await client.call('get', '/billers')).body;
    expect(listed.map((item: { id: string }) => item.id)).not.toContain(
      biller.id,
    );
    expect(
      (await client.call('get', `/billers/${biller.id}/services`)).status,
    ).toBe(404);
  });

  it('refuses a duplicate code, an empty change and an unknown biller', async () => {
    const biller = await newBiller();
    const unknown = '00000000-0000-4000-8000-000000000000';

    expect(
      (
        await asAdmin('post', '/billers', {
          code: biller.code,
          name: 'Copy',
          category: 'WATER',
        })
      ).status,
    ).toBe(409);
    expect((await asAdmin('patch', `/billers/${biller.id}`, {})).status).toBe(
      400,
    );
    expect(
      (await asAdmin('patch', `/billers/${unknown}`, { name: 'X' })).status,
    ).toBe(404);
    expect(
      (await asAdmin('patch', `/billers/${unknown}/deactivate`)).status,
    ).toBe(404);
  });

  it('adds, edits and disables a service with its input fields', async () => {
    const biller = await newBiller();
    const service = await newService(biller.id);
    const path = `/billers/${biller.id}/services/${service.id}`;

    const field = await asAdmin('post', `${path}/input-fields`, {
      name: 'meterNumber',
      label: 'Meter number',
      pattern: '^[0-9]{6}$',
    });
    expect(field.status).toBe(201);
    expect((await client.call('get', `${path}/input-fields`)).body).toEqual([
      expect.objectContaining({ name: 'meterNumber', required: true }),
    ]);

    const edited = await asAdmin('patch', path, { maxAmount: 250 });
    expect(edited.body.max_amount).toBe('250.00');
    expect((await asAdmin('patch', path, { minAmount: 500 })).status).toBe(400);

    const disabled = await asAdmin('patch', `${path}/deactivate`);
    expect(disabled.body.active).toBe(false);
    expect((await client.call('get', `${path}/input-fields`)).status).toBe(404);
  });

  it('lets only administrators change the catalogue, and audits it', async () => {
    const customer = await client.customer();
    const biller = await newBiller();

    const refused = await client.call('patch', `/billers/${biller.id}`, {
      token: customer.token,
      body: { name: 'Mine' },
    });
    expect(refused.status).toBe(403);

    const log = await asAdmin('get', `/admin/audit-log?entityId=${biller.id}`);
    expect(log.body).toEqual([
      expect.objectContaining({
        action: 'BILLER_CREATED',
        actor: expect.any(String),
        reason: expect.any(String),
      }),
    ]);
  });

  it.each([
    [{ strategy: 'FIXED', fixedAmount: '3.00' }, '3.00'],
    [{ strategy: 'PERCENTAGE', rate: '2', minFee: '1.00' }, '1.60'],
    [
      {
        strategy: 'TIERED',
        tierThreshold: '50.00',
        lowFee: '2.00',
        highFee: '4.00',
      },
      '4.00',
    ],
  ])('applies a new fee rule without a restart: %j', async (rule, fee) => {
    const biller = await newBiller();
    const service = await newService(biller.id);
    const path = `/admin/configuration/services/${service.id}/fee-rule`;
    await asAdmin('patch', `/billers/${biller.id}/integration`, {
      providerCode: 'ELECTROCO',
      active: true,
    });

    expect(
      (await asAdmin('patch', path, { ...rule, reason: 'New price' })).status,
    ).toBe(200);

    const customer = await client.customer('100.00');
    const paid = await client.pay(
      customer,
      { billerId: biller.id, serviceId: service.id, input: {} },
      '80.00',
    );
    expect(paid.body).toMatchObject({ status: 'Completed', feeAmount: fee });
  });

  it('refuses an incomplete fee rule', async () => {
    const service = await newService((await newBiller()).id);

    const { status } = await asAdmin(
      'patch',
      `/admin/configuration/services/${service.id}/fee-rule`,
      { strategy: 'TIERED', lowFee: '2.00', reason: 'Incomplete' },
    );

    expect(status).toBe(400);
  });

  it('changes limits and commission without a restart', async () => {
    const path = '/admin/configuration/payment-settings';
    const before = (await asAdmin('get', path)).body;

    try {
      const changed = await asAdmin('patch', path, {
        maxPaymentAmount: '50.00',
        commissionRatePercent: '50',
        reason: 'Temporary limits',
      });
      expect(changed.status).toBe(200);

      const customer = await client.customer('100.00');
      const agent = await client.staff('AGENT');
      const service = await client.service('ELECTROCO');

      const refused = await client.pay(customer, service, '60.00');
      expect(refused.body.status).toBe('Rejected');

      await client.pay(agent, service, '40.00', {
        customerAccountId: customer.id,
      });
      expect(await client.balance(agent)).toEqual(['1.25', '0.00']);
    } finally {
      await asAdmin('patch', path, {
        maxPaymentAmount: before['payment.max_amount'],
        commissionRatePercent: before['commission.rate_percent'],
        reason: 'Restore the limits',
      });
    }
  });
});
