import {
  BillerAdapter,
  BillerInquiryRequest,
  BillInfo,
  BillerPaymentRequest,
  BillerSubmissionResult,
} from '../interfaces/biller-adapter.interface';

export class AquaCoMockAdapter implements BillerAdapter {
  readonly providerCode = 'AQUACO';

  async inquire(request: BillerInquiryRequest): Promise<BillInfo> {
    return {
      amountDue: '80.00',
      billerReference: `AQUA-${request.serviceId}`,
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