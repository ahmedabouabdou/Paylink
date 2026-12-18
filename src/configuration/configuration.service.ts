
import {
  Injectable,
  BadRequestException,
  NotFoundException,
  ConflictException,
} from '@nestjs/common';

import { DataSource, EntityManager } from 'typeorm';
import { UpdatePaymentSettingsDto } from './dto/update-payment-settings.dto';
import { returningRows } from '../database/returning-rows';
import { CreatePromotionDto } from './dto/create-promotion.dto';
import { UpdateFeeRuleDto } from './dto/update-fee-rule.dto';

const SETTING_KEYS = {
  minPaymentAmount: 'payment.min_amount',
  maxPaymentAmount: 'payment.max_amount',
  basicDailyLimit: 'daily_limit.basic',
  verifiedDailyLimit: 'daily_limit.verified',
  maxPaymentsPerWindow: 'velocity.max_payments',
  velocityWindowSeconds: 'velocity.window_seconds',
  velocityBlockMinutes: 'velocity.block_minutes',
  commissionRatePercent: 'commission.rate_percent',
} as const;

type SettingRow = {
  setting_key: string;
  setting_value: string;
};

function toCents(value: string): bigint {
  if (!/^\d{1,10}(\.\d{1,2})?$/.test(value)) {
    throw new BadRequestException('Invalid monetary value');
  }

  const [whole, fraction = ''] = value.split('.');

  return BigInt(whole) * 100n +
    BigInt(fraction.padEnd(2, '0'));
}

function validateReason(reason: string): string {
  const normalized = reason?.trim();

  if (!normalized || normalized.length < 5 || normalized.length > 255) {
    throw new BadRequestException(
      'Reason must contain between 5 and 255 characters',
    );
  }

  return normalized;
}

@Injectable()
export class ConfigurationService {
  constructor(private readonly dataSource: DataSource) {}

  async updatePaymentSettings(
    dto: UpdatePaymentSettingsDto,
    actorId: string,
  ): Promise<{
    message: string;
    settings: Record<string, string>;
  }> {
    const reason = validateReason(dto.reason);

    const updates = Object.entries(SETTING_KEYS)
      .filter(([property]) => dto[property as keyof UpdatePaymentSettingsDto] !== undefined)
      .map(([property, key]) => ({
        key,
        value: dto[property as keyof UpdatePaymentSettingsDto] as string,
      }));

    if (updates.length === 0) {
      throw new BadRequestException(
        'At least one payment setting must be provided',
      );
    }

    return this.dataSource.transaction(async (manager: EntityManager) => {
      const keys = Object.values(SETTING_KEYS);

      const rows: SettingRow[] = await manager.query(
        `
        SELECT setting_key, setting_value
        FROM config_settings
        WHERE setting_key = ANY($1::text[])
        FOR UPDATE
        `,
        [keys],
      );

      if (rows.length !== keys.length) {
        throw new ConflictException(
          'Some required configuration settings are missing',
        );
      }

      const current = new Map(
        rows.map((row) => [row.setting_key, row.setting_value]),
      );

      const next = new Map(current);

      for (const update of updates) {
        next.set(update.key, update.value);
      }

      const minAmount = next.get('payment.min_amount')!;
      const maxAmount = next.get('payment.max_amount')!;
      const basicLimit = next.get('daily_limit.basic')!;
      const verifiedLimit = next.get('daily_limit.verified')!;

      if (toCents(minAmount) <= 0n) {
        throw new BadRequestException(
          'Minimum payment amount must be greater than zero',
        );
      }

      if (toCents(maxAmount) < toCents(minAmount)) {
        throw new BadRequestException(
          'Maximum payment amount cannot be below minimum payment amount',
        );
      }

      if (
        toCents(basicLimit) <= 0n ||
        toCents(verifiedLimit) < toCents(basicLimit)
      ) {
        throw new BadRequestException(
          'Verified daily limit must be greater than or equal to the positive basic daily limit',
        );
      }

      for (const key of [
        'velocity.max_payments',
        'velocity.window_seconds',
        'velocity.block_minutes',
      ]) {
        const value = Number(next.get(key));

        if (!Number.isSafeInteger(value) || value < 1) {
          throw new BadRequestException(
            `Invalid configuration value for ${key}`,
          );
        }
      }

      const changedSettings: Record<string, {
        oldValue: string;
        newValue: string;
      }> = {};

      for (const update of updates) {
        const oldValue = current.get(update.key)!;

        await manager.query(
          `
          UPDATE config_settings
          SET setting_value = $2,
              updated_at = NOW()
          WHERE setting_key = $1
          `,
          [update.key, update.value],
        );

        changedSettings[update.key] = {
          oldValue,
          newValue: update.value,
        };
      }

      await manager.query(
        `
        INSERT INTO audit_log (
          actor_account_id,
          action,
          entity_type,
          entity_id,
          reason,
          metadata
        )
        VALUES (
          $1,
          'CONFIG_SETTINGS_UPDATED',
          'CONFIG_SETTING',
          NULL,
          $2,
          $3::jsonb
        )
        `,
        [
          actorId,
          reason,
          JSON.stringify(changedSettings),
        ],
      );

      return {
        message: 'Payment settings updated successfully',
        settings: Object.fromEntries(next),
      };
    });
  }

  async getPaymentSettings(): Promise<Record<string, string>> {
    const rows: SettingRow[] = await this.dataSource.query(
      `
      SELECT setting_key, setting_value FROM config_settings
      WHERE setting_key = ANY($1::text[])
      ORDER BY setting_key
      `,
      [Object.values(SETTING_KEYS)],
    );

    return Object.fromEntries(
      rows.map((row) => [row.setting_key, row.setting_value]),
    );
  }

  async listPromotions() {
    return this.dataSource.query(`
      SELECT
        p.id, p.biller_id AS "billerId", b.name AS biller,
        p.start_date AS "startDate", p.end_date AS "endDate", p.active
      FROM promotions p
      INNER JOIN billers b ON b.id = p.biller_id
      ORDER BY p.start_date DESC
    `);
  }

  /** The fee is zero for one chosen biller at a time (brief, section 2.6). */
  async createPromotion(dto: CreatePromotionDto, actorId: string) {
    const reason = validateReason(dto.reason);

    if (new Date(dto.endDate) <= new Date(dto.startDate)) {
      throw new BadRequestException('The end date must be after the start date');
    }

    return this.dataSource.transaction(async (manager: EntityManager) => {
      // Serializes promotion changes, so that two cannot overlap.
      await manager.query(`LOCK TABLE promotions IN SHARE ROW EXCLUSIVE MODE`);

      const billers = await manager.query(
        `SELECT id FROM billers WHERE id = $1`,
        [dto.billerId],
      );

      if (billers.length === 0) {
        throw new NotFoundException('Biller not found');
      }

      const overlapping = await manager.query(
        `
        SELECT id FROM promotions
        WHERE active = TRUE AND start_date < $2 AND end_date > $1
        `,
        [dto.startDate, dto.endDate],
      );

      if (overlapping.length > 0) {
        throw new ConflictException(
          'Another promotion is active in this period',
        );
      }

      const promotions = await manager.query(
        `
        INSERT INTO promotions (biller_id, start_date, end_date)
        VALUES ($1, $2, $3)
        RETURNING
          id, biller_id AS "billerId",
          start_date AS "startDate", end_date AS "endDate", active
        `,
        [dto.billerId, dto.startDate, dto.endDate],
      );

      await this.auditPromotion(
        manager,
        actorId,
        'PROMOTION_CREATED',
        promotions[0].id,
        reason,
      );

      return promotions[0];
    });
  }

  async endPromotion(id: string, actorId: string, reason: string) {
    return this.dataSource.transaction(async (manager: EntityManager) => {
      const rows = returningRows<{ id: string; active: boolean }>(
        await manager.query(
          `
          UPDATE promotions SET active = FALSE
          WHERE id = $1 AND active = TRUE
          RETURNING id, active
          `,
          [id],
        ),
      );

      if (rows.length === 0) {
        throw new NotFoundException('Active promotion not found');
      }

      await this.auditPromotion(
        manager,
        actorId,
        'PROMOTION_ENDED',
        id,
        validateReason(reason),
      );

      return rows[0];
    });
  }

  private async auditPromotion(
    manager: EntityManager,
    actorId: string,
    action: string,
    promotionId: string,
    reason: string,
  ): Promise<void> {
    await manager.query(
      `
      INSERT INTO audit_log (
        actor_account_id, action, entity_type, entity_id, reason
      )
      VALUES ($1, $2, 'PROMOTION', $3, $4)
      `,
      [actorId, action, promotionId, reason],
    );
  }

  async updateFeeRule(
    serviceId: string,
    actorId: string,
    dto: UpdateFeeRuleDto,
  ): Promise<{
    message: string;
    feeRule: Record<string, unknown>;
  }> {
    const reason = validateReason(dto.reason);

    let fixedAmount: string | null = null;
    let rate: string | null = null;
    let minFee: string | null = null;
    let tierThreshold: string | null = null;
    let lowFee: string | null = null;
    let highFee: string | null = null;

    if (dto.strategy === 'FIXED') {
      if (dto.fixedAmount === undefined) {
        throw new BadRequestException(
          'fixedAmount is required for FIXED strategy',
        );
      }

      if (
        dto.rate !== undefined ||
        dto.minFee !== undefined ||
        dto.tierThreshold !== undefined ||
        dto.lowFee !== undefined ||
        dto.highFee !== undefined
      ) {
        throw new BadRequestException(
          'FIXED strategy accepts only fixedAmount',
        );
      }

      toCents(dto.fixedAmount);
      fixedAmount = dto.fixedAmount;
    }

    if (dto.strategy === 'PERCENTAGE') {
      if (dto.rate === undefined || dto.minFee === undefined) {
        throw new BadRequestException(
          'rate and minFee are required for PERCENTAGE strategy',
        );
      }

      if (
        dto.fixedAmount !== undefined ||
        dto.tierThreshold !== undefined ||
        dto.lowFee !== undefined ||
        dto.highFee !== undefined
      ) {
        throw new BadRequestException(
          'PERCENTAGE strategy accepts only rate and minFee',
        );
      }

      if (!/^(?:\d{1,2})(?:\.\d{1,4})?$/.test(dto.rate)) {
        throw new BadRequestException('Invalid percentage rate');
      }

      toCents(dto.minFee);
      rate = dto.rate;
      minFee = dto.minFee;
    }

    if (dto.strategy === 'TIERED') {
      if (
        dto.tierThreshold === undefined ||
        dto.lowFee === undefined ||
        dto.highFee === undefined
      ) {
        throw new BadRequestException(
          'tierThreshold, lowFee and highFee are required for TIERED strategy',
        );
      }

      if (
        dto.fixedAmount !== undefined ||
        dto.rate !== undefined ||
        dto.minFee !== undefined
      ) {
        throw new BadRequestException(
          'TIERED strategy accepts only tierThreshold, lowFee and highFee',
        );
      }

      if (toCents(dto.tierThreshold) <= 0n) {
        throw new BadRequestException(
          'Tier threshold must be greater than zero',
        );
      }

      if (toCents(dto.highFee) < toCents(dto.lowFee)) {
        throw new BadRequestException(
          'High fee cannot be lower than low fee',
        );
      }

      toCents(dto.lowFee);
      toCents(dto.highFee);

      tierThreshold = dto.tierThreshold;
      lowFee = dto.lowFee;
      highFee = dto.highFee;
    }

    return this.dataSource.transaction(async (manager: EntityManager) => {
      const services = await manager.query(
        `
        SELECT id
        FROM biller_services
        WHERE id = $1
        FOR UPDATE
        `,
        [serviceId],
      );

      if (services.length === 0) {
        throw new NotFoundException('Service not found');
      }

      const rows = await manager.query(
        `
        INSERT INTO fee_rules (
          service_id,
          strategy,
          fixed_amount,
          rate,
          min_fee,
          tier_threshold,
          low_fee,
          high_fee
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
        ON CONFLICT (service_id)
        DO UPDATE SET
          strategy = EXCLUDED.strategy,
          fixed_amount = EXCLUDED.fixed_amount,
          rate = EXCLUDED.rate,
          min_fee = EXCLUDED.min_fee,
          tier_threshold = EXCLUDED.tier_threshold,
          low_fee = EXCLUDED.low_fee,
          high_fee = EXCLUDED.high_fee
        RETURNING
          service_id,
          strategy,
          fixed_amount::text,
          rate::text,
          min_fee::text,
          tier_threshold::text,
          low_fee::text,
          high_fee::text
        `,
        [
          serviceId,
          dto.strategy,
          fixedAmount,
          rate,
          minFee,
          tierThreshold,
          lowFee,
          highFee,
        ],
      );

      const feeRule = rows[0] as Record<string, unknown>;

      await manager.query(
        `
        INSERT INTO audit_log (
          actor_account_id,
          action,
          entity_type,
          entity_id,
          reason,
          metadata
        )
        VALUES (
          $1,
          'FEE_RULE_UPDATED',
          'FEE_RULE',
          $2,
          $3,
          $4::jsonb
        )
        `,
        [
          actorId,
          serviceId,
          reason,
          JSON.stringify(feeRule),
        ],
      );

      return {
        message: 'Fee rule updated successfully',
        feeRule,
      };
    });
  }
}
