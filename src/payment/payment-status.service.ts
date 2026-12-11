
import {
  Injectable,
  NotFoundException,
  ConflictException,
  BadRequestException,
} from '@nestjs/common';

import { DataSource, EntityManager } from 'typeorm';

import { WalletService } from '../wallet/wallet.service';

type PaymentRow = {
  id: string;
  wallet_id: string;
  total_amount: string;
  fee_amount: string;
  agent_account_id: string | null;
  status: string;
};

type LedgerAction = 'NONE' | 'CAPTURE' | 'RELEASE';

type BillerResponse = Record<string, unknown>;

function moneyToCents(amount: string): bigint {
  if (!/^\d+(\.\d{1,2})?$/.test(amount)) {
    throw new BadRequestException('Invalid payment amount');
  }

  const [whole, fraction = ''] = amount.split('.');

  return (
    BigInt(whole) * 100n +
    BigInt(fraction.padEnd(2, '0'))
  );
}

function centsToMoney(cents: bigint): string {
  const whole = cents / 100n;
  const fraction = (cents % 100n)
    .toString()
    .padStart(2, '0');

  return `${whole}.${fraction}`;
}

function calculateAgentCommission(feeAmount: string): string {
  const feeCents = moneyToCents(feeAmount);

  // 40% commission, rounded to the nearest piastre.
  const commissionCents =
    (feeCents * 40n + 50n) / 100n;

  return centsToMoney(commissionCents);
}

@Injectable()
export class PaymentStatusService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly walletService: WalletService,
  ) {}

  private readonly allowedTransitions: Record<string, string[]> = {
    FundsHeld: ['SentToBiller'],
    SentToBiller: ['Completed', 'Failed', 'Unknown'],
    Unknown: ['Completed', 'Failed'],
    Failed: ['Refunded'],
  };

  async markSentToBiller(paymentId: string) {
    return this.transition(
      paymentId,
      'SentToBiller',
      'Payment request sent to biller',
      'NONE',
    );
  }

  async markUnknown(paymentId: string, reason: string) {
    const safeReason =
      reason?.trim() || 'Biller response timed out';

    return this.transition(
      paymentId,
      'Unknown',
      safeReason,
      'NONE',
    );
  }

  async completePayment(
    paymentId: string,
    billerReference?: string,
    billerResponse?: BillerResponse,
  ) {
    this.validateBillerResponse(billerResponse);

    return this.transition(
      paymentId,
      'Completed',
      'Biller confirmed payment',
      'CAPTURE',
      billerReference,
      billerResponse,
    );
  }

  async failPayment(
    paymentId: string,
    reason: string,
    billerResponse?: BillerResponse,
  ) {
    if (!reason?.trim()) {
      throw new BadRequestException(
        'A failure reason is required',
      );
    }

    this.validateBillerResponse(billerResponse);

    const safeReason = reason.trim();

    return this.dataSource.transaction(async (manager) => {
      const payment = await this.lockPayment(
        manager,
        paymentId,
      );

      if (payment.status === 'Refunded') {
        return {
          paymentId: payment.id,
          status: 'Refunded',
          message: 'Payment has already been refunded',
        };
      }

      if (
        payment.status !== 'SentToBiller' &&
        payment.status !== 'Unknown' &&
        payment.status !== 'Failed'
      ) {
        throw new ConflictException(
          `Payment cannot be failed from ${payment.status}`,
        );
      }

      if (payment.status !== 'Failed') {
        await manager.query(
          `
          UPDATE payments
          SET status = 'Failed',
              failure_reason = $2,
              biller_response = COALESCE($3::jsonb, biller_response),
              updated_at = NOW()
          WHERE id = $1
          `,
          [
            payment.id,
            safeReason,
            billerResponse
              ? JSON.stringify(billerResponse)
              : null,
          ],
        );

        await this.recordHistory(
          manager,
          payment.id,
          payment.status,
          'Failed',
          safeReason,
        );
      }

      // Release the held funds atomically with the status change.
      await this.walletService.releaseHeldFunds(
        manager,
        payment.wallet_id,
        payment.id,
        payment.total_amount,
        `Refund after confirmed biller failure: ${safeReason}`,
      );

      await manager.query(
        `
        UPDATE payments
        SET status = 'Refunded',
            updated_at = NOW()
        WHERE id = $1
        `,
        [payment.id],
      );

      await this.recordHistory(
        manager,
        payment.id,
        'Failed',
        'Refunded',
        `Held funds released: ${safeReason}`,
      );

      return {
        paymentId: payment.id,
        previousStatus: payment.status,
        status: 'Refunded',
        message: 'Payment failed and held funds were refunded',
      };
    });
  }

  async refundFailedPayment(
    paymentId: string,
    reason = 'Failed payment funds released',
  ) {
    if (!reason?.trim()) {
      throw new BadRequestException(
        'A refund reason is required',
      );
    }

    return this.transition(
      paymentId,
      'Refunded',
      reason.trim(),
      'RELEASE',
    );
  }

  private validateBillerResponse(
    response?: BillerResponse,
  ): void {
    if (response === undefined) {
      return;
    }

    if (
      response === null ||
      typeof response !== 'object' ||
      Array.isArray(response)
    ) {
      throw new BadRequestException(
        'Biller response must be a valid JSON object',
      );
    }

    try {
      JSON.stringify(response);
    } catch {
      throw new BadRequestException(
        'Biller response must contain valid JSON data',
      );
    }
  }

  private async lockPayment(
    manager: EntityManager,
    paymentId: string,
  ): Promise<PaymentRow> {
    const rows: PaymentRow[] = await manager.query(
      `
      SELECT
        id,
        wallet_id,
        total_amount::text,
        fee_amount::text,
        agent_account_id,
        status
      FROM payments
      WHERE id = $1
      FOR UPDATE
      `,
      [paymentId],
    );

    if (rows.length === 0) {
      throw new NotFoundException(
        'Payment was not found',
      );
    }

    return rows[0];
  }

  private async recordHistory(
    manager: EntityManager,
    paymentId: string,
    fromStatus: string,
    toStatus: string,
    reason: string,
  ): Promise<void> {
    await manager.query(
      `
      INSERT INTO payment_status_history (
        payment_id,
        from_status,
        to_status,
        reason
      )
      VALUES ($1, $2, $3, $4)
      `,
      [paymentId, fromStatus, toStatus, reason],
    );
  }

  private async transition(
    paymentId: string,
    newStatus: string,
    reason: string,
    ledgerAction: LedgerAction,
    billerReference?: string,
    billerResponse?: BillerResponse,
  ) {
    return this.dataSource.transaction(async (manager) => {
      const payment = await this.lockPayment(
        manager,
        paymentId,
      );

      if (payment.status === newStatus) {
        return {
          paymentId: payment.id,
          status: payment.status,
          message: 'Payment already has this status',
        };
      }

      const allowed =
        this.allowedTransitions[payment.status] || [];

      if (!allowed.includes(newStatus)) {
        throw new ConflictException(
          `Payment cannot move from ${payment.status} to ${newStatus}`,
        );
      }

      if (ledgerAction === 'CAPTURE') {
        await this.walletService.captureHeldFunds(
          manager,
          payment.wallet_id,
          payment.id,
          payment.total_amount,
        );

        if (payment.agent_account_id) {
          const commission = calculateAgentCommission(
            payment.fee_amount,
          );

          await this.walletService.creditAgentCommission(
            manager,
            payment.agent_account_id,
            payment.id,
            commission,
          );
        }
      }

      if (ledgerAction === 'RELEASE') {
        await this.walletService.releaseHeldFunds(
          manager,
          payment.wallet_id,
          payment.id,
          payment.total_amount,
          reason,
        );
      }

      await manager.query(
        `
        UPDATE payments
        SET status = $2,
            failure_reason = CASE
              WHEN $2 = 'Failed' THEN $3
              ELSE failure_reason
            END,
            biller_reference = COALESCE($4, biller_reference),
            biller_response = COALESCE($5::jsonb, biller_response),
            completed_at = CASE
              WHEN $2 = 'Completed' THEN NOW()
              ELSE completed_at
            END,
            updated_at = NOW()
        WHERE id = $1
        `,
        [
          payment.id,
          newStatus,
          reason,
          billerReference || null,
          billerResponse
            ? JSON.stringify(billerResponse)
            : null,
        ],
      );

      await this.recordHistory(
        manager,
        payment.id,
        payment.status,
        newStatus,
        reason,
      );

      return {
        paymentId: payment.id,
        previousStatus: payment.status,
        status: newStatus,
        message: reason,
      };
    });
  }
}
