import {
    BillerAdapter,
    BillerInquiryRequest,
    BillInfo,
    BillerPaymentRequest,
    BillerSubmissionResult,
    BillerStatusRequest,
} from '../interfaces/biller-adapter.interface';
import { billerUrl, fetchWithTimeout, postJson, readJson } from './http';

type TopUpNetResponse = {
    status?: string;
    reference?: string;
    amountDue?: string;
};

export class TopUpNetMockAdapter implements BillerAdapter {
    readonly providerCode = 'TOPUPNET';
    private readonly baseUrl = billerUrl('TOPUPNET_URL', 4003);

    async inquire(request: BillerInquiryRequest): Promise<BillInfo> {
        const data = await readJson<TopUpNetResponse>(
            await postJson(`${this.baseUrl}/inquiry`, request),
        );
        return { amountDue: data.amountDue!, billerReference: data.reference! };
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
        // TopUpNet accepts first; the final result arrives through a callback.
        const data = await readJson<TopUpNetResponse>(
            await postJson(`${this.baseUrl}/topup`, request),
        );
        return {
            status: 'PENDING',
            billerReference: data.reference,
            message: 'TopUpNet accepted the request. Awaiting callback.',
            response: { provider: 'TOPUPNET', ...data },
        };
    }
}