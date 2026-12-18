import {
  BillerAdapter,
  BillerInquiryRequest,
  BillInfo,
  BillerPaymentRequest,
  BillerSubmissionResult,
  BillerStatusRequest,
} from '../interfaces/biller-adapter.interface';
import { billerUrl, fetchWithTimeout } from './http';

function escapeXml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function tag(xml: string, name: string): string | undefined {
  return xml.match(new RegExp(`<${name}>([^<]*)</${name}>`))?.[1];
}

export class AquaCoMockAdapter implements BillerAdapter {
  readonly providerCode = 'AQUACO';
  private readonly baseUrl = billerUrl('AQUACO_URL', 4002);

  private async post(path: string, body: string): Promise<Response> {
    const res = await fetchWithTimeout(`${this.baseUrl}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/xml' },
      body,
    });
    if (!res.ok) {
      throw new Error(`AquaCo returned HTTP ${res.status}`);
    }
    return res;
  }

  async inquire(request: BillerInquiryRequest): Promise<BillInfo> {
    const res = await this.post(
      '/inquiry',
      `<Request><ServiceId>${escapeXml(request.serviceId)}</ServiceId></Request>`,
    );
    const xml = await res.text();
    const amountDue = tag(xml, 'AmountDue');
    const billerReference = tag(xml, 'Reference');

    if (!amountDue || !billerReference) {
      throw new Error(`AquaCo inquiry failed (code ${tag(xml, 'Code')})`);
    }
    return { amountDue, billerReference };
  }

  async queryStatus(
    request: BillerStatusRequest,
  ): Promise<BillerSubmissionResult> {
    const res = await this.post(
      '/status',
      `<Request><PaymentReference>${escapeXml(request.paymentReference)}</PaymentReference></Request>`,
    );
    const xml = await res.text();
    const code = tag(xml, 'Code');
    const response = {
      provider: 'AQUACO',
      requery: true,
      code,
      message: tag(xml, 'Message'),
    };

    if (code === '00') {
      return {
        status: 'COMPLETED',
        billerReference: tag(xml, 'Reference'),
        message: 'AquaCo confirmed the payment on re-query',
        response,
      };
    }

    return {
      status: 'UNKNOWN',
      message: `AquaCo has no confirmed result yet (code ${code})`,
      response,
    };
  }
  async submitPayment(
    request: BillerPaymentRequest,
  ): Promise<BillerSubmissionResult> {
    const res = await this.post(
      '/payments',
      `<Request><PaymentReference>${escapeXml(request.paymentReference)}</PaymentReference><Amount>${escapeXml(request.amount)}</Amount></Request>`,
    );
    const xml = await res.text();
    const code = tag(xml, 'Code');
    const message = tag(xml, 'Message');
    const response = { provider: 'AQUACO', code, message };

    if (code === '00') {
      return { status: 'COMPLETED', billerReference: tag(xml, 'Reference'), response };
    }
    if (code) {
      return { status: 'FAILED', message: `AquaCo rejected the payment: ${message} (code ${code})`, response };
    }
    return { status: 'UNKNOWN', message: 'AquaCo sent an unreadable reply', response };
  }
}