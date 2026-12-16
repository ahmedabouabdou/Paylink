import {
  BillerAdapter,
  BillerInquiryRequest,
  BillInfo,
  BillerPaymentRequest,
  BillerSubmissionResult,
  BillerStatusRequest,
} from '../interfaces/biller-adapter.interface';

export class AquaCoMockAdapter implements BillerAdapter {
  readonly providerCode = 'AQUACO';

  async inquire(request: BillerInquiryRequest): Promise<BillInfo> {
    return {
      amountDue: '80.00',
      billerReference: `AQUA-${request.serviceId}`,
    };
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
    // Simulate AquaCo's slower SOAP-style integration.
    await new Promise((resolve) => setTimeout(resolve, 2500));

    return {
      status: 'COMPLETED',
      billerReference: `AQUA-${request.paymentReference}`,
      message: 'AquaCo payment confirmed',
      response: {
        provider: 'AQUACO',
        protocol: 'SOAP/XML',
        paymentId: request.paymentId,
        amount: request.amount,
        result: 'SUCCESS',
      },
    };
  }
}