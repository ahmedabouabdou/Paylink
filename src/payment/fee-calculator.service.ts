import { createFeeStrategy, FeeRuleRow } from './fees/fee-strategy';
import { centsToMoney, moneyToCents } from './fees/money';
import { ConflictException, Injectable } from '@nestjs/common';
import { EntityManager } from 'typeorm';



type PromotionRow = {
  active_promotion: boolean;
};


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

    const strategy = createFeeStrategy(rules[0]);
    return centsToMoney(strategy.calculate(moneyToCents(billAmount)));
  }
}
