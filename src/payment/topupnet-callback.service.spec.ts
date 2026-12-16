import { NotFoundException, ConflictException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { TopUpNetCallbackService } from './topupnet-callback.service';
import { PaymentStatusService } from './payment-status.service';

describe('TopUpNetCallbackService (hard case 6: duplicate callback)', () => {
    const dto = {
        reference: 'TOPUP-PAY-1',
        paymentReference: 'PAY-1',
        status: 'SUCCESS' as const,
    };

    let query: jest.Mock;
    let statusService: { completePayment: jest.Mock; failPayment: jest.Mock };
    let service: TopUpNetCallbackService;

    beforeEach(() => {
        query = jest.fn();
        statusService = {
            completePayment: jest.fn().mockResolvedValue({}),
            failPayment: jest.fn().mockResolvedValue({}),
        };
        service = new TopUpNetCallbackService(
            { query } as unknown as DataSource,
            statusService as unknown as PaymentStatusService,
        );
    });

    const payment = [{ id: 'p1', biller_id: 'b1' }];

    it('completes the payment on the first SUCCESS callback', async () => {
        query
            .mockResolvedValueOnce(payment)       // find payment
            .mockResolvedValueOnce([{ id: 'cb1' }]) // insert callback (new)
            .mockResolvedValue([]);
        const result = await service.handle(dto);
        expect(statusService.completePayment).toHaveBeenCalledTimes(1);
        expect(result.duplicate).toBeUndefined();
    });

    it('ignores a duplicate callback: no second capture', async () => {
        query
            .mockResolvedValueOnce(payment)
            .mockResolvedValueOnce([])            // insert hit the unique index
            .mockResolvedValue([]);
        const result = await service.handle(dto);
        expect(result.duplicate).toBe(true);
        expect(statusService.completePayment).not.toHaveBeenCalled();
        expect(statusService.failPayment).not.toHaveBeenCalled();
    });

    it('fails and refunds the payment on a FAILED callback', async () => {
        query
            .mockResolvedValueOnce(payment)
            .mockResolvedValueOnce([{ id: 'cb2' }])
            .mockResolvedValue([]);
        await service.handle({ ...dto, status: 'FAILED' });
        expect(statusService.failPayment).toHaveBeenCalledTimes(1);
        expect(statusService.completePayment).not.toHaveBeenCalled();
    });

    it('throws NotFound for an unknown payment reference', async () => {
        query.mockResolvedValueOnce([]);
        await expect(service.handle(dto)).rejects.toThrow(NotFoundException);
    });

    it('ignores a conflicting late callback instead of crashing', async () => {
        query
            .mockResolvedValueOnce(payment)
            .mockResolvedValueOnce([{ id: 'cb3' }])
            .mockResolvedValue([]);
        statusService.completePayment.mockRejectedValue(
            new ConflictException('Payment cannot move from Failed to Completed'),
        );
        const result = await service.handle(dto);
        expect(result.ignored).toBe(true);
    });
});