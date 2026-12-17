import { ConflictException } from '@nestjs/common';

import { moneyToCents } from './money';

export type FeeRuleRow = {
    strategy: 'FIXED' | 'PERCENTAGE' | 'TIERED';
    fixed_amount: string | null;
    rate: string | null;
    min_fee: string | null;
    tier_threshold: string | null;
    low_fee: string | null;
    high_fee: string | null;
};

export interface FeeStrategy {
    calculate(amountCents: bigint): bigint;
}

export class FixedFee implements FeeStrategy {
    constructor(private readonly feeCents: bigint) { }

    calculate(): bigint {
        return this.feeCents;
    }
}

export class PercentageFee implements FeeStrategy {
    // rateUnits has four decimal places: 15000 means 1.5%.
    constructor(
        private readonly rateUnits: bigint,
        private readonly minimumCents: bigint,
    ) { }

    calculate(amountCents: bigint): bigint {
        const fee = (amountCents * this.rateUnits + 500000n) / 1000000n;
        return fee < this.minimumCents ? this.minimumCents : fee;
    }
}

export class TieredFee implements FeeStrategy {
    constructor(
        private readonly thresholdCents: bigint,
        private readonly lowCents: bigint,
        private readonly highCents: bigint,
    ) { }

    calculate(amountCents: bigint): bigint {
        return amountCents <= this.thresholdCents ? this.lowCents : this.highCents;
    }
}

function percentageToUnits(rate: string): bigint {
    const [whole, fraction = ''] = rate.split('.');
    return BigInt(whole) * 10000n + BigInt(fraction.padEnd(4, '0'));
}

const factories: Record<FeeRuleRow['strategy'], (rule: FeeRuleRow) => FeeStrategy> = {
    FIXED: (rule) => {
        if (rule.fixed_amount === null) {
            throw new ConflictException('Invalid fixed fee configuration');
        }
        return new FixedFee(moneyToCents(rule.fixed_amount));
    },
    PERCENTAGE: (rule) => {
        if (rule.rate === null || rule.min_fee === null) {
            throw new ConflictException('Invalid percentage fee configuration');
        }
        return new PercentageFee(percentageToUnits(rule.rate), moneyToCents(rule.min_fee));
    },
    TIERED: (rule) => {
        if (rule.tier_threshold === null || rule.low_fee === null || rule.high_fee === null) {
            throw new ConflictException('Invalid tiered fee configuration');
        }
        return new TieredFee(
            moneyToCents(rule.tier_threshold),
            moneyToCents(rule.low_fee),
            moneyToCents(rule.high_fee),
        );
    },
};

export function createFeeStrategy(rule: FeeRuleRow): FeeStrategy {
    const factory = factories[rule.strategy];
    if (!factory) {
        throw new ConflictException('Unsupported fee strategy');
    }
    return factory(rule);
}