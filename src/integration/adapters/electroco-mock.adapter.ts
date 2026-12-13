
import {
    BillerAdapter,
    BillerPaymentRequest,
    BillerSubmissionResult,
} from '../interfaces/biller-adapter.interface';

export class ElectroCoMockAdapter implements BillerAdapter {
    readonly providerCode = 'ELECTROCO';

    async submitPayment(
        request: BillerPaymentRequest,
    ): Promise<BillerSubmissionResult> {
        return {
            status: 'COMPLETED',
            billerReference: `ECO-${request.paymentReference}`,
            message: 'ElectroCo payment confirmed',
            response: {
                provider: 'ELECTROCO',
                protocol: 'REST/JSON',
                paymentId: request.paymentId,
                amount: request.amount,
                result: 'SUCCESS',
            },
        };
    }
}
