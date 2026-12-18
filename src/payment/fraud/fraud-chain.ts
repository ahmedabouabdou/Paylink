import { ConflictException } from '@nestjs/common';
import { EntityManager } from 'typeorm';

import { centsToMoney, moneyToCents } from '../fees/money';

export type FraudContext = {
    manager: EntityManager;
    customerAccountId: string;
    verificationLevel: 'BASIC' | 'VERIFIED';
    billAmount: string;
    totalAmount: string;
    serviceMin: string;
    accountBlocked: boolean;
    serviceMax: string;
};

export class BlockedAccountRule implements FraudRule {
    async evaluate({ accountBlocked }: FraudContext) {
        return accountBlocked
            ? { reason: 'An account involved in this payment is temporarily blocked' }
            : null;
    }
}
export type FraudResult = {
    reason: string;
    details?: Record<string, unknown>;
};

export interface FraudRule {
    evaluate(context: FraudContext): Promise<FraudResult | null>;
}

async function setting(manager: EntityManager, key: string): Promise<string> {
    const rows: { setting_value: string }[] = await manager.query(
        `SELECT setting_value FROM config_settings WHERE setting_key = $1`,
        [key],
    );
    if (rows.length === 0) {
        throw new ConflictException(`Missing configuration: ${key}`);
    }
    return rows[0].setting_value;
}

export class VelocityRule implements FraudRule {
    async evaluate({ manager, customerAccountId }: FraudContext) {
        const max = Number(await setting(manager, 'velocity.max_payments'));
        const window = Number(await setting(manager, 'velocity.window_seconds'));
        const minutes = Number(await setting(manager, 'velocity.block_minutes'));

        const rows = await manager.query(
            `SELECT COUNT(*)::text AS attempt_count FROM payments
       WHERE customer_account_id = $1
         AND created_at >= NOW() - make_interval(secs => $2)`,
            [customerAccountId, window],
        );
        if (Number(rows[0].attempt_count) < max) {
            return null;
        }


        const until = new Date(Date.now() + minutes * 60_000);
        await manager.query(
            `UPDATE accounts SET status = 'BLOCKED', blocked_until = $2 WHERE id = $1`,
            [customerAccountId, until],
        );
        await manager.query(
            `INSERT INTO audit_log (action, entity_type, entity_id, reason, metadata)
       VALUES ('ACCOUNT_AUTO_BLOCKED', 'ACCOUNT', $1, 'Velocity rule exceeded', $2::jsonb)`,
            [customerAccountId, JSON.stringify({ blockedUntil: until, actorType: 'SYSTEM' })],
        );
        return {
            reason: `Too many payment attempts. Account temporarily blocked for ${minutes} minutes.`,
            details: { blockedUntil: until },
        };
    }
}

export class SingleLimitRule implements FraudRule {
    async evaluate({ manager, billAmount, serviceMin, serviceMax }: FraudContext) {
        const amount = moneyToCents(billAmount);
        const min = moneyToCents(await setting(manager, 'payment.min_amount'));
        const max = moneyToCents(await setting(manager, 'payment.max_amount'));

        if (
            amount < min ||
            amount > max ||
            amount < moneyToCents(serviceMin) ||
            amount > moneyToCents(serviceMax)
        ) {
            return { reason: 'Payment amount is outside the permitted limits' };
        }
        return null;
    }
}

export class DailyLimitRule implements FraudRule {
    async evaluate(context: FraudContext) {
        const { manager, customerAccountId, verificationLevel, totalAmount } = context;
        const limit = moneyToCents(
            await setting(manager, `daily_limit.${verificationLevel.toLowerCase()}`),
        );

        const rows = await manager.query(
            `SELECT COALESCE(SUM(total_amount), 0)::text AS daily_total FROM payments
       WHERE customer_account_id = $1
         AND created_at >= (date_trunc('day', NOW() AT TIME ZONE 'Africa/Cairo')
             AT TIME ZONE 'Africa/Cairo')
         AND status IN ('FundsHeld', 'SentToBiller', 'Completed', 'Unknown')`,
            [customerAccountId],
        );

        if (moneyToCents(rows[0].daily_total) + moneyToCents(totalAmount) > limit) {
            return {
                reason: 'Daily payment limit exceeded',
                details: { dailyLimit: centsToMoney(limit) },
            };
        }
        return null;
    }
}

export class FraudChain {
    constructor(
        private readonly rules: FraudRule[] = [
            new BlockedAccountRule(),
            new SingleLimitRule(),
            new DailyLimitRule(),
            new VelocityRule(),
        ],
    ) {}

    async run(context: FraudContext): Promise<FraudResult | null> {
        for (const rule of this.rules) {
            const result = await rule.evaluate(context);

            if (result) {
                return result;
            }
        }

        return null;
    }
}