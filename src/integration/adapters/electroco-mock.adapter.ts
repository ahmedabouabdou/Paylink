import {
    BillerAdapter,
    BillerInquiryRequest,
    BillInfo,
    BillerPaymentRequest,
    BillerSubmissionResult,
    BillerStatusRequest,
} from '../interfaces/biller-adapter.interface';
import { billerUrl, fetchWithTimeout, postJson, readJson } from './http';

type ElectroCoResponse = {
    status?: string;
    reference?: string;
    amountDue?: string;
};

export class ElectroCoMockAdapter implements BillerAdapter {
    readonly providerCode = 'ELECTROCO';
    private readonly baseUrl = billerUrl('ELECTROCO_URL', 4001);

    async inquire(request: BillerInquiryRequest): Promise<BillInfo> {
        const data = await readJson<ElectroCoResponse>(
            await postJson(`${this.baseUrl}/inquiry`, request),
        );
        return { amountDue: data.amountDue!, billerReference: data.reference! };
    }

    async submitPayment(
        request: BillerPaymentRequest,
    ): Promise<BillerSubmissionResult> {
        const data = await readJson<ElectroCoResponse>(
            await postJson(`${this.baseUrl}/payments`, request),
        );
        const response = { provider: 'ELECTROCO', ...data };

        if (data.status === 'SUCCESS') {
            return { status: 'COMPLETED', billerReference: data.reference, response };
        }
        return { status: 'UNKNOWN', message: 'ElectroCo has no confirmed result yet', response };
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