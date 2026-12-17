
import { createHmac } from 'node:crypto';

import {
  BillerAdapter,
  BillerInquiryRequest,
  BillInfo,
  BillerPaymentRequest,
  BillerSubmissionResult,
  BillerStatusRequest,
} from '../interfaces/biller-adapter.interface';

import {
  billerUrl,
  fetchWithTimeout,
  readJson,
} from './http';

type ElectroCoInquiryResponse = {
  billAmountPiasters?: number;
  billerInquiryReference?: string;
  errorCode?: string;
  errorMessage?: string;
};

type ElectroCoPaymentResponse = {
  paymentStatus?: string;
  billerTransactionReference?: string;
  amountPiasters?: number;
  errorCode?: string;
  errorMessage?: string;
};

function egpToPiasters(amount: string): number {
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(amount.trim());

  if (!match) {
    throw new Error('Invalid ElectroCo payment amount');
  }

  const whole = BigInt(match[1]);
  const fraction = BigInt((match[2] ?? '').padEnd(2, '0'));

  const piasters = whole * 100n + fraction;

  if (
    piasters <= 0n ||
    piasters > BigInt(Number.MAX_SAFE_INTEGER)
  ) {
    throw new Error('ElectroCo payment amount is out of range');
  }

  return Number(piasters);
}

function piastersToEgp(amount: number): string {
  if (!Number.isSafeInteger(amount) || amount <= 0) {
    throw new Error('Invalid ElectroCo piasters response');
  }

  const value = BigInt(amount);
  const pounds = value / 100n;
  const piasters = (value % 100n)
    .toString()
    .padStart(2, '0');

  return `${pounds}.${piasters}`;
}

export class ElectroCoMockAdapter implements BillerAdapter {
  readonly providerCode = 'ELECTROCO';

  private readonly baseUrl = billerUrl(
    'ELECTROCO_URL',
    4001,
  ).replace(/\/+$/, '');

  private getSecret(): string {
    const secret = process.env.ELECTROCO_API_SECRET;

    if (!secret || secret.length < 32) {
      throw new Error(
        'ELECTROCO_API_SECRET must contain at least 32 characters',
      );
    }

    return secret;
  }

  private async signedRequest(
    method: 'GET' | 'POST',
    path: string,
    payload?: Record<string, unknown>,
  ): Promise<Response> {
    const timestamp = Math.floor(Date.now() / 1000).toString();

    const body =
      payload === undefined ? '' : JSON.stringify(payload);

    const canonicalRequest = [
      method,
      path,
      timestamp,
      body,
    ].join('\n');

    const signature = createHmac(
      'sha256',
      this.getSecret(),
    )
      .update(canonicalRequest)
      .digest('hex');

    return fetchWithTimeout(
      `${this.baseUrl}${path}`,
      {
        method,
        headers: {
          'Content-Type': 'application/json',
          'X-ElectroCo-Timestamp': timestamp,
          'X-ElectroCo-Signature': signature,
        },
        ...(payload === undefined ? {} : { body }),
      },
    );
  }

  async inquire(
    request: BillerInquiryRequest,
  ): Promise<BillInfo> {
    const payload = {
      billerCode: request.billerId,
      serviceCode: request.serviceId,
      customerIdentifiers: request.customerInput,
    };

    const data = await readJson<ElectroCoInquiryResponse>(
      await this.signedRequest(
        'POST',
        '/v2/inquiries',
        payload,
      ),
    );

    if (
      typeof data.billAmountPiasters !== 'number' ||
      !Number.isSafeInteger(data.billAmountPiasters) ||
      typeof data.billerInquiryReference !== 'string'
    ) {
      throw new Error('Invalid ElectroCo v2 inquiry response');
    }

    return {
      amountDue: piastersToEgp(data.billAmountPiasters),
      billerReference: data.billerInquiryReference,
    };
  }

  async submitPayment(
    request: BillerPaymentRequest,
  ): Promise<BillerSubmissionResult> {
    const payload = {
      paylinkPaymentId: request.paymentId,
      clientReference: request.paymentReference,
      billerCode: request.billerId,
      serviceCode: request.serviceId,
      amountPiasters: egpToPiasters(request.amount),
      customerIdentifiers: request.customerInput,
    };

    const data = await readJson<ElectroCoPaymentResponse>(
      await this.signedRequest(
        'POST',
        '/v2/payments',
        payload,
      ),
    );

    const response = {
      provider: 'ELECTROCO',
      apiVersion: 'v2',
      ...data,
    };

    if (data.paymentStatus === 'PAID') {
      return {
        status: 'COMPLETED',
        billerReference: data.billerTransactionReference,
        response,
      };
    }

    if (data.paymentStatus === 'REJECTED') {
      return {
        status: 'FAILED',
        billerReference: data.billerTransactionReference,
        message: data.errorMessage ?? 'ElectroCo rejected payment',
        response,
      };
    }

    if (data.paymentStatus === 'PENDING') {
      return {
        status: 'PENDING',
        billerReference: data.billerTransactionReference,
        response,
      };
    }

    return {
      status: 'UNKNOWN',
      message:
        'ElectroCo has not confirmed the payment result',
      response,
    };
  }

  async queryStatus(
    request: BillerStatusRequest,
  ): Promise<BillerSubmissionResult> {
    const path = `/v2/payments/${encodeURIComponent(
      request.paymentReference,
    )}`;

    const res = await this.signedRequest('GET', path);

    const data = (await res.json().catch(() => ({}))) as
      ElectroCoPaymentResponse;

    const response = {
      provider: 'ELECTROCO',
      apiVersion: 'v2',
      requery: true,
      ...data,
    };

    if (res.ok && data.paymentStatus === 'PAID') {
      return {
        status: 'COMPLETED',
        billerReference: data.billerTransactionReference,
        message: 'ElectroCo confirmed payment on re-query',
        response,
      };
    }

    if (res.ok && data.paymentStatus === 'REJECTED') {
      return {
        status: 'FAILED',
        billerReference: data.billerTransactionReference,
        message: data.errorMessage ?? 'ElectroCo rejected payment',
        response,
      };
    }

    if (res.ok && data.paymentStatus === 'PENDING') {
      return {
        status: 'PENDING',
        response,
      };
    }

    return {
      status: 'UNKNOWN',
      message: `ElectroCo has no confirmed result yet (HTTP ${res.status})`,
      response,
    };
  }
}
