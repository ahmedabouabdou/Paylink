
import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { createHash, randomUUID } from 'crypto';
import { CreatePaymentDto } from './dto/create-payment.dto';

type WalletRow = {
  id: string;
  currency: string;
};

type BalanceRow = {
  available: string;
};

type ServiceRow = {
  id: string;
  min_amount: string;
  max_amount: string;
  service_active: boolean;
  biller_active: boolean;
};

type AccountRow = {
  id: string;
  verification_level: 'BASIC' | 'VERIFIED';
  status: 'ACTIVE' | 'BLOCKED';
  block_expired: boolean;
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

@Injectable()
export class PaymentService {
  constructor(private readonly dataSource: DataSource) {}

  private async validateBillerService(
    dto: CreatePaymentDto,
  ): Promise<ServiceRow> {
    const rows: ServiceRow[] = await this.dataSource.query(
      `
      SELECT
        s.id,
        s.min_amount::text,
        s.max_amount::text,
        s.active AS service_active,
        b.active AS biller_active
      FROM biller_services s
      INNER JOIN billers b ON b.id = s.biller_id
      WHERE s.id = $1 AND b.id = $2
      `,
      [dto.serviceId, dto.billerId],
    );

    if (rows.length === 0) {
      throw new NotFoundException('Biller service was not found');
    }

    const service = rows[0];

    if (!service.service_active || !service.biller_active) {
      throw new BadRequestException('Biller service is not active');
    }

    return service;
  }

  private validatePaymentAmount(
    amount: string,
    service: ServiceRow,
  ): string {
    const amountCents = moneyToCents(amount);
    const minimumCents = moneyToCents(service.min_amount);
    const maximumCents = moneyToCents(service.max_amount);

    if (
      amountCents < 500n ||
      amountCents > 1000000n ||
      amountCents < minimumCents ||
      amountCents > maximumCents
    ) {
      throw new BadRequestException(
        'Payment amount is outside the permitted limits',
      );
    }

    return centsToMoney(amountCents);
  }

  async createPayment(
    accountId: string,
    dto: CreatePaymentDto,
    idempotencyKey: string,
  ) {
    const service = await this.validateBillerService(dto);
    const billAmount = this.validatePaymentAmount(
      dto.billAmount,
      service,
    );

    // Fees will be connected to the fee rules module later.
    const feeAmount = '0.00';
    const totalCents =
      moneyToCents(billAmount) + moneyToCents(feeAmount);
    const totalAmount = centsToMoney(totalCents);

    const requestHash = createHash('sha256')
      .update(
        JSON.stringify({
          billerId: dto.billerId,
          serviceId: dto.serviceId,
          billAmount,
          customerInput: dto.customerInput,
        }),
      )
      .digest('hex');

    try {
      return await this.dataSource.transaction(async (manager) => {
        // Register the idempotency key before processing.
        await manager.query(
          `
          INSERT INTO idempotency_records (
            account_id,
            idempotency_key,
            request_hash
          )
          VALUES ($1, $2, $3)
          `,
          [accountId, idempotencyKey, requestHash],
        );

        // Lock the account to serialize payment attempts.
        const accountRows: AccountRow[] = await manager.query(
          `
          SELECT
            id,
            verification_level,
            status,
            (
              blocked_until IS NOT NULL
              AND blocked_until <= NOW()
            ) AS block_expired
          FROM accounts
          WHERE id = $1
          FOR UPDATE
          `,
          [accountId],
        );

        if (accountRows.length === 0) {
          throw new NotFoundException('Account was not found');
        }

        const account = accountRows[0];

        if (account.status === 'BLOCKED') {
          if (!account.block_expired) {
            throw new ForbiddenException(
              'Account is temporarily blocked. Please try again later.',
            );
          }

          // Clear an expired temporary block.
          await manager.query(
            `
            UPDATE accounts
            SET status = 'ACTIVE',
                blocked_until = NULL
            WHERE id = $1
            `,
            [accountId],
          );
        }

        // Count payment attempts in the previous 60 seconds.
        const velocityRows = await manager.query(
          `
          SELECT COUNT(*)::text AS attempt_count
          FROM payments
          WHERE customer_account_id = $1
            AND created_at >= NOW() - INTERVAL '60 seconds'
          `,
          [accountId],
        );

        const previousAttempts = Number(
          velocityRows[0].attempt_count,
        );

        if (previousAttempts >= 5) {
          // Block the account for 10 minutes.
          const blockedRows = await manager.query(
            `
            UPDATE accounts
            SET status = 'BLOCKED',
                blocked_until = NOW() + INTERVAL '10 minutes'
            WHERE id = $1
            RETURNING blocked_until
            `,
            [accountId],
          );

          const response = {
            status: 'Rejected',
            reason:
              'Too many payment attempts. Account temporarily blocked for 10 minutes.',
            blockedUntil: blockedRows[0].blocked_until,
          };

          // Save the response so duplicate requests get the same result.
          await manager.query(
            `
            UPDATE idempotency_records
            SET response_body = $3
            WHERE account_id = $1
              AND idempotency_key = $2
            `,
            [accountId, idempotencyKey, JSON.stringify(response)],
          );

          return response;
        }

        // BASIC accounts: 5,000 EGP.
        // VERIFIED accounts: 30,000 EGP.
        const dailyLimitCents =
          account.verification_level === 'VERIFIED'
            ? 3000000n
            : 500000n;

        // Calculate spending for the current Egypt-local calendar day.
        const dailyRows = await manager.query(
          `
          SELECT COALESCE(SUM(total_amount), 0)::text AS daily_total
          FROM payments
          WHERE customer_account_id = $1
            AND created_at >= (
              date_trunc('day', NOW() AT TIME ZONE 'Africa/Cairo')
              AT TIME ZONE 'Africa/Cairo'
            )
            AND created_at < (
              (
                date_trunc('day', NOW() AT TIME ZONE 'Africa/Cairo')
                + INTERVAL '1 day'
              ) AT TIME ZONE 'Africa/Cairo'
            )
            AND status IN (
              'FundsHeld',
              'SentToBiller',
              'Completed',
              'Unknown'
            )
          `,
          [accountId],
        );

        const dailyUsedCents = moneyToCents(
          dailyRows[0].daily_total,
        );

        if (dailyUsedCents + totalCents > dailyLimitCents) {
          const paymentId = randomUUID();
          const reference = `PL-${randomUUID()
            .replace(/-/g, '')
            .slice(0, 16)
            .toUpperCase()}`;

          const walletRows: WalletRow[] = await manager.query(
            `
            SELECT id, currency
            FROM wallets
            WHERE account_id = $1
            `,
            [accountId],
          );

          if (walletRows.length === 0) {
            throw new NotFoundException(
              'Customer wallet was not found',
            );
          }

          await manager.query(
            `
            INSERT INTO payments (
              id,
              reference,
              customer_account_id,
              wallet_id,
              biller_id,
              service_id,
              customer_input,
              bill_amount,
              fee_amount,
              total_amount,
              status,
              failure_reason
            )
            VALUES (
              $1, $2, $3, $4, $5, $6, $7,
              $8, $9, $10, 'Rejected',
              'Daily payment limit exceeded'
            )
            `,
            [
              paymentId,
              reference,
              accountId,
              walletRows[0].id,
              dto.billerId,
              dto.serviceId,
              JSON.stringify(dto.customerInput),
              billAmount,
              feeAmount,
              totalAmount,
            ],
          );

          await manager.query(
            `
            INSERT INTO payment_status_history (
              payment_id,
              from_status,
              to_status,
              reason
            )
            VALUES (
              $1, NULL, 'Rejected',
              'Daily payment limit exceeded'
            )
            `,
            [paymentId],
          );

          const response = {
            paymentId,
            reference,
            status: 'Rejected',
            billAmount,
            feeAmount,
            totalAmount,
            reason: 'Daily payment limit exceeded',
            dailyLimit: centsToMoney(dailyLimitCents),
          };

          await manager.query(
            `
            UPDATE idempotency_records
            SET payment_id = $3,
                response_body = $4
            WHERE account_id = $1
              AND idempotency_key = $2
            `,
            [
              accountId,
              idempotencyKey,
              paymentId,
              JSON.stringify(response),
            ],
          );

          return response;
        }

        // Lock the wallet before checking its balance.
        const walletRows: WalletRow[] = await manager.query(
          `
          SELECT id, currency
          FROM wallets
          WHERE account_id = $1
          FOR UPDATE
          `,
          [accountId],
        );

        if (walletRows.length === 0) {
          throw new NotFoundException(
            'Customer wallet was not found',
          );
        }

        const wallet = walletRows[0];

        const balanceRows: BalanceRow[] = await manager.query(
          `
          SELECT COALESCE(SUM(amount), 0)::text AS available
          FROM ledger_entries
          WHERE wallet_id = $1
            AND bucket = 'AVAILABLE'
          `,
          [wallet.id],
        );

        const availableCents = moneyToCents(
          balanceRows[0].available,
        );

        const paymentId = randomUUID();
        const reference = `PL-${randomUUID()
          .replace(/-/g, '')
          .slice(0, 16)
          .toUpperCase()}`;

        // Reject payments when the wallet has insufficient funds.
        if (availableCents < totalCents) {
          await manager.query(
            `
            INSERT INTO payments (
              id,
              reference,
              customer_account_id,
              wallet_id,
              biller_id,
              service_id,
              customer_input,
              bill_amount,
              fee_amount,
              total_amount,
              status,
              failure_reason
            )
            VALUES (
              $1, $2, $3, $4, $5, $6, $7,
              $8, $9, $10, 'Rejected',
              'Insufficient wallet balance'
            )
            `,
            [
              paymentId,
              reference,
              accountId,
              wallet.id,
              dto.billerId,
              dto.serviceId,
              JSON.stringify(dto.customerInput),
              billAmount,
              feeAmount,
              totalAmount,
            ],
          );

          await manager.query(
            `
            INSERT INTO payment_status_history (
              payment_id,
              from_status,
              to_status,
              reason
            )
            VALUES (
              $1, NULL, 'Rejected',
              'Insufficient wallet balance'
            )
            `,
            [paymentId],
          );

          const response = {
            paymentId,
            reference,
            status: 'Rejected',
            billAmount,
            feeAmount,
            totalAmount,
            reason: 'Insufficient wallet balance',
          };

          await manager.query(
            `
            UPDATE idempotency_records
            SET payment_id = $3,
                response_body = $4
            WHERE account_id = $1
              AND idempotency_key = $2
            `,
            [
              accountId,
              idempotencyKey,
              paymentId,
              JSON.stringify(response),
            ],
          );

          return response;
        }

        // Create the payment in the Initiated state.
        await manager.query(
          `
          INSERT INTO payments (
            id,
            reference,
            customer_account_id,
            wallet_id,
            biller_id,
            service_id,
            customer_input,
            bill_amount,
            fee_amount,
            total_amount,
            status
          )
          VALUES (
            $1, $2, $3, $4, $5, $6, $7,
            $8, $9, $10, 'Initiated'
          )
          `,
          [
            paymentId,
            reference,
            accountId,
            wallet.id,
            dto.billerId,
            dto.serviceId,
            JSON.stringify(dto.customerInput),
            billAmount,
            feeAmount,
            totalAmount,
          ],
        );

        await manager.query(
          `
          INSERT INTO payment_status_history (
            payment_id,
            from_status,
            to_status,
            reason
          )
          VALUES (
            $1, NULL, 'Initiated',
            'Payment request created'
          )
          `,
          [paymentId],
        );

        // Move money from AVAILABLE to HELD.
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
            ($1, $2, 'HOLD', 'AVAILABLE', $3, 'Payment funds held'),
            ($1, $2, 'HOLD', 'HELD', $4, 'Payment funds held')
          `,
          [
            wallet.id,
            paymentId,
            centsToMoney(-totalCents),
            totalAmount,
          ],
        );

        await manager.query(
          `
          UPDATE payments
          SET status = 'FundsHeld',
              updated_at = NOW()
          WHERE id = $1
          `,
          [paymentId],
        );

        await manager.query(
          `
          INSERT INTO payment_status_history (
            payment_id,
            from_status,
            to_status,
            reason
          )
          VALUES (
            $1, 'Initiated', 'FundsHeld',
            'Wallet funds held'
          )
          `,
          [paymentId],
        );

        const response = {
          paymentId,
          reference,
          status: 'FundsHeld',
          billAmount,
          feeAmount,
          totalAmount,
          currency: wallet.currency,
          availableBalance: centsToMoney(
            availableCents - totalCents,
          ),
          heldAmount: totalAmount,
        };

        await manager.query(
          `
          UPDATE idempotency_records
          SET payment_id = $3,
              response_body = $4
          WHERE account_id = $1
            AND idempotency_key = $2
          `,
          [
            accountId,
            idempotencyKey,
            paymentId,
            JSON.stringify(response),
          ],
        );

        return response;
      });
    } catch (error: unknown) {
      const dbError = error as { code?: string };

      if (dbError.code === '23505') {
        const existingRows = await this.dataSource.query(
          `
          SELECT request_hash, response_body
          FROM idempotency_records
          WHERE account_id = $1
            AND idempotency_key = $2
          `,
          [accountId, idempotencyKey],
        );

        if (existingRows.length > 0) {
          const existing = existingRows[0];

          if (existing.request_hash !== requestHash) {
            throw new ConflictException(
              'This Idempotency-Key was already used for a different payment request',
            );
          }

          if (existing.response_body) {
            return existing.response_body;
          }
        }
      }

      throw error;
    }
  }
}
