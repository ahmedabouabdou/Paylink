import {
    BillerAdapter,
    BillerInquiryRequest,
    BillInfo,
    BillerPaymentRequest,
    BillerSubmissionResult,
    BillerStatusRequest,
} from '../interfaces/biller-adapter.interface';

export class ElectroCoMockAdapter implements BillerAdapter {
    readonly providerCode = 'ELECTROCO';


    async inquire(request: BillerInquiryRequest): Promise<BillInfo> {
        return {
            amountDue: '125.50',
            billerReference: `ECO-${request.serviceId}`,
        };
    }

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
    async queryStatus(
        request: BillerStatusRequest,
    ): Promise<BillerSubmissionResult> {
        const res = await fetchWithTimeout(
            `${this.baseUrl}/payments/${encodeURIComponent(request.paymentReference)}`,
        );
        const data = (await res.json().catch(() => ({}))) as ElectroCoResponse;

        if (res.ok && data.status === 'SUCCESS') {
            return {
                status: 'COMPLETED',
                billerReference: data.reference,
                message: 'ElectroCo confirmed the payment on re-query',
                response: { provider: 'ELECTROCO', requery: true, ...data },
            };
        }

        return {
            status: 'UNKNOWN',
            message: `ElectroCo has no confirmed result yet (HTTP ${res.status})`,
            response: { provider: 'ELECTROCO', requery: true, ...data },
        };
    }
}