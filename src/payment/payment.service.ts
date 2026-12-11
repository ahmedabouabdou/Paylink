
import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ConflictException,
} from '@nestjs/common';

import { DataSource } from 'typeorm';
import { createHash, randomUUID } from 'crypto';

import { CreatePaymentDto } from './dto/create-payment.dto';

type WalletRow = {
  id: string;
  currency: string;
};

type BalanceRow = {
  balance: string;
};

type ServiceRow = {
  id: string;
  biller_id: string;
  min_amount: string;
  max_amount: string;
  biller_active: boolean;
  service_active: boolean;
};

// Convert an amount into cents without floating-point calculations.
function moneyToCents(amount: string): bigint {
  const [whole, fraction = ''] = amount.split('.');

  return (
    BigInt(whole) * 100n +
    BigInt(fraction.padEnd(2, '0'))
  );
}

// Convert cents back into a decimal EGP amount.
function centsToMoney(cents: bigint): string {
  const whole = cents / 100n;
  const fraction = (cents % 100n)
    .toString()
    .padStart(2, '0');

  return `${whole}.${fraction}`;
}

@Injectable()
export class PaymentService {
  constructor(
    private readonly dataSource: DataSource,
  ) {}

  // Check that the selected biller and service are available.
  async validateBillerService(
    dto: CreatePaymentDto,
  ): Promise<ServiceRow> {
    const rows: ServiceRow[] = await this.dataSource.query(
      `SELECT
         s.id,
         s.biller_id,
         s.min_amount::text AS min_amount,
         s.max_amount::text AS max_amount,
         b.active AS biller_active,
         s.active AS service_active
       FROM biller_services s
       INNER JOIN billers b ON b.id = s.biller_id
       WHERE s.id = $1
         AND b.id = $2`,
      [dto.serviceId, dto.billerId],
    );

    const service = rows[0];

    if (!service) {
      throw new NotFoundException(
        'Biller or service was not found',
      );
    }

    if (!service.biller_active || !service.service_active) {
      throw new BadRequestException(
        'This biller or service is currently inactive',
      );
    }

    return service;
  }

  // Validate the payment amount.
  validatePaymentAmount(
    amount: string,
    service: ServiceRow,
  ): string {
    const amountInCents = moneyToCents(amount);
    const minimumInCents = moneyToCents(service.min_amount);
    const maximumInCents = moneyToCents(service.max_amount);

    if (
      amountInCents < 500n ||
      amountInCents > 1000000n
    ) {
      throw new BadRequestException(
        'Payment must be between 5.00 and 10000.00 EGP',
      );
    }

    if (
      amountInCents < minimumInCents ||
      amountInCents > maximumInCents
    ) {
      throw new BadRequestException(
        `Payment amount must be between ${service.min_amount} and ${service.max_amount} EGP for this service`,
      );
    }

    return centsToMoney(amountInCents);
  }

  // Get the customer's wallet.
  async getCustomerWallet(
    accountId: string,
  ): Promise<WalletRow> {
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

    return wallet;
  }

  // Calculate the available wallet balance.
  async getAvailableBalance(
    walletId: string,
  ): Promise<string> {
    const balances: BalanceRow[] = await this.dataSource.query(
      `SELECT COALESCE(SUM(amount), 0)::text AS balance
       FROM ledger_entries
       WHERE wallet_id = $1
         AND bucket = 'AVAILABLE'`,
      [walletId],
    );

    return balances[0]?.balance ?? '0.00';
  }

  // Create a payment and reserve the customer's funds.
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

    // Temporary fee until the Fees module is connected.
    const feeAmount = '0.00';
    const totalAmount = billAmount;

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
        // Register the request key.
        await manager.query(
          `INSERT INTO idempotency_records
             (account_id, idempotency_key, request_hash)
           VALUES ($1, $2, $3)`,
          [accountId, idempotencyKey, requestHash],
        );

        // Lock the wallet to prevent concurrent overspending.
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

        // Calculate available funds while holding the wallet lock.
        const balances: BalanceRow[] = await manager.query(
          `SELECT COALESCE(SUM(amount), 0)::text AS balance
           FROM ledger_entries
           WHERE wallet_id = $1
             AND bucket = 'AVAILABLE'`,
          [wallet.id],
        );

        const availableBalance = balances[0].balance;

        const paymentReference = `PL-${randomUUID()}`;

        // Create the payment initially as Initiated.
        const payments = await manager.query(
          `INSERT INTO payments
             (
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
           VALUES
             ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'Initiated')
           RETURNING id, reference, status, created_at`,
          [
            paymentReference,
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

        const payment = payments[0];

        // Record the initial payment status.
        await manager.query(
          `INSERT INTO payment_status_history
             (payment_id, from_status, to_status, reason)
           VALUES ($1, NULL, 'Initiated', $2)`,
          [payment.id, 'Payment request received'],
        );

        // Reject insufficient funds without changing the ledger.
        if (
          moneyToCents(availableBalance) <
          moneyToCents(totalAmount)
        ) {
          await manager.query(
            `UPDATE payments
             SET status = 'Rejected',
                 failure_reason = $2,
                 updated_at = NOW()
             WHERE id = $1`,
            [payment.id, 'Insufficient wallet balance'],
          );

          await manager.query(
            `INSERT INTO payment_status_history
               (payment_id, from_status, to_status, reason)
             VALUES ($1, 'Initiated', 'Rejected', $2)`,
            [payment.id, 'Insufficient wallet balance'],
          );

          const response = {
            message: 'Payment rejected: insufficient wallet balance',
            paymentId: payment.id,
            reference: payment.reference,
            status: 'Rejected',
            billAmount,
            feeAmount,
            totalAmount,
            currency: wallet.currency,
            availableBalance: centsToMoney(
              moneyToCents(availableBalance),
            ),
          };

          await manager.query(
            `UPDATE idempotency_records
             SET payment_id = $1,
                 response_body = $2
             WHERE account_id = $3
               AND idempotency_key = $4`,
            [
              payment.id,
              JSON.stringify(response),
              accountId,
              idempotencyKey,
            ],
          );

          return response;
        }

        // Move money from AVAILABLE to HELD.
        await manager.query(
          `INSERT INTO ledger_entries
             (wallet_id, payment_id, entry_type, bucket, amount, reason)
           VALUES
             ($1, $2, 'HOLD', 'AVAILABLE', $3, $4),
             ($1, $2, 'HOLD', 'HELD', $5, $6)`,
          [
            wallet.id,
            payment.id,
            `-${totalAmount}`,
            'Funds reserved for payment',
            totalAmount,
            'Funds held for payment',
          ],
        );

        // Update the payment status.
        await manager.query(
          `UPDATE payments
           SET status = 'FundsHeld',
               updated_at = NOW()
           WHERE id = $1`,
          [payment.id],
        );

        // Record the status transition.
        await manager.query(
          `INSERT INTO payment_status_history
             (payment_id, from_status, to_status, reason)
           VALUES ($1, 'Initiated', 'FundsHeld', $2)`,
          [payment.id, 'Payment funds reserved successfully'],
        );

        const response = {
          message: 'Payment created and funds reserved successfully',
          paymentId: payment.id,
          reference: payment.reference,
          status: 'FundsHeld',
          billAmount,
          feeAmount,
          totalAmount,
          currency: wallet.currency,
          availableBalance: centsToMoney(
            moneyToCents(availableBalance) -
            moneyToCents(totalAmount),
          ),
        };

        // Save the original response for duplicate requests.
        await manager.query(
          `UPDATE idempotency_records
           SET payment_id = $1,
               response_body = $2
           WHERE account_id = $3
             AND idempotency_key = $4`,
          [
            payment.id,
            JSON.stringify(response),
            accountId,
            idempotencyKey,
          ],
        );

        return response;
      });
    } catch (error) {
      // Handle duplicate request keys.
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
            'This idempotency key was already used with a different payment request',
          );
        }

        if (!existing[0].response_body) {
          throw new ConflictException(
            'The original payment request has no saved response',
          );
        }

        return existing[0].response_body;
      }

      throw error;
    }
  }
}
