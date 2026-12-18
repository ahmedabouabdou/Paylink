import { AquaCoMockAdapter } from './aquaco-mock.adapter';

const payment = {
    paymentId: 'id-1',
    paymentReference: 'PL-1',
    billerId: 'b1',
    serviceId: 's1',
    amount: '20.00',
    customerInput: { account: '123' },
};

const xml = (code: string, message = 'msg', extra = '', status = 200) =>
    new Response(
        `<Response><Code>${code}</Code><Message>${message}</Message>${extra}</Response>`,
        { status, headers: { 'Content-Type': 'application/xml' } },
    );

describe('AquaCoMockAdapter (XML)', () => {
    let adapter: AquaCoMockAdapter;
    let fetchSpy: jest.SpyInstance;

    beforeEach(() => {
        adapter = new AquaCoMockAdapter();
        fetchSpy = jest.spyOn(global, 'fetch');
    });

    afterEach(() => jest.restoreAllMocks());

    describe('submitPayment', () => {
        it('sends an XML request with the reference and amount', async () => {
            fetchSpy.mockResolvedValue(xml('00', 'Paid', '<Reference>AQUA-PL-1</Reference>'));

            await adapter.submitPayment(payment);

            const [url, init] = fetchSpy.mock.calls[0] as [string, RequestInit];
            expect(url).toBe('http://localhost:4002/payments');
            expect((init.headers as Record<string, string>)['Content-Type']).toBe('application/xml');
            expect(init.body).toContain('<PaymentReference>PL-1</PaymentReference>');
            expect(init.body).toContain('<Amount>20.00</Amount>');
        });

        it('returns COMPLETED on code 00', async () => {
            fetchSpy.mockResolvedValue(xml('00', 'Paid', '<Reference>AQUA-PL-1</Reference>'));

            const result = await adapter.submitPayment(payment);

            expect(result.status).toBe('COMPLETED');
            expect(result.billerReference).toBe('AQUA-PL-1');
        });

        it('returns FAILED when the biller refuses the amount (hard case 3)', async () => {
            fetchSpy.mockResolvedValue(xml('01', 'Amount exceeds bill'));

            const result = await adapter.submitPayment(payment);

            expect(result.status).toBe('FAILED');
            expect(result.message).toContain('Amount exceeds bill');
            expect(result.message).toContain('01');
        });

        it('returns UNKNOWN when the reply has no readable code', async () => {
            fetchSpy.mockResolvedValue(
                new Response('<garbage/>', { status: 200 }),
            );

            const result = await adapter.submitPayment(payment);

            expect(result.status).toBe('UNKNOWN');
        });

        it('throws on an HTTP error so the payment becomes Unknown', async () => {
            fetchSpy.mockResolvedValue(new Response('boom', { status: 503 }));

            await expect(adapter.submitPayment(payment)).rejects.toThrow('503');
        });

        it('throws on a network failure or timeout', async () => {
            fetchSpy.mockRejectedValue(new Error('timeout'));

            await expect(adapter.submitPayment(payment)).rejects.toThrow('timeout');
        });

        it('escapes XML special characters in the payment reference', async () => {
            fetchSpy.mockResolvedValue(xml('00'));

            await adapter.submitPayment({ ...payment, paymentReference: 'A<B>&C' });

            const init = fetchSpy.mock.calls[0][1] as RequestInit;
            expect(init.body).toContain('A&lt;B&gt;&amp;C');
        });
    });

    describe('inquire', () => {
        const request = { billerId: 'b1', serviceId: 's1', customerInput: {} };

        it('reads the amount due and reference', async () => {
            fetchSpy.mockResolvedValue(
                xml('00', 'OK', '<AmountDue>80.00</AmountDue><Reference>AQUA-s1</Reference>'),
            );

            expect(await adapter.inquire(request)).toEqual({
                amountDue: '80.00',
                billerReference: 'AQUA-s1',
            });
        });

        it('throws when the biller returns an error code instead of a bill', async () => {
            fetchSpy.mockResolvedValue(xml('02', 'Invalid account'));

            await expect(adapter.inquire(request)).rejects.toThrow('inquiry failed');
        });
    });

    describe('queryStatus', () => {
        it('returns COMPLETED when the biller confirms payment', async () => {
            fetchSpy.mockResolvedValue(xml('00', 'Paid', '<Reference>AQUA-PL-1</Reference>'));

            const result = await adapter.queryStatus({ paymentReference: 'PL-1' });

            expect(result.status).toBe('COMPLETED');
            expect(fetchSpy.mock.calls[0][0]).toBe('http://localhost:4002/status');
        });

        it('returns UNKNOWN when the biller has no record yet', async () => {
            fetchSpy.mockResolvedValue(xml('03', 'Payment not found'));

            const result = await adapter.queryStatus({ paymentReference: 'PL-1' });

            expect(result.status).toBe('UNKNOWN');
        });
    });
});