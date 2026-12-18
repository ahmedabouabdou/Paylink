import { INestApplication } from '@nestjs/common';
import { OpenAPIObject } from '@nestjs/swagger';
import { Test, TestingModuleBuilder } from '@nestjs/testing';
import { randomInt, randomUUID } from 'crypto';
import request from 'supertest';
import { DataSource } from 'typeorm';

import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { rabbitConsumer } from '../src/outbox/events';
import { WorkerModule } from '../src/worker.module';

// Billers answer slowly on purpose, up to 12 seconds in hard case 2.
jest.setTimeout(60_000);

export const PORTS = { electro: 4101, aqua: 4102, topup: 4103, gateway: 4104 };
export const PASSWORD = 'SecurePass123';

export type System = {
  app: INestApplication;
  worker: INestApplication;
  db: DataSource;
  openapi: OpenAPIObject;
  close(): Promise<void>;
};

/** Starts the API and the worker exactly as main.ts and worker.main.ts do. */
export async function startSystem(
  customize: (builder: TestingModuleBuilder) => TestingModuleBuilder = (b) => b,
): Promise<System> {
  const api = await customize(
    Test.createTestingModule({ imports: [AppModule] }),
  ).compile();
  const app = api.createNestApplication({ logger: ['error'] });
  const openapi = configureApp(app);
  await app.listen(4100);

  const workerModule = await Test.createTestingModule({
    imports: [WorkerModule],
  }).compile();
  const worker = workerModule.createNestApplication({ logger: false });
  worker.connectMicroservice(rabbitConsumer());
  await worker.startAllMicroservices();
  await worker.init();

  return {
    app,
    worker,
    db: app.get(DataSource),
    openapi,
    close: async () => {
      await app.close();
      await worker.close();
    },
  };
}

export async function control(port: number, state: Record<string, unknown>) {
  const response = await fetch(`http://localhost:${port}/__control`, {
    method: 'POST',
    body: JSON.stringify(state),
  });
  expect(response.status).toBe(200);
}

/** Waits for a result, never for a fixed time. */
export async function eventually<T>(
  read: () => Promise<T>,
  accept: (value: T) => boolean,
  timeoutMs = 15000,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;

  for (;;) {
    const value = await read();
    if (accept(value)) return value;
    if (Date.now() > deadline) {
      throw new Error(`Condition not met. Last value: ${JSON.stringify(value)}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

export type Account = { id: string; token: string; phone: string };
export type Service = {
  billerId: string;
  serviceId: string;
  input: Record<string, string>;
};

export class Client {
  private adminAccount?: Account;

  constructor(private readonly system: System) {}

  async call(
    method: 'get' | 'post' | 'patch',
    path: string,
    options: { token?: string; body?: object; key?: string } = {},
  ) {
    let call = request(this.system.app.getHttpServer())[method](path);
    if (options.token) call = call.auth(options.token, { type: 'bearer' });
    if (options.key) call = call.set('Idempotency-Key', options.key);
    return call.send(options.body);
  }

  newPhone() {
    return `+2011${randomInt(10_000_000, 99_999_999)}`;
  }

  async login(phone: string, password = PASSWORD): Promise<Account> {
    const { body } = await this.call('post', '/auth/login', {
      body: { phone, password },
    });
    return { id: body.account.id, token: body.accessToken, phone };
  }

  async admin(): Promise<Account> {
    this.adminAccount ??= await this.login(
      process.env.ADMIN_PHONE as string,
      process.env.ADMIN_PASSWORD,
    );
    return this.adminAccount;
  }

  async customer(topUp?: string): Promise<Account> {
    const phone = this.newPhone();
    const { status, body } = await this.call('post', '/auth/register', {
      body: { fullName: 'Test Customer', phone, password: PASSWORD },
    });
    expect(status).toBe(201);
    const account = { id: body.account.id, token: body.accessToken, phone };
    if (topUp) await this.topUp(account, topUp);
    return account;
  }

  async staff(role: 'AGENT' | 'SUPPORT' | 'ADMIN'): Promise<Account> {
    const phone = this.newPhone();
    const { status } = await this.call('post', '/accounts', {
      token: (await this.admin()).token,
      body: { fullName: `Test ${role}`, phone, password: PASSWORD, role },
    });
    expect(status).toBe(201);
    return this.login(phone);
  }

  async topUp(account: Account, amount: string) {
    const { status } = await this.call('post', '/wallet/top-up', {
      token: account.token,
      key: randomUUID(),
      body: { amount },
    });
    expect(status).toBe(201);
  }

  async service(code: string): Promise<Service> {
    const rows = await this.system.db.query(
      `SELECT b.id AS "billerId", s.id AS "serviceId", f.name AS field
       FROM billers b
       JOIN biller_services s ON s.biller_id = b.id
       JOIN input_fields f ON f.service_id = s.id
       WHERE b.code = $1`,
      [code],
    );
    const { billerId, serviceId, field } = rows[0];
    return { billerId, serviceId, input: { [field]: '01012345678' } };
  }

  async pay(
    payer: Account,
    service: Service,
    billAmount: string,
    options: { key?: string; customerAccountId?: string } = {},
  ) {
    return this.call('post', '/payments', {
      token: payer.token,
      key: options.key ?? randomUUID(),
      body: {
        billerId: service.billerId,
        serviceId: service.serviceId,
        billAmount,
        customerInput: service.input,
        customerAccountId: options.customerAccountId,
      },
    });
  }

  async balance(account: Account): Promise<[string, string]> {
    const { body } = await this.call('get', '/wallet/balance', {
      token: account.token,
    });
    return [body.availableBalance, body.heldBalance];
  }

  async paymentStatus(paymentId: string): Promise<string> {
    const rows = await this.system.db.query(
      `SELECT status FROM payments WHERE id = $1`,
      [paymentId],
    );
    return rows[0].status;
  }

  async history(paymentId: string): Promise<string[]> {
    const rows: { to_status: string }[] = await this.system.db.query(
      `SELECT to_status FROM payment_status_history
       WHERE payment_id = $1 ORDER BY created_at`,
      [paymentId],
    );
    return rows.map((row) => row.to_status);
  }

  /** Waits until the worker has settled every notification of a payment. */
  async notifications(account: Account, accept: (n: Notification) => boolean) {
    return eventually<Notification[]>(
      async () =>
        (await this.call('get', '/notifications', { token: account.token }))
          .body,
      (list) => list.length >= 2 && list.every(accept),
    );
  }
}

export type Notification = {
  channel: string;
  message: string;
  status: string;
  attempts: number;
};
