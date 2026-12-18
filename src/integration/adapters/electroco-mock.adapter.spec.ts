
import { createHmac } from 'node:crypto';

import {
  BillerInquiryRequest,
  BillerPaymentRequest,
} from '../interfaces/biller-adapter.interface';

import { ElectroCoMockAdapter } from './electroco-mock.adapter';

describe('ElectroCo API v2 adapter', () => {
  const secret =
    'electroco-v2-test-secret-at-least-32-characters';

  const originalFetch = global.fetch;
  const originalSecret = process.env.ELECTROCO_API_SECRET;
  const originalUrl = process.env.ELECTROCO_URL;

  const mockFetch = jest.fn();

  let adapter: ElectroCoMockAdapter;

  function response(data: unknown, status = 200): Response {
    return {
      ok: status >= 200 && status < 300,
      status,
      json: async () => data,
    } as Response;
  }

  beforeEach(() => {
    process.env.ELECTROCO_API_SECRET = secret;
    process.env.ELECTROCO_URL = 'http://electroco.test';

    global.fetch = mockFetch as unknown as typeof fetch;

    mockFetch.mockReset();

    adapter = new ElectroCoMockAdapter();
  });

  afterEach(() => {
    global.fetch = originalFetch;

    if (originalSecret === undefined) {
      delete process.env.ELECTROCO_API_SECRET;
    } else {
      process.env.ELECTROCO_API_SECRET = originalSecret;
    }

    if (originalUrl === undefined) {
      delete process.env.ELECTROCO_URL;
    } else {
      process.env.ELECTROCO_URL = originalUrl;
    }
  });

  function expectValidSignature(
    path: string,
  ): void {
    const [url, init] = mockFetch.mock.calls[0] as [
      string,
      RequestInit,
    ];

    const headers = init.headers as Record<string, string>;

    const timestamp = headers['X-ElectroCo-Timestamp'];
    const signature = headers['X-ElectroCo-Signature'];

    const body = typeof init.body === 'string'
      ? init.body
      : '';

    const method = init.method ?? 'GET';

    const expected = createHmac('sha256', secret)
      .update([
        method,
        path,
        timestamp,
        body,
      ].join('\n'))
      .digest('hex');

    expect(url).toBe(`http://electroco.test${path}`);
    expect(signature).toBe(expected);
    expect(timestamp).toBeDefined();
  }

  it('should inquire using v2 fields and convert piasters to EGP', async () => {
    mockFetch.mockResolvedValueOnce(
      response({
        billAmountPiasters: 12550,
        billerInquiryReference: 'ECO-V2-INQ-123',
      }),
    );

    const request: BillerInquiryRequest = {
      billerId: 'biller-1',
      serviceId: 'service-1',
      customerInput: {
        meterNumber: '12345678',
      },
    };

    const result = await adapter.inquire(request);

    expect(result).toEqual({
      amountDue: '125.50',
      billerReference: 'ECO-V2-INQ-123',
    });

    const [, init] = mockFetch.mock.calls[0] as [
      string,
      RequestInit,
    ];

    expect(JSON.parse(init.body as string)).toEqual({
      billerCode: 'biller-1',
      serviceCode: 'service-1',
      customerIdentifiers: {
        meterNumber: '12345678',
      },
    });

    expectValidSignature('/v2/inquiries');
  });

  it('should convert EGP into integer piasters when submitting payment', async () => {
    mockFetch.mockResolvedValueOnce(
      response({
        paymentStatus: 'PAID',
        billerTransactionReference: 'ECO-V2-PAY-123',
        amountPiasters: 35250,
      }),
    );

    const request: BillerPaymentRequest = {
      paymentId: 'payment-123',
      paymentReference: 'PAY-123',
      billerId: 'biller-1',
      serviceId: 'service-1',
      amount: '352.50',
      customerInput: {
        meterNumber: '12345678',
      },
    };

    const result = await adapter.submitPayment(request);

    expect(result.status).toBe('COMPLETED');

    expect(result.billerReference).toBe(
      'ECO-V2-PAY-123',
    );

    const [url, init] = mockFetch.mock.calls[0] as [
      string,
      RequestInit,
    ];

    const payload = JSON.parse(init.body as string);

    expect(url).toBe(
      'http://electroco.test/v2/payments',
    );

    expect(payload.amountPiasters).toBe(35250);
    expect(payload.clientReference).toBe('PAY-123');

    expect(payload).not.toHaveProperty('amount');
    expect(payload).not.toHaveProperty('paymentReference');

    expectValidSignature('/v2/payments');
  });

  it('should sign status re-query requests', async () => {
    mockFetch.mockResolvedValueOnce(
      response({
        paymentStatus: 'PAID',
        billerTransactionReference: 'ECO-V2-PAY-123',
      }),
    );

    const result = await adapter.queryStatus({
      paymentReference: 'PAY-123',
    });

    expect(result.status).toBe('COMPLETED');

    expectValidSignature('/v2/payments/PAY-123');
  });

  it('should reject amounts with more than two decimal places', async () => {
    const request: BillerPaymentRequest = {
      paymentId: 'payment-123',
      paymentReference: 'PAY-123',
      billerId: 'biller-1',
      serviceId: 'service-1',
      amount: '10.555',
      customerInput: {},
    };

    await expect(
      adapter.submitPayment(request),
    ).rejects.toThrow('Invalid ElectroCo payment amount');

    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('should reject payment requests when the signing secret is missing', async () => {
    delete process.env.ELECTROCO_API_SECRET;

    const request: BillerPaymentRequest = {
      paymentId: 'payment-123',
      paymentReference: 'PAY-123',
      billerId: 'biller-1',
      serviceId: 'service-1',
      amount: '10.00',
      customerInput: {},
    };

    await expect(
      adapter.submitPayment(request),
    ).rejects.toThrow('ELECTROCO_API_SECRET');

    expect(mockFetch).not.toHaveBeenCalled();
  });
});
