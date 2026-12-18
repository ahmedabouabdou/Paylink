import { TopUpNetMockAdapter } from './topupnet-mock.adapter';

const payment = {
    paymentId: 'id-1',
    paymentReference: 'PL-1',
    billerId: 'b1',
    serviceId: 's1',
    amount: '50.00',
    customerInput: { phone: '01000000000' },
};

const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json' },
    });

describe('TopUpNetMockAdapter (async + callback)', () => {
    let adapter: TopUpNetMockAdapter;
    let fetchSpy: jest.SpyInstance;

    beforeEach(() => {
        adapter = new TopUpNetMockAdapter();
        fetchSpy = jest.spyOn(global, 'fetch');
    });

    afterEach(() => jest.restoreAllMocks());

    describe('submitPayment', () => {
        it('returns PENDING because the final result comes by callback', async () => {
            fetchSpy.mockResolvedValue(
                json({ status: 'ACCEPTED', reference: 'TOPUP-PL-1' }, 202),
            );

            const result = await adapter.submitPayment(payment);

            expect(result.status).toBe('PENDING');
            expect(result.billerReference).toBe('TOPUP-PL-1');
        });

        it('posts the payment to /topup as JSON', async () => {
            fetchSpy.mockResolvedValue(json({ status: 'ACCEPTED', reference: 'X' }, 202));

            await adapter.submitPayment(payment);

            const [url, init] = fetchSpy.mock.calls[0] as [string, RequestInit];
            expect(url).toBe('http://localhost:4003/topup');
            expect(init.method).toBe('POST');
            expect(JSON.parse(init.body as string).paymentReference).toBe('PL-1');
        });

        it('throws on a server error so the payment becomes Unknown', async () => {
            fetchSpy.mockResolvedValue(json({ error: 'down' }, 500));

            await expect(adapter.submitPayment(payment)).rejects.toThrow('500');
        });
    });

    describe('inquire', () => {
        it('reads the amount due and reference', async () => {
            fetchSpy.mockResolvedValue(json({ amountDue: '50.00', reference: 'TOPUP-s1' }));

            expect(
                await adapter.inquire({ billerId: 'b1', serviceId: 's1', customerInput: {} }),
            ).toEqual({ amountDue: '50.00', billerReference: 'TOPUP-s1' });
        });
    });

    describe('queryStatus', () => {
        it.each([
            ['SUCCESS', 'COMPLETED'],
            ['FAILED', 'FAILED'],
            ['PENDING', 'UNKNOWN'],
        ])('maps biller status %s to %s', async (billerStatus, expected) => {
            fetchSpy.mockResolvedValue(json({ status: billerStatus, reference: 'TOPUP-PL-1' }));

            const result = await adapter.queryStatus({ paymentReference: 'PL-1' });

            expect(result.status).toBe(expected);
        });

        it('returns UNKNOWN when the biller has no record (404)', async () => {
            fetchSpy.mockResolvedValue(json({ status: 'NOT_FOUND' }, 404));

            const result = await adapter.queryStatus({ paymentReference: 'PL-1' });

            expect(result.status).toBe('UNKNOWN');
        });

        it('asks the biller by payment reference', async () => {
            fetchSpy.mockResolvedValue(json({ status: 'SUCCESS' }));

            await adapter.queryStatus({ paymentReference: 'PL-1' });

            expect(fetchSpy.mock.calls[0][0]).toBe('http://localhost:4003/topup/PL-1');
        });
    });
});