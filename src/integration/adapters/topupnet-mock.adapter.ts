
import {
    BillerAdapter,
    BillerPaymentRequest,
    BillerSubmissionResult,
} from '../interfaces/biller-adapter.interface';

export class TopUpNetMockAdapter implements BillerAdapter {
    readonly providerCode = 'TOPUPNET';

    async submitPayment(
        request: BillerPaymentRequest,
    ): Promise<BillerSubmissionResult> {
        // TopUpNet accepts the request first.
        // Its final result arrives later through a callback.

        return {
            status: 'PENDING',
            billerReference: `TOPUP-${request.paymentReference}`,
            message: 'TopUpNet accepted the request. Awaiting callback.',
            response: {
                provider: 'TOPUPNET',
                protocol: 'REST/JSON',
                paymentId: request.paymentId,
                result: 'ACCEPTED',
            },
        };
    }
}
