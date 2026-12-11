
import { ConflictException, Injectable } from '@nestjs/common';
import { EntityManager } from 'typeorm';

type FeeRuleRow = {
  strategy: 'FIXED' | 'PERCENTAGE' | 'TIERED';
  fixed_amount: string | null;
  rate: string | null;
  min_fee: string | null;
  tier_threshold: string | null;
  low_fee: string | null;
  high_fee: string | null;
};

type PromotionRow = {
  active_promotion: boolean;
};

function moneyToCents(amount: string): bigint {
  const [whole, fraction = ''] = amount.split('.');
  return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'));
}

function centsToMoney(cents: bigint): string {
  const whole = cents / 100n;
  const fraction = (cents % 100n).toString().padStart(2, '0');

  return `${whole}.${fraction}`;
}

// Database percentage values use four decimal places.
// Example: 1.5000 represents 1.5%.
function percentageToUnits(rate: string): bigint {
  const [whole, fraction = ''] = rate.split('.');

  return (
    BigInt(whole) * 10000n +
    BigInt(fraction.padEnd(4, '0'))
  );
}

@Injectable()
export class FeeCalculatorService {
  async calculateFee(
    manager: EntityManager,
    serviceId: string,
    billerId: string,
    billAmount: string,
  ): Promise<string> {
    // Check for an active promotion for this biller.
    const promotions: PromotionRow[] = await manager.query(
      `
      SELECT EXISTS (
        SELECT 1
        FROM promotions
        WHERE biller_id = $1
          AND active = TRUE
          AND start_date <= NOW()
          AND end_date > NOW()
      ) AS active_promotion
      `,
      [billerId],
    );

    if (promotions[0]?.active_promotion === true) {
      return '0.00';
    }

    // Find the fee rule configured for this service.
    const rules: FeeRuleRow[] = await manager.query(
      `
      SELECT
        strategy,
        fixed_amount::text,
        rate::text,
        min_fee::text,
        tier_threshold::text,
        low_fee::text,
        high_fee::text
      FROM fee_rules
      WHERE service_id = $1
      FOR SHARE
      `,
      [serviceId],
    );

    if (rules.length === 0) {
      throw new ConflictException(
        'A fee rule has not been configured for this service',
      );
    }

    if (rules.length > 1) {
      throw new ConflictException(
        'Multiple fee rules exist for this service. Manual configuration review is required.',
      );
    }

    const rule = rules[0];
    const amountCents = moneyToCents(billAmount);

    let feeCents: bigint;

    switch (rule.strategy) {
      case 'FIXED': {
        if (rule.fixed_amount === null) {
          throw new ConflictException(
            'Invalid fixed fee configuration',
          );
        }

        feeCents = moneyToCents(rule.fixed_amount);
        break;
      }

      case 'PERCENTAGE': {
        if (rule.rate === null || rule.min_fee === null) {
          throw new ConflictException(
            'Invalid percentage fee configuration',
          );
        }

        const rateUnits = percentageToUnits(rule.rate);

        feeCents =
          (amountCents * rateUnits + 500000n) / 1000000n;

        const minimumFeeCents = moneyToCents(rule.min_fee);

        if (feeCents < minimumFeeCents) {
          feeCents = minimumFeeCents;
        }

        break;
      }

      case 'TIERED': {
        if (
          rule.tier_threshold === null ||
          rule.low_fee === null ||
          rule.high_fee === null
        ) {
          throw new ConflictException(
            'Invalid tiered fee configuration',
          );
        }

        const thresholdCents = moneyToCents(
          rule.tier_threshold,
        );

        feeCents =
          amountCents <= thresholdCents
            ? moneyToCents(rule.low_fee)
            : moneyToCents(rule.high_fee);

        break;
      }

      default: {
        throw new ConflictException(
          'Unsupported fee strategy',
        );
      }
    }

    if (feeCents < 0n) {
      throw new ConflictException(
        'Calculated fee cannot be negative',
      );
    }

    return centsToMoney(feeCents);
  }
}
