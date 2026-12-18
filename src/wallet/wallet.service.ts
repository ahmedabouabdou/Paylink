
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

type LedgerAuditEntry = {
  id: string;
  wallet_id: string;
  payment_id: string | null;
  entry_type: string;
  bucket: string;
  amount: string;
  reason: string;
};

type WalletHistoryRow = {
  id: string;
  payment_id: string | null;
  payment_reference: string | null;
  entry_type: string;
  bucket: string;
  amount: string;
  reason: string;
  created_at: Date | string;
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


  // Return wallet transaction history from the ledger.
  async getTransactionHistory(
    accountId: string,
    limit?: string,
    offset?: string,
  ) {
    const parsedLimit = limit === undefined ? 50 : Number(limit);
    const parsedOffset = offset === undefined ? 0 : Number(offset);

    if (
      (limit !== undefined && !/^\d+$/.test(limit)) ||
      !Number.isSafeInteger(parsedLimit) ||
      parsedLimit < 1 ||
      parsedLimit > 100
    ) {
      throw new BadRequestException(
        'Limit must be between 1 and 100',
      );
    }

    if (
      (offset !== undefined && !/^\d+$/.test(offset)) ||
      !Number.isSafeInteger(parsedOffset) ||
      parsedOffset < 0
    ) {
      throw new BadRequestException(
        'Offset must be a non-negative integer',
      );
    }

    const wallets: WalletRow[] = await this.dataSource.query(
      `
      SELECT id, currency
      FROM wallets
      WHERE account_id = $1
      `,
      [accountId],
    );

    if (wallets.length === 0) {
      throw new NotFoundException('Wallet not found');
    }

    const wallet = wallets[0];

    const transactions: WalletHistoryRow[] =
      await this.dataSource.query(
        `
        SELECT
          le.id,
          le.payment_id,
          p.reference AS payment_reference,
          le.entry_type,
          le.bucket,
          le.amount::text AS amount,
          le.reason,
          le.created_at
        FROM ledger_entries le
        LEFT JOIN payments p
          ON p.id = le.payment_id
        WHERE le.wallet_id = $1
        ORDER BY le.created_at DESC, le.id DESC
        LIMIT $2 OFFSET $3
        `,
        [wallet.id, parsedLimit, parsedOffset],
      );

    return {
      walletId: wallet.id,
      currency: wallet.currency,
      pagination: {
        limit: parsedLimit,
        offset: parsedOffset,
      },
      transactions: transactions.map((transaction) => ({
        id: transaction.id,
        paymentId: transaction.payment_id,
        paymentReference: transaction.payment_reference,
        type: transaction.entry_type,
        bucket: transaction.bucket,
        amount: transaction.amount,
        reason: transaction.reason,
        createdAt: transaction.created_at,
      })),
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

        
        const topUpEntries: LedgerAuditEntry[] =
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
        RETURNING
        id,
        wallet_id,
        payment_id,
        entry_type,
        bucket,
        amount::text AS amount,
        reason
        `,
    [
      wallet.id,
      normalizedAmount,
      'Development simulated wallet top-up',
    ],
  );

for (const entry of topUpEntries) {
  await this.recordLedgerAudit(
    manager,
    accountId,
    'WALLET_TOPUP',
    entry,
  );
}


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

  // Agent cash: the customer hands cash to the agent, whose float pays for it.
  async cashTopUp(
    agentAccountId: string,
    customerAccountId: string,
    amount: string,
    idempotencyKey: string,
  ) {
    const amountCents = moneyToCents(amount);
    const normalizedAmount = centsToMoney(amountCents);

    return this.idempotent(
      agentAccountId,
      idempotencyKey,
      `AGENT_CASH:${customerAccountId}:${normalizedAmount}`,
      async (manager) => {
        // Accounts first, then wallets, both in id order: no deadlocks.
        const accounts: { id: string; role: string; status: string }[] =
          await manager.query(
            `
            SELECT id, role, status FROM accounts
            WHERE id = ANY($1::uuid[])
            ORDER BY id
            FOR SHARE
            `,
            [[agentAccountId, customerAccountId]],
          );
        const agent = accounts.find(({ id }) => id === agentAccountId);
        const customer = accounts.find(({ id }) => id === customerAccountId);

        if (customer?.role !== 'CUSTOMER') {
          throw new NotFoundException('Customer was not found');
        }

        if (
          agent?.role !== 'AGENT' ||
          agent.status !== 'ACTIVE' ||
          customer.status !== 'ACTIVE'
        ) {
          throw new ForbiddenException(
            'Cash top-ups need an active agent and an active customer',
          );
        }

        const wallets: { id: string; account_id: string }[] =
          await manager.query(
            `
            SELECT id, account_id FROM wallets
            WHERE account_id = ANY($1::uuid[])
            ORDER BY id
            FOR UPDATE
            `,
            [[agentAccountId, customerAccountId]],
          );
        const walletOf = (accountId: string) =>
          wallets.find((wallet) => wallet.account_id === accountId)!.id;

        const balances = await manager.query(
          `
          SELECT COALESCE(SUM(amount), 0)::text AS balance
          FROM ledger_entries
          WHERE wallet_id = $1 AND bucket = 'AVAILABLE'
          `,
          [walletOf(agentAccountId)],
        );

        if (moneyToCents(balances[0].balance) < amountCents) {
          throw new ConflictException(
            'The agent wallet balance is too low for this cash top-up',
          );
        }

        const entry = { paymentId: null, type: 'TOPUP' };
        await this.appendEntries(manager, agentAccountId, 'AGENT_CASH_TOPUP', [
          {
            ...entry,
            walletId: walletOf(agentAccountId),
            amount: `-${normalizedAmount}`,
            reason: 'Cash received from a customer',
          },
          {
            ...entry,
            walletId: walletOf(customerAccountId),
            amount: normalizedAmount,
            reason: 'Cash top-up at an agent',
          },
        ]);

        return {
          message: 'Cash top-up completed',
          customerAccountId,
          amount: normalizedAmount,
        };
      },
    );
  }

  // Return a completed payment to the customer, paid by PayLink's wallet.
  async refundCompletedPayment(
    manager: EntityManager,
    actorAccountId: string,
    walletId: string,
    paymentId: string,
    amount: string,
    reason: string,
  ): Promise<void> {
    const entry = { paymentId, type: 'REFUND', reason };

    await this.appendEntries(manager, actorAccountId, 'PAYMENT_REFUNDED', [
      {
        ...entry,
        walletId: await this.platformWalletId(manager),
        amount: `-${amount}`,
      },
      { ...entry, walletId, amount },
    ]);
  }

  /**
   * Runs the work once per account and key, and replays the stored response
   * afterwards. The key is reserved in the same transaction as the work.
   */
  private async idempotent<T extends object>(
    accountId: string,
    key: string,
    fingerprint: string,
    work: (manager: EntityManager) => Promise<T>,
  ): Promise<T | Record<string, unknown>> {
    const requestHash = createHash('sha256').update(fingerprint).digest('hex');

    try {
      return await this.dataSource.transaction(async (manager) => {
        await manager.query(
          `
          INSERT INTO idempotency_records (
            account_id, idempotency_key, request_hash
          )
          VALUES ($1, $2, $3)
          `,
          [accountId, key, requestHash],
        );

        const response = await work(manager);

        await manager.query(
          `
          UPDATE idempotency_records SET response_body = $3
          WHERE account_id = $1 AND idempotency_key = $2
          `,
          [accountId, key, JSON.stringify(response)],
        );

        return response;
      });
    } catch (error: unknown) {
      if ((error as { code?: string }).code !== '23505') {
        throw error;
      }

      const existing: ExistingTopUpRow[] = await this.dataSource.query(
        `
        SELECT request_hash, response_body
        FROM idempotency_records
        WHERE account_id = $1 AND idempotency_key = $2
        `,
        [accountId, key],
      );

      if (existing[0]?.request_hash !== requestHash) {
        throw new ConflictException(
          'This Idempotency-Key was already used for a different request',
        );
      }

      if (!existing[0].response_body) {
        throw new ConflictException('This request is still being processed');
      }

      return existing[0].response_body;
    }
  }

  // Move money from AVAILABLE to HELD for a payment.
  async holdFunds(
    manager: EntityManager,
    walletId: string,
    paymentId: string,
    amount: string,
    actorAccountId: string,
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

    
const holdEntries: LedgerAuditEntry[] =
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
    RETURNING
      id,
      wallet_id,
      payment_id,
      entry_type,
      bucket,
      amount::text AS amount,
      reason
    `,
    [
      walletId,
      paymentId,
      `-${normalizedAmount}`,
      'Funds held for payment',
      normalizedAmount,
    ],
  );

for (const entry of holdEntries) {
  await this.recordLedgerAudit(
    manager,
    actorAccountId,
    'WALLET_FUNDS_HELD',
    entry,
  );
}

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

    
const captureEntries: LedgerAuditEntry[] =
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
    RETURNING
      id,
      wallet_id,
      payment_id,
      entry_type,
      bucket,
      amount::text AS amount,
      reason
    `,
    [
      walletId,
      paymentId,
      `-${normalizedAmount}`,
      'Payment confirmed by biller',
    ],
  );

for (const entry of captureEntries) {
  await this.recordLedgerAudit(
    manager,
    null,
    'WALLET_FUNDS_CAPTURED',
    entry,
  );
}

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

    
    const releaseEntries: LedgerAuditEntry[] =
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
    RETURNING
      id,
      wallet_id,
      payment_id,
      entry_type,
      bucket,
      amount::text AS amount,
      reason
    `,
    [
      walletId,
      paymentId,
      `-${normalizedAmount}`,
      reason.trim(),
      normalizedAmount,
    ],
  );

for (const entry of releaseEntries) {
  await this.recordLedgerAudit(
    manager,
    null,
    'WALLET_FUNDS_RELEASED',
    entry,
  );
}


  }

  // Credit PayLink's own wallet with the service fee of a completed payment.
  async creditFeeIncome(
    manager: EntityManager,
    paymentId: string,
    feeAmount: string,
  ): Promise<void> {
    // The fee is zero during a promotion, and the ledger has no zero entries.
    if (moneyToCents(feeAmount) === 0n) {
      return;
    }

    // Insert only: locking the shared wallet would serialize all payments.
    await this.appendEntries(manager, null, 'FEE_INCOME_CREDITED', [
      {
        walletId: await this.platformWalletId(manager),
        paymentId,
        type: 'FEE_INCOME',
        amount: feeAmount,
        reason: 'Service fee of completed payment',
      },
    ]);
  }

  private async platformWalletId(manager: EntityManager): Promise<string> {
    const wallets: { id: string }[] = await manager.query(
      `
      SELECT w.id
      FROM wallets w
      INNER JOIN accounts a ON a.id = w.account_id
      WHERE a.role = 'PLATFORM'
      `,
    );

    if (wallets.length !== 1) {
      throw new ConflictException('The PayLink platform wallet is missing');
    }

    return wallets[0].id;
  }

  // Add entries to AVAILABLE balances, each with its audit record.
  private async appendEntries(
    manager: EntityManager,
    actorAccountId: string | null,
    action: string,
    entries: {
      walletId: string;
      paymentId: string | null;
      type: string;
      amount: string;
      reason: string;
    }[],
  ): Promise<void> {
    for (const entry of entries) {
      const rows: LedgerAuditEntry[] = await manager.query(
        `
        INSERT INTO ledger_entries (
          wallet_id, payment_id, entry_type, bucket, amount, reason
        )
        VALUES ($1, $2, $3, 'AVAILABLE', $4, $5)
        RETURNING
          id, wallet_id, payment_id, entry_type, bucket,
          amount::text AS amount, reason
        `,
        [
          entry.walletId,
          entry.paymentId,
          entry.type,
          entry.amount,
          entry.reason,
        ],
      );

      await this.recordLedgerAudit(manager, actorAccountId, action, rows[0]);
    }
  }

  // Credit the commission after an agent-assisted payment completes.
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

    
    const commissionEntries: LedgerAuditEntry[] =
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
        RETURNING
          id,
          wallet_id,
          payment_id,
          entry_type,
          bucket,
          amount::text AS amount,
          reason
        `,
        [
          wallet.id,
          paymentId,
          normalizedCommission,
          'Agent commission for completed payment',
        ],
      );

    for (const entry of commissionEntries) {
      await this.recordLedgerAudit(
        manager,
        null,
        'AGENT_COMMISSION_CREDITED',
        entry,
        {
          beneficiaryAccountId: agentAccountId,
        },
      );
    }

    // PayLink pays the commission out of its fee income.
    await this.appendEntries(manager, null, 'AGENT_COMMISSION_PAID', [
      {
        walletId: await this.platformWalletId(manager),
        paymentId,
        type: 'COMMISSION',
        amount: `-${normalizedCommission}`,
        reason: 'Agent commission for completed payment',
      },
    ]);

  }


  private async recordLedgerAudit(
    manager: EntityManager,
    actorAccountId: string | null,
    action: string,
    entry: LedgerAuditEntry,
    additionalMetadata: Record<string, unknown> = {},
  ): Promise<void> {
    const metadata = {
      walletId: entry.wallet_id,
      paymentId: entry.payment_id,
      entryType: entry.entry_type,
      bucket: entry.bucket,
      amount: entry.amount,
      actorType: actorAccountId ? 'ACCOUNT' : 'SYSTEM',
      ...additionalMetadata,
    };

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
        $2,
        'LEDGER_ENTRY',
        $3,
        $4,
        $5::jsonb
      )
      `,
      [
        actorAccountId,
        action,
        entry.id,
        entry.reason,
        JSON.stringify(metadata),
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
