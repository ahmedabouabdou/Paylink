import { createFeeStrategy, FeeRuleRow } from './fee-strategy';

const rule = (values: Partial<FeeRuleRow>): FeeRuleRow => ({
    strategy: 'FIXED',
    fixed_amount: null,
    rate: null,
    min_fee: null,
    tier_threshold: null,
    low_fee: null,
    high_fee: null,
    ...values,
});

const fee = (values: Partial<FeeRuleRow>, cents: bigint) =>
    createFeeStrategy(rule(values)).calculate(cents);

describe('fee strategies', () => {
    it('charges a fixed fee', () => {
        expect(fee({ fixed_amount: '3.50' }, 10000n)).toBe(350n);
    });

    it('charges a percentage, rounding half up', () => {
        const values = { strategy: 'PERCENTAGE' as const, rate: '1.5000', min_fee: '1.00' };
        expect(fee(values, 10000n)).toBe(150n);
        expect(fee(values, 10033n)).toBe(150n);
        expect(fee(values, 10034n)).toBe(151n);
    });

    it('applies the minimum percentage fee', () => {
        expect(fee({ strategy: 'PERCENTAGE', rate: '1.5000', min_fee: '2.00' }, 1000n)).toBe(200n);
    });

    it('switches tier only above the threshold', () => {
        const values = {
            strategy: 'TIERED' as const,
            tier_threshold: '500.00',
            low_fee: '2.00',
            high_fee: '5.00',
        };
        expect(fee(values, 50000n)).toBe(200n);
        expect(fee(values, 50001n)).toBe(500n);
    });

    it('rejects an incomplete rule', () => {
        expect(() => createFeeStrategy(rule({}))).toThrow('Invalid fixed fee configuration');
    });
});