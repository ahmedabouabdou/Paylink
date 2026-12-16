import {
    BillerAdapter,
    BillerInquiryRequest,
    BillInfo,
    BillerPaymentRequest,
    BillerSubmissionResult,
    BillerStatusRequest,
} from '../interfaces/biller-adapter.interface';

export class TopUpNetMockAdapter implements BillerAdapter {
    readonly providerCode = 'TOPUPNET';

    async inquire(request: BillerInquiryRequest): Promise<BillInfo> {
        return {
            amountDue: '50.00',
            billerReference: `TOPUP-${request.serviceId}`,
        };
    }
    async queryStatus(
        request: BillerStatusRequest,
    ): Promise<BillerSubmissionResult> {
        const res = await fetchWithTimeout(
            `${this.baseUrl}/topup/${encodeURIComponent(request.paymentReference)}`,
        );
        const data = (await res.json().catch(() => ({}))) as TopUpNetResponse;
        const response = { provider: 'TOPUPNET', requery: true, ...data };

        if (data.status === 'SUCCESS') {
            return { status: 'COMPLETED', billerReference: data.reference, response };
        }
        if (data.status === 'FAILED') {
            return { status: 'FAILED', message: 'TopUpNet reports the top-up failed', response };
        }
        return { status: 'UNKNOWN', message: 'TopUpNet has no final result yet', response };
    }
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