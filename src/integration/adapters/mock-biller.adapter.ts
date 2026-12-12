import {
  BillerAdapter,
  BillerPaymentRequest,
  BillerSubmissionResult,
} from '../interfaces/biller-adapter.interface';

export class MockBillerAdapter implements BillerAdapter {
  readonly providerCode = 'MOCK';

  async submitPayment(
    request: BillerPaymentRequest,
  ): Promise<BillerSubmissionResult> {
    return {
      status: 'COMPLETED',
      billerReference: `MOCK-${request.paymentReference}`,
      message: 'Mock payment completed successfully',
      response: {
        mock: true,
        paymentId: request.paymentId,
      },
    };
  }
}