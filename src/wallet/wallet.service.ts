
import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';

import { DataSource, EntityManager } from 'typeorm';
import { createHash } from 'crypto';

type BalanceRow = {
  currency: string;
  available_balance: string;
  held_balance: string;
};

type WalletRow = {
  id: string;
  currency: string;
};

type HeldBalanceRow = {
  held_balance: string;
};

type ExistingTopUpRow = {
  request_hash: string;
  response_body: Record<string, unknown> | null;
};

function moneyToCents(amount: string): bigint {
  if (!/^-?\d+(\.\d{1,2})?$/.test(amount)) {
    throw new BadRequestException('Invalid money amount');
  }

  const negative = amount.startsWith('-');
  const normalized = negative ? amount.slice(1) : amount;
  const [whole, fraction = ''] = normalized.split('.');

  const cents =
    BigInt(whole) * 100n +
    BigInt(fraction.padEnd(2, '0'));

  return negative ? -cents : cents;
}

function centsToMoney(cents: bigint): string {
  const negative = cents < 0n;
  const absolute = negative ? -cents : cents;

  const whole = absolute / 100n;
  const fraction = (absolute % 100n)
    .toString()
    .padStart(2, '0');

  return `${negative ? '-' : ''}${whole}.${fraction}`;
}

@Injectable()
export class WalletService {
  constructor(
    private readonly dataSource: DataSource,
  ) {}

  // Return available and held balances from one database snapshot.
  async getBalance(accountId: string) {
    const rows: BalanceRow[] = await this.dataSource.query(
      `
      SELECT
        w.currency,
        COALESCE(
          SUM(le.amount) FILTER (
            WHERE le.bucket = 'AVAILABLE'
          ),
          0
        )::text AS available_balance,
        COALESCE(
          SUM(le.amount) FILTER (
            WHERE le.bucket = 'HELD'
          ),
          0
        )::text AS held_balance
      FROM wallets w
      LEFT JOIN ledger_entries le ON le.wallet_id = w.id
      WHERE w.account_id = $1
      GROUP BY w.id, w.currency
      `,
      [accountId],
    );

    if (rows.length === 0) {
      throw new NotFoundException('Wallet not found');
    }

    const wallet = rows[0];

    return {
      currency: wallet.currency,
      availableBalance: centsToMoney(
        moneyToCents(wallet.available_balance),
      ),
      heldBalance: centsToMoney(
        moneyToCents(wallet.held_balance),
      ),
    };
  }

  // Simulated top-up. A real payment provider is not connected yet.
  async topUp(
    accountId: string,
    amount: string,
    idempotencyKey: string,
  ) {
    if (!/^\d+(\.\d{1,2})?$/.test(amount)) {
      throw new BadRequestException('Invalid amount format');
    }

    if (
      !idempotencyKey?.trim() ||
      idempotencyKey.trim().length > 150
    ) {
      throw new BadRequestException(
        'A valid idempotency key is required',
      );
    }

    const amountCents = moneyToCents(amount);

    if (amountCents < 500n || amountCents > 1000000n) {
      throw new BadRequestException(
        'Top-up amount must be between 5 and 10000 EGP',
      );
    }

    const normalizedAmount = centsToMoney(amountCents);
    const normalizedKey = idempotencyKey.trim();

    const requestHash = createHash('sha256')
      .update(`WALLET_TOPUP:${normalizedAmount}`)
      .digest('hex');

    try {
      return await this.dataSource.transaction(async (manager) => {
        // Verify the account is still permitted to use the wallet.
        const accounts = await manager.query(
          `
          SELECT id, role, status
          FROM accounts
          WHERE id = $1
          FOR SHARE
          `,
          [accountId],
        );

        if (accounts.length === 0) {
          throw new NotFoundException('Account not found');
        }

        if (!['CUSTOMER', 'AGENT'].includes(accounts[0].role)) {
          throw new ForbiddenException(
            'This account cannot use wallet top-ups',
          );
        }

        if (accounts[0].status !== 'ACTIVE') {
          throw new ForbiddenException(
            'Blocked accounts cannot top up their wallets',
          );
        }

        // Reserve the idempotency key.
        await manager.query(
          `
          INSERT INTO idempotency_records (
            account_id,
            idempotency_key,
            request_hash
          )
          VALUES ($1, $2, $3)
          `,
          [accountId, normalizedKey, requestHash],
        );

        // Serialize wallet balance changes.
        const wallets: WalletRow[] = await manager.query(
          `
          SELECT id, currency
          FROM wallets
          WHERE account_id = $1
          FOR UPDATE
          `,
          [accountId],
        );

        if (wallets.length === 0) {
          throw new NotFoundException('Wallet not found');
        }

        const wallet = wallets[0];

        await manager.query(
          `
          INSERT INTO ledger_entries (
            wallet_id,
            entry_type,
            bucket,
            amount,
            reason
          )
          VALUES (
            $1,
            'TOPUP',
            'AVAILABLE',
            $2,
            $3
          )
          `,
          [
            wallet.id,
            normalizedAmount,
            'Development simulated wallet top-up',
          ],
        );

        const balanceRows = await manager.query(
          `
          SELECT COALESCE(SUM(amount), 0)::text AS balance
          FROM ledger_entries
          WHERE wallet_id = $1
            AND bucket = 'AVAILABLE'
          `,
          [wallet.id],
        );

        const response = {
          message: 'Simulated wallet top-up completed',
          walletId: wallet.id,
          currency: wallet.currency,
          amount: normalizedAmount,
          availableBalance: centsToMoney(
            moneyToCents(balanceRows[0].balance),
          ),
        };

        await manager.query(
          `
          UPDATE idempotency_records
          SET response_body = $1
          WHERE account_id = $2
            AND idempotency_key = $3
          `,
          [
            JSON.stringify(response),
            accountId,
            normalizedKey,
          ],
        );

        return response;
      });
    } catch (error: unknown) {
      const dbError = error as { code?: string };

      if (dbError.code === '23505') {
        const existing: ExistingTopUpRow[] =
          await this.dataSource.query(
            `
            SELECT request_hash, response_body
            FROM idempotency_records
            WHERE account_id = $1
              AND idempotency_key = $2
            `,
            [accountId, normalizedKey],
          );

        if (existing.length === 0) {
          throw error;
        }

        if (existing[0].request_hash !== requestHash) {
          throw new ConflictException(
            'This request key was already used with a different amount',
          );
        }

        if (!existing[0].response_body) {
          throw new ConflictException(
            'This top-up request is still being processed',
          );
        }

        return existing[0].response_body;
      }

      throw error;
    }
  }

  // Move money from AVAILABLE to HELD for a payment.
  async holdFunds(
    manager: EntityManager,
    walletId: string,
    paymentId: string,
    amount: string,
  ): Promise<boolean> {
    const wallets: WalletRow[] = await manager.query(
      `
      SELECT id, currency
      FROM wallets
      WHERE id = $1
      FOR UPDATE
      `,
      [walletId],
    );

    if (wallets.length === 0) {
      throw new NotFoundException('Wallet not found');
    }

    const amountCents = moneyToCents(amount);

    if (amountCents <= 0n) {
      throw new BadRequestException(
        'Hold amount must be greater than zero',
      );
    }

    // Do not allow the same payment to create another hold.
    const existingHolds = await manager.query(
      `
      SELECT EXISTS (
        SELECT 1
        FROM ledger_entries
        WHERE wallet_id = $1
          AND payment_id = $2
          AND entry_type = 'HOLD'
      ) AS hold_exists
      `,
      [walletId, paymentId],
    );

    if (existingHolds[0].hold_exists) {
      throw new ConflictException(
        'Funds have already been held for this payment',
      );
    }

    const balances = await manager.query(
      `
      SELECT COALESCE(SUM(amount), 0)::text AS balance
      FROM ledger_entries
      WHERE wallet_id = $1
        AND bucket = 'AVAILABLE'
      `,
      [walletId],
    );

    const availableCents = moneyToCents(
      balances[0].balance,
    );

    if (availableCents < amountCents) {
      return false;
    }

    const normalizedAmount = centsToMoney(amountCents);

    await manager.query(
      `
      INSERT INTO ledger_entries (
        wallet_id,
        payment_id,
        entry_type,
        bucket,
        amount,
        reason
      )
      VALUES
        ($1, $2, 'HOLD', 'AVAILABLE', $3, $4),
        ($1, $2, 'HOLD', 'HELD', $5, $4)
      `,
      [
        walletId,
        paymentId,
        `-${normalizedAmount}`,
        'Funds held for payment',
        normalizedAmount,
      ],
    );

    return true;
  }

  // Capture held funds after successful biller confirmation.
  async captureHeldFunds(
    manager: EntityManager,
    walletId: string,
    paymentId: string,
    amount: string,
  ): Promise<void> {
    await this.assertHeldAmount(
      manager,
      walletId,
      paymentId,
      amount,
    );

    const normalizedAmount = centsToMoney(
      moneyToCents(amount),
    );

    await manager.query(
      `
      INSERT INTO ledger_entries (
        wallet_id,
        payment_id,
        entry_type,
        bucket,
        amount,
        reason
      )
      VALUES ($1, $2, 'CAPTURE', 'HELD', $3, $4)
      `,
      [
        walletId,
        paymentId,
        `-${normalizedAmount}`,
        'Payment confirmed by biller',
      ],
    );
  }

  // Release held funds after a failed payment.
  async releaseHeldFunds(
    manager: EntityManager,
    walletId: string,
    paymentId: string,
    amount: string,
    reason: string,
  ): Promise<void> {
    if (!reason?.trim()) {
      throw new BadRequestException(
        'A release reason is required',
      );
    }

    await this.assertHeldAmount(
      manager,
      walletId,
      paymentId,
      amount,
    );

    const normalizedAmount = centsToMoney(
      moneyToCents(amount),
    );

    await manager.query(
      `
      INSERT INTO ledger_entries (
        wallet_id,
        payment_id,
        entry_type,
        bucket,
        amount,
        reason
      )
      VALUES
        ($1, $2, 'RELEASE', 'HELD', $3, $4),
        ($1, $2, 'RELEASE', 'AVAILABLE', $5, $4)
      `,
      [
        walletId,
        paymentId,
        `-${normalizedAmount}`,
        reason.trim(),
        normalizedAmount,
      ],
    );
  }

  // Credit 40% commission after an agent-assisted payment completes.
  async creditAgentCommission(
    manager: EntityManager,
    agentAccountId: string,
    paymentId: string,
    commissionAmount: string,
  ): Promise<void> {
    const commissionCents = moneyToCents(commissionAmount);

    if (commissionCents < 0n) {
      throw new BadRequestException(
        'Commission cannot be negative',
      );
    }

    if (commissionCents === 0n) {
      return;
    }

    const wallets: WalletRow[] = await manager.query(
      `
      SELECT w.id, w.currency
      FROM wallets w
      INNER JOIN accounts a ON a.id = w.account_id
      WHERE w.account_id = $1
        AND a.role = 'AGENT'
      FOR UPDATE OF w
      `,
      [agentAccountId],
    );

    if (wallets.length === 0) {
      throw new ConflictException(
        'An agent wallet could not be found',
      );
    }

    const wallet = wallets[0];
    const normalizedCommission = centsToMoney(
      commissionCents,
    );

    // Make commission credit idempotent for this agent and payment.
    const existingRows = await manager.query(
      `
      SELECT COALESCE(SUM(amount), 0)::text AS credited_amount
      FROM ledger_entries
      WHERE wallet_id = $1
        AND payment_id = $2
        AND entry_type = 'COMMISSION'
      `,
      [wallet.id, paymentId],
    );

    const alreadyCredited = moneyToCents(
      existingRows[0].credited_amount,
    );

    if (alreadyCredited !== 0n) {
      if (alreadyCredited !== commissionCents) {
        throw new ConflictException(
          'An inconsistent commission entry already exists for this payment',
        );
      }

      return;
    }

    await manager.query(
      `
      INSERT INTO ledger_entries (
        wallet_id,
        payment_id,
        entry_type,
        bucket,
        amount,
        reason
      )
      VALUES (
        $1, $2, 'COMMISSION', 'AVAILABLE', $3, $4
      )
      `,
      [
        wallet.id,
        paymentId,
        normalizedCommission,
        'Agent commission for completed payment',
      ],
    );
  }

  // Verify that the payment still owns exactly the expected held amount.
  private async assertHeldAmount(
    manager: EntityManager,
    walletId: string,
    paymentId: string,
    amount: string,
  ): Promise<void> {
    const wallets: WalletRow[] = await manager.query(
      `
      SELECT id, currency
      FROM wallets
      WHERE id = $1
      FOR UPDATE
      `,
      [walletId],
    );

    if (wallets.length === 0) {
      throw new NotFoundException('Wallet not found');
    }

    const heldRows: HeldBalanceRow[] = await manager.query(
      `
      SELECT COALESCE(SUM(amount), 0)::text AS held_balance
      FROM ledger_entries
      WHERE wallet_id = $1
        AND payment_id = $2
        AND bucket = 'HELD'
      `,
      [walletId, paymentId],
    );

    const heldCents = moneyToCents(
      heldRows[0].held_balance,
    );

    const expectedCents = moneyToCents(amount);

    if (
      expectedCents <= 0n ||
      heldCents !== expectedCents
    ) {
      throw new ConflictException(
        'Held wallet balance does not match the payment amount. Manual review is required.',
      );
    }
  }
}
