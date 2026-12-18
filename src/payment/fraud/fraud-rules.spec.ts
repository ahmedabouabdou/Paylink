import { ConflictException } from '@nestjs/common';
import { EntityManager } from 'typeorm';

import {
    BlockedAccountRule,
    DailyLimitRule,
    FraudChain,
    FraudContext,
    SingleLimitRule,
    VelocityRule,
} from './fraud-chain';

const SETTINGS: Record<string, string> = {
    'payment.min_amount': '5.00',
    'payment.max_amount': '10000.00',
    'daily_limit.basic': '5000.00',
    'daily_limit.verified': '30000.00',
    'velocity.max_payments': '5',
    'velocity.window_seconds': '60',
    'velocity.block_minutes': '10',
};

// Answers by SQL text, so the tests do not depend on the order of queries.
const fakeManager = (
    options: {
        settings?: Record<string, string>;
        attempts?: string;
        dailyTotal?: string;
    } = {},
) => {
    const settings = options.settings ?? SETTINGS;
    const query = jest.fn(async (sql: string, params?: unknown[]) => {
        if (sql.includes('config_settings')) {
            const key = params?.[0] as string;
            return key in settings ? [{ setting_value: settings[key] }] : [];
        }
        if (sql.includes('COUNT(*)')) {
            return [{ attempt_count: options.attempts ?? '0' }];
        }
        if (sql.includes('daily_total')) {
            return [{ daily_total: options.dailyTotal ?? '0' }];
        }
        return [];
    });
    return { query, manager: { query } as unknown as EntityManager };
};

const context = (
    manager: EntityManager,
    overrides: Partial<FraudContext> = {},
): FraudContext => ({
    manager,
    customerAccountId: 'acc-1',
    verificationLevel: 'BASIC',
    billAmount: '100.00',
    totalAmount: '102.50',
    serviceMin: '1.00',
    serviceMax: '10000.00',
    accountBlocked: false,
    ...overrides,
});

const ranSql = (query: jest.Mock, text: string) =>
    query.mock.calls.some((call) => (call[0] as string).includes(text));

describe('BlockedAccountRule', () => {
    it('rejects a blocked account', async () => {
        const { manager } = fakeManager();
        const result = await new BlockedAccountRule().evaluate(
            context(manager, { accountBlocked: true }),
        );
        expect(result?.reason).toContain('blocked');
    });

    it('passes an active account', async () => {
        const { manager } = fakeManager();
        expect(await new BlockedAccountRule().evaluate(context(manager))).toBeNull();
    });
});

describe('SingleLimitRule', () => {
    const rule = new SingleLimitRule();

    it('passes an amount inside every limit', async () => {
        const { manager } = fakeManager();
        expect(await rule.evaluate(context(manager))).toBeNull();
    });

    it.each([
        ['below the global minimum', { billAmount: '4.99' }],
        ['above the global maximum', { billAmount: '10000.01' }],
        ['below the service minimum', { billAmount: '10.00', serviceMin: '20.00' }],
        ['above the service maximum', { billAmount: '100.00', serviceMax: '50.00' }],
    ])('rejects an amount %s', async (_label, overrides) => {
        const { manager } = fakeManager();
        const result = await rule.evaluate(context(manager, overrides));
        expect(result?.reason).toBe('Payment amount is outside the permitted limits');
    });

    it('accepts the exact limit values', async () => {
        const { manager } = fakeManager();
        expect(await rule.evaluate(context(manager, { billAmount: '5.00' }))).toBeNull();
        expect(await rule.evaluate(context(manager, { billAmount: '10000.00' }))).toBeNull();
    });

    it('fails clearly when a setting is missing', async () => {
        const { manager } = fakeManager({ settings: {} });
        await expect(rule.evaluate(context(manager))).rejects.toThrow(
            'Missing configuration: payment.min_amount',
        );
    });
});

describe('DailyLimitRule', () => {
    const rule = new DailyLimitRule();

    it('rejects when today plus this payment exceeds the basic limit', async () => {
        const { manager } = fakeManager({ dailyTotal: '4900.00' });
        const result = await rule.evaluate(context(manager));
        expect(result?.reason).toBe('Daily payment limit exceeded');
        expect(result?.details).toEqual({ dailyLimit: '5000.00' });
    });

    it('allows a payment that reaches the limit exactly', async () => {
        const { manager } = fakeManager({ dailyTotal: '4897.50' });
        expect(await rule.evaluate(context(manager))).toBeNull();
    });

    it('uses the higher limit for verified customers', async () => {
        const { query, manager } = fakeManager({ dailyTotal: '4900.00' });
        const result = await rule.evaluate(
            context(manager, { verificationLevel: 'VERIFIED' }),
        );
        expect(result).toBeNull();
        expect(query).toHaveBeenCalledWith(
            expect.stringContaining('config_settings'),
            ['daily_limit.verified'],
        );
    });
});

describe('VelocityRule', () => {
    const rule = new VelocityRule();

    it('passes below the limit without blocking anyone', async () => {
        const { query, manager } = fakeManager({ attempts: '4' });
        expect(await rule.evaluate(context(manager))).toBeNull();
        expect(ranSql(query, 'UPDATE accounts')).toBe(false);
    });

    it('blocks the account for the configured minutes at the limit', async () => {
        const { query, manager } = fakeManager({ attempts: '5' });
        const before = Date.now();

        const result = await rule.evaluate(context(manager));

        expect(result?.reason).toContain('blocked for 10 minutes');
        const until = result?.details?.blockedUntil as Date;
        expect(until.getTime()).toBeGreaterThanOrEqual(before + 10 * 60_000);
        expect(query).toHaveBeenCalledWith(
            expect.stringContaining("status = 'BLOCKED'"),
            ['acc-1', until],
        );
    });

    it('uses the configured limit, not a fixed number', async () => {
        const { manager } = fakeManager({
            settings: { ...SETTINGS, 'velocity.max_payments': '2' },
            attempts: '2',
        });
        const result = await rule.evaluate(context(manager));
        expect(result?.reason).toContain('Too many payment attempts');
    });
});

describe('default FraudChain', () => {
    it('stops at a blocked account before touching the database', async () => {
        const { query, manager } = fakeManager();
        const result = await new FraudChain().run(
            context(manager, { accountBlocked: true }),
        );
        expect(result?.reason).toContain('blocked');
        expect(query).not.toHaveBeenCalled();
    });

    it('rejects a limit breach without running the velocity check', async () => {
        const { query, manager } = fakeManager();
        const result = await new FraudChain().run(
            context(manager, { billAmount: '4.00' }),
        );
        expect(result?.reason).toContain('permitted limits');
        expect(ranSql(query, 'COUNT(*)')).toBe(false);
    });

    it('passes a normal payment through every rule', async () => {
        const { manager } = fakeManager({ attempts: '1', dailyTotal: '10.00' });
        expect(await new FraudChain().run(context(manager))).toBeNull();
    });

    it('blocks a fast sender whose payment is otherwise valid', async () => {
        const { manager } = fakeManager({ attempts: '5' });
        const result = await new FraudChain().run(context(manager));
        expect(result?.reason).toContain('Too many payment attempts');
    });

    it('propagates a configuration error instead of approving', async () => {
        const { manager } = fakeManager({ settings: {} });
        await expect(new FraudChain().run(context(manager))).rejects.toThrow(
            ConflictException,
        );
    });
});