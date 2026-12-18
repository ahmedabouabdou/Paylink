import { ConflictException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import {
    UnknownRequeryService,
    REQUERY_SCHEDULE_MINUTES,
} from './unknown-requery.service';
import { BillerAdapterFactory } from '../integration/services/biller-adapter.factory';
import { PaymentStatusService } from './payment-status.service';

describe('UnknownRequeryService (FR-13, hard case 2)', () => {
    const job = {
        payment_id: 'p1',
        provider_code: 'ELECTROCO',
        requery_count: 0,
        payment_reference: 'PAY-1',
        biller_reference: null,
    };

    let query: jest.Mock;
    let queryStatus: jest.Mock;
    let statusService: { completePayment: jest.Mock; failPayment: jest.Mock };
    let service: UnknownRequeryService;

    beforeEach(() => {
        query = jest.fn();
        queryStatus = jest.fn();
        statusService = {
            completePayment: jest.fn().mockResolvedValue({}),
            failPayment: jest.fn().mockResolvedValue({}),
        };
        const factory = {
            getAdapter: jest.fn().mockReturnValue({ queryStatus }),
        };
        service = new UnknownRequeryService(
            { query } as unknown as DataSource,
            factory as unknown as BillerAdapterFactory,
            statusService as unknown as PaymentStatusService,
        );
    });

    // 1st query = find due jobs, 2nd = claim the job, the rest = updates
    const dueAndClaimed = () =>
        query
            .mockResolvedValueOnce([job])
            .mockResolvedValueOnce([{ payment_id: 'p1' }])
            .mockResolvedValue([]);

    it('uses the 1, 5 and 15 minute schedule', () => {
        expect(REQUERY_SCHEDULE_MINUTES).toEqual([1, 5, 15]);
    });

    it('completes the payment when the biller confirms it was paid', async () => {
        dueAndClaimed();
        queryStatus.mockResolvedValue({ status: 'COMPLETED', billerReference: 'ECO-1' });
        await service.processDueJobs();
        expect(statusService.completePayment).toHaveBeenCalledWith('p1', 'ECO-1', undefined);
    });

    it('fails and refunds when the biller says it failed', async () => {
        dueAndClaimed();
        queryStatus.mockResolvedValue({ status: 'FAILED', message: 'rejected' });
        await service.processDueJobs();
        expect(statusService.failPayment).toHaveBeenCalledTimes(1);
    });

    it('keeps the payment Unknown when the biller still cannot say', async () => {
        dueAndClaimed();
        queryStatus.mockResolvedValue({ status: 'UNKNOWN' });
        await service.processDueJobs();
        expect(statusService.completePayment).not.toHaveBeenCalled();
        expect(statusService.failPayment).not.toHaveBeenCalled();
    });

    it('does not crash or change anything when the re-query itself fails', async () => {
        dueAndClaimed();
        queryStatus.mockRejectedValue(new Error('network down'));
        await expect(service.processDueJobs()).resolves.toBe(1);
        expect(statusService.completePayment).not.toHaveBeenCalled();
    });

    it('skips a job another instance already claimed', async () => {
        query
            .mockResolvedValueOnce([job])
            .mockResolvedValueOnce([])        // claim lost
            .mockResolvedValue([]);
        await service.processDueJobs();
        expect(queryStatus).not.toHaveBeenCalled();
    });

    it('survives a payment that was resolved meanwhile (409)', async () => {
        dueAndClaimed();
        queryStatus.mockResolvedValue({ status: 'COMPLETED', billerReference: 'X' });
        statusService.completePayment.mockRejectedValue(new ConflictException('final'));
        await expect(service.processDueJobs()).resolves.toBe(1);
    });
});