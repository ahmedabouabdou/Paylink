import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';

import { recordEvent } from '../outbox/events';
import { WalletService } from '../wallet/wallet.service';

type PendingRequest = {
  payment_id: string;
  reference: string;
  customer_account_id: string;
  wallet_id: string;
  total_amount: string;
};

/**
 * Refund of a completed payment (FR-27). Completed is a final state, so the
 * payment does not change. The money returns through new ledger entries.
 */
@Injectable()
export class RefundsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly walletService: WalletService,
  ) {}

  async request(customerId: string, paymentId: string, reason: string) {
    const payments: { status: string }[] = await this.dataSource.query(
      `SELECT status FROM payments WHERE id = $1 AND customer_account_id = $2`,
      [paymentId, customerId],
    );

    if (payments.length === 0) {
      throw new NotFoundException('Payment not found');
    }

    if (payments[0].status !== 'Completed') {
      throw new ConflictException('Only a completed payment can be refunded');
    }

    // The unique index allows one open or approved request per payment.
    const requests = await this.dataSource.query(
      `
      INSERT INTO refund_requests (payment_id, requested_by, reason)
      VALUES ($1, $2, $3)
      ON CONFLICT (payment_id) WHERE status <> 'REJECTED' DO NOTHING
      RETURNING id, payment_id AS "paymentId", reason, status
      `,
      [paymentId, customerId, reason.trim()],
    );

    if (requests.length === 0) {
      throw new ConflictException('A refund was already requested');
    }

    return requests[0];
  }

  async list(status?: string) {
    return this.dataSource.query(
      `
      SELECT
        r.id,
        r.payment_id AS "paymentId",
        p.reference,
        p.total_amount::text AS "totalAmount",
        r.reason,
        r.status,
        r.requested_at AS "requestedAt",
        r.reviewed_at AS "reviewedAt"
      FROM refund_requests r
      INNER JOIN payments p ON p.id = r.payment_id
      WHERE $1::text IS NULL OR r.status = $1
      ORDER BY r.requested_at DESC
      LIMIT 100
      `,
      [status ?? null],
    );
  }

  async decide(
    id: string,
    reviewerId: string,
    decision: 'APPROVED' | 'REJECTED',
    reason: string,
  ) {
    return this.dataSource.transaction(async (manager) => {
      // The lock makes a second reviewer wait and then find no pending row.
      const pending: PendingRequest[] = await manager.query(
        `
        SELECT
          r.payment_id, p.reference, p.customer_account_id,
          p.wallet_id, p.total_amount::text AS total_amount
        FROM refund_requests r
        INNER JOIN payments p ON p.id = r.payment_id
        WHERE r.id = $1 AND r.status = 'PENDING'
        FOR UPDATE OF r
        `,
        [id],
      );

      if (pending.length === 0) {
        throw new ConflictException('There is no pending refund request');
      }

      const request = pending[0];

      await manager.query(
        `
        UPDATE refund_requests
        SET status = $2, reviewed_by = $3, reviewed_at = NOW()
        WHERE id = $1
        `,
        [id, decision, reviewerId],
      );

      if (decision === 'APPROVED') {
        await this.walletService.refundCompletedPayment(
          manager,
          reviewerId,
          request.wallet_id,
          request.payment_id,
          request.total_amount,
          `Refund approved: ${reason}`.slice(0, 255),
        );
        await recordEvent(
          manager,
          'REFUND_APPROVED',
          'PAYMENT',
          request.payment_id,
          {
            paymentId: request.payment_id,
            reference: request.reference,
            customerAccountId: request.customer_account_id,
            totalAmount: request.total_amount,
          },
        );
      }

      await manager.query(
        `
        INSERT INTO audit_log (
          actor_account_id, action, entity_type, entity_id, reason
        )
        VALUES ($1, $2, 'REFUND_REQUEST', $3, $4)
        `,
        [reviewerId, `REFUND_${decision}`, id, reason],
      );

      return { id, paymentId: request.payment_id, status: decision };
    });
  }
}
