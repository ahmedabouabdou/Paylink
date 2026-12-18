import { Injectable, Logger } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { DataSource } from 'typeorm';

import { returningRows } from '../database/returning-rows';
import { BillerSubmissionService } from './biller-submission.service';
import { PaymentStatusService } from './payment-status.service';

type QueuedRow = {
  payment_id: string;
  reference: string;
  biller_id: string;
  service_id: string;
  bill_amount: string;
  customer_input: Record<string, string>;
};

// Longer than the 10-second biller timeout, so live requests are never touched.
const STALE_SECONDS = 60;

/**
 * Finds payments that nobody is working on any more: the process stopped
 * between two steps, or TopUpNet never called back. Customer money is held
 * during these states, so none of them may last for ever.
 */
@Injectable()
export class PaymentRecoveryService {
  private readonly logger = new Logger(PaymentRecoveryService.name);
  private isProcessing = false;

  constructor(
    private readonly dataSource: DataSource,
    private readonly submissionService: BillerSubmissionService,
    private readonly paymentStatusService: PaymentStatusService,
  ) {}

  @Interval(30_000)
  async run(): Promise<void> {
    if (this.isProcessing) return;

    this.isProcessing = true;

    try {
      await this.recover();
    } catch (error: unknown) {
      this.logger.error(`Payment recovery failed: ${String(error)}`);
    } finally {
      this.isProcessing = false;
    }
  }

  async recover(): Promise<void> {
    await this.syncSettledJobs();
    await this.timeOutSilentPayments();
    await this.submitQueuedPayments();
  }

  /** The payment moved on but the process stopped before updating its job. */
  private async syncSettledJobs(): Promise<void> {
    await this.dataSource.query(
      `
      UPDATE biller_submission_jobs j
      SET status = CASE p.status
            WHEN 'Completed' THEN 'COMPLETED'
            WHEN 'Refunded' THEN 'FAILED'
            WHEN 'Unknown' THEN 'UNKNOWN'
            ELSE 'QUEUED'
          END,
          updated_at = NOW()
      FROM payments p
      WHERE p.id = j.payment_id
        AND j.status IN ('SUBMITTING', 'PENDING')
        AND j.updated_at < NOW() - make_interval(secs => $1)
        AND p.status IN ('Completed', 'Refunded', 'Unknown', 'FundsHeld')
      `,
      [STALE_SECONDS],
    );
  }

  /** Sent, but no answer and no callback: the normal re-query rules apply. */
  private async timeOutSilentPayments(): Promise<void> {
    const callbackMinutes = Number(process.env.CALLBACK_TIMEOUT_MINUTES ?? 10);
    const rows: { payment_id: string }[] = await this.dataSource.query(
      `
      SELECT j.payment_id
      FROM biller_submission_jobs j
      INNER JOIN payments p ON p.id = j.payment_id
      WHERE p.status = 'SentToBiller'
        AND (
          (j.status = 'SUBMITTING'
            AND j.updated_at < NOW() - make_interval(secs => $1))
          OR (j.status = 'PENDING'
            AND j.updated_at < NOW() - make_interval(mins => $2))
        )
      LIMIT 100
      `,
      [STALE_SECONDS, callbackMinutes],
    );

    for (const { payment_id: paymentId } of rows) {
      try {
        await this.paymentStatusService.markUnknown(
          paymentId,
          'No final answer from the biller',
        );
        const updated = returningRows(
          await this.dataSource.query(
            `
            UPDATE biller_submission_jobs
            SET status = 'UNKNOWN', updated_at = NOW()
            WHERE payment_id = $1 AND status IN ('SUBMITTING', 'PENDING')
            RETURNING payment_id
            `,
            [paymentId],
          ),
        );
        this.logger.warn(
          `Payment ${paymentId} got no answer and is now Unknown (${updated.length} job)`,
        );
      } catch (error: unknown) {
        // A callback won the race. The payment already has its result.
        this.logger.log(`Payment ${paymentId} skipped: ${String(error)}`);
      }
    }
  }

  /** Funds are held but the biller was never contacted: safe to send now. */
  private async submitQueuedPayments(): Promise<void> {
    const rows: QueuedRow[] = await this.dataSource.query(
      `
      SELECT
        j.payment_id, p.reference, p.biller_id, p.service_id,
        p.bill_amount::text AS bill_amount, p.customer_input
      FROM biller_submission_jobs j
      INNER JOIN payments p ON p.id = j.payment_id
      WHERE j.status = 'QUEUED'
        AND p.status = 'FundsHeld'
        AND p.updated_at < NOW() - make_interval(secs => $1)
      ORDER BY p.created_at
      LIMIT 20
      `,
      [STALE_SECONDS],
    );

    await Promise.all(
      rows.map(async (row) => {
        try {
          await this.submissionService.submitPayment({
            paymentId: row.payment_id,
            paymentReference: row.reference,
            billerId: row.biller_id,
            serviceId: row.service_id,
            amount: row.bill_amount,
            customerInput: row.customer_input,
          });
          this.logger.warn(`Payment ${row.payment_id} was resubmitted`);
        } catch (error: unknown) {
          this.logger.error(
            `Payment ${row.payment_id} could not be submitted: ${String(error)}`,
          );
        }
      }),
    );
  }
}
