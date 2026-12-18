import { ConflictException } from '@nestjs/common';
import { EntityManager } from 'typeorm';

import { FeeCalculatorService } from './fee-calculator.service';
import { FeeRuleRow } from './fees/fee-strategy';

const rule = (overrides: Partial<FeeRuleRow>): FeeRuleRow => ({
    strategy: 'FIXED',
    fixed_amount: null,
    rate: null,
    min_fee: null,
    tier_threshold: null,
    low_fee: null,
    high_fee: null,
    ...overrides,
});

describe('FeeCalculatorService', () => {
    let query: jest.Mock;
    let manager: EntityManager;
    let service: FeeCalculatorService;

    const noPromotion = [{ active_promotion: false }];

    const fee = (amount: string) =>
        service.calculateFee(manager, 'service-1', 'biller-1', amount);

    beforeEach(() => {
        query = jest.fn();
        manager = { query } as unknown as EntityManager;
        service = new FeeCalculatorService();
    });

    it('returns 0.00 during an active promotion without reading the fee rule', async () => {
        query.mockResolvedValueOnce([{ active_promotion: true }]);

        expect(await fee('100.00')).toBe('0.00');
        expect(query).toHaveBeenCalledTimes(1);
    });

    it('calculates a fixed fee', async () => {
        query
            .mockResolvedValueOnce(noPromotion)
            .mockResolvedValueOnce([rule({ fixed_amount: '2.50' })]);

        expect(await fee('80.00')).toBe('2.50');
    });

    it('calculates a percentage fee', async () => {
        query
            .mockResolvedValueOnce(noPromotion)
            .mockResolvedValueOnce([
                rule({ strategy: 'PERCENTAGE', rate: '1.5000', min_fee: '1.00' }),
            ]);

        expect(await fee('1000.00')).toBe('15.00');
    });

    it('applies the minimum of a percentage fee', async () => {
        query
            .mockResolvedValueOnce(noPromotion)
            .mockResolvedValueOnce([
                rule({ strategy: 'PERCENTAGE', rate: '1.5000', min_fee: '2.00' }),
            ]);

        expect(await fee('10.00')).toBe('2.00');
    });

    it('calculates a tiered fee above the threshold', async () => {
        query
            .mockResolvedValueOnce(noPromotion)
            .mockResolvedValueOnce([
                rule({
                    strategy: 'TIERED',
                    tier_threshold: '100.00',
                    low_fee: '2.00',
                    high_fee: '5.00',
                }),
            ]);

        expect(await fee('250.00')).toBe('5.00');
    });

    it('still charges the fee when the promotion query returns no row', async () => {
        query
            .mockResolvedValueOnce([])
            .mockResolvedValueOnce([rule({ fixed_amount: '3.00' })]);

        expect(await fee('50.00')).toBe('3.00');
    });

    it('fails when no fee rule is configured', async () => {
        query.mockResolvedValueOnce(noPromotion).mockResolvedValueOnce([]);

        await expect(fee('10.00')).rejects.toThrow(ConflictException);
        query.mockResolvedValueOnce(noPromotion).mockResolvedValueOnce([]);
        await expect(fee('10.00')).rejects.toThrow('has not been configured');
    });

    it('fails when several fee rules exist for one service', async () => {
        query
            .mockResolvedValueOnce(noPromotion)
            .mockResolvedValueOnce([rule({ fixed_amount: '1.00' }), rule({ fixed_amount: '2.00' })]);

        await expect(fee('10.00')).rejects.toThrow('Multiple fee rules');
    });

    it('fails for an unsupported strategy', async () => {
        query
            .mockResolvedValueOnce(noPromotion)
            .mockResolvedValueOnce([rule({ strategy: 'MAGIC' as FeeRuleRow['strategy'] })]);

        await expect(fee('10.00')).rejects.toThrow('Unsupported fee strategy');
    });

    it('fails when the chosen strategy is missing its values', async () => {
        query
            .mockResolvedValueOnce(noPromotion)
            .mockResolvedValueOnce([rule({ strategy: 'PERCENTAGE', rate: '1.5000' })]);

        await expect(fee('10.00')).rejects.toThrow('Invalid percentage fee configuration');
    });
});