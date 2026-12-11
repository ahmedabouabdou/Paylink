
import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ConflictException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { createHash } from 'crypto';

type BalanceRow = {
  bucket: string;
  balance: string;
};

type WalletRow = {
  id: string;
  currency: string;
};

@Injectable()
export class WalletService {
  constructor(
    private readonly dataSource: DataSource,
  ) {}

  // Get a customer's wallet balance
  async getBalance(accountId: string) {
    const wallets: WalletRow[] = await this.dataSource.query(
      `SELECT id, currency
       FROM wallets
       WHERE account_id = $1`,
      [accountId],
    );

    const wallet = wallets[0];

    if (!wallet) {
      throw new NotFoundException('Wallet not found');
    }

    const balances: BalanceRow[] = await this.dataSource.query(
      `SELECT
         bucket,
         COALESCE(SUM(amount), 0)::text AS balance
       FROM ledger_entries
       WHERE wallet_id = $1
       GROUP BY bucket`,
      [wallet.id],
    );

    const available = balances.find(
      (item) => item.bucket === 'AVAILABLE',
    );

    const held = balances.find(
      (item) => item.bucket === 'HELD',
    );

    return {
      walletId: wallet.id,
      currency: wallet.currency,
      availableBalance: available?.balance ?? '0.00',
      heldBalance: held?.balance ?? '0.00',
    };
  }

  // Simulate adding money to a customer's wallet
  async topUp(
    accountId: string,
    amount: string,
    idempotencyKey: string,
  ) {
    // Validate the amount without using floating-point arithmetic
    if (!/^\d+(\.\d{1,2})?$/.test(amount)) {
      throw new BadRequestException('Invalid amount format');
    }

    const [whole, fraction = ''] = amount.split('.');
    const amountInCents = BigInt(whole) * 100n +
      BigInt(fraction.padEnd(2, '0'));

    if (amountInCents < 500n || amountInCents > 1000000n) {
      throw new BadRequestException(
        'Top-up amount must be between 5 and 10000 EGP',
      );
    }

    const normalizedAmount =
      `${whole}.${fraction.padEnd(2, '0')}`;

    const requestHash = createHash('sha256')
      .update(normalizedAmount)
      .digest('hex');

    try {
      return await this.dataSource.transaction(async (manager) => {
        // Register this request key to prevent duplicate top-ups
        await manager.query(
          `INSERT INTO idempotency_records
             (account_id, idempotency_key, request_hash)
           VALUES ($1, $2, $3)`,
          [accountId, idempotencyKey, requestHash],
        );

        // Find the customer's wallet
        const wallets: WalletRow[] = await manager.query(
          `SELECT id, currency
           FROM wallets
           WHERE account_id = $1
           FOR UPDATE`,
          [accountId],
        );

        const wallet = wallets[0];

        if (!wallet) {
          throw new NotFoundException('Wallet not found');
        }

        // Record the simulated top-up in the immutable ledger
        await manager.query(
          `INSERT INTO ledger_entries
             (wallet_id, entry_type, bucket, amount, reason)
           VALUES ($1, 'TOPUP', 'AVAILABLE', $2, $3)`,
          [
            wallet.id,
            normalizedAmount,
            'Development simulated wallet top-up',
          ],
        );

        // Calculate the updated available balance
        const balances = await manager.query(
          `SELECT COALESCE(SUM(amount), 0)::text AS balance
           FROM ledger_entries
           WHERE wallet_id = $1
             AND bucket = 'AVAILABLE'`,
          [wallet.id],
        );

        const response = {
          message: 'Simulated wallet top-up completed',
          walletId: wallet.id,
          currency: wallet.currency,
          amount: normalizedAmount,
          availableBalance: balances[0].balance,
        };

        // Save the original response for duplicate requests
        await manager.query(
          `UPDATE idempotency_records
           SET response_body = $1
           WHERE account_id = $2
             AND idempotency_key = $3`,
          [JSON.stringify(response), accountId, idempotencyKey],
        );

        return response;
      });
    } catch (error) {
      // Check whether this request key was already used
      if (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        error.code === '23505'
      ) {
        const existing = await this.dataSource.query(
          `SELECT request_hash, response_body
           FROM idempotency_records
           WHERE account_id = $1
             AND idempotency_key = $2`,
          [accountId, idempotencyKey],
        );

        if (!existing[0]) {
          throw error;
        }

        if (existing[0].request_hash !== requestHash) {
          throw new ConflictException(
            'This request key was already used with a different amount',
          );
        }

        return existing[0].response_body;
      }

      throw error;
    }
  }
}
