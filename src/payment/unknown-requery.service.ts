import { ConflictException, Injectable, Logger } from '@nestjs/common';
import { returningRows } from '../database/returning-rows';
import { DataSource } from 'typeorm';

import { BillerAdapterFactory } from '../integration/services/biller-adapter.factory';
import { BillerSubmissionResult } from '../integration/interfaces/biller-adapter.interface';
import { PaymentStatusService } from './payment-status.service';

// Minutes after the payment became Unknown (FR-13).
export const REQUERY_SCHEDULE_MINUTES = [1, 5, 15];

type DueJobRow = {
    payment_id: string;
    provider_code: string;
    requery_count: number;
    payment_reference: string;
    biller_reference: string | null;
};

@Injectable()
export class UnknownRequeryService {
    private readonly logger = new Logger(UnknownRequeryService.name);

    constructor(
        private readonly dataSource: DataSource,
        private readonly adapterFactory: BillerAdapterFactory,
        private readonly paymentStatusService: PaymentStatusService,
    ) { }

    // Returns how many jobs were re-queried.
    async processDueJobs(): Promise<number> {
        const jobs: DueJobRow[] = await this.dataSource.query(
            `
      SELECT
        j.payment_id,
        j.provider_code,
        j.requery_count,
        p.reference AS payment_reference,
        p.biller_reference
      FROM biller_submission_jobs j
      INNER JOIN payments p ON p.id = j.payment_id
      WHERE j.status = 'UNKNOWN'
        AND p.status = 'Unknown'
        AND j.requery_count < $1
        AND COALESCE(j.next_requery_at, j.updated_at + INTERVAL '1 minute') <= NOW()
      ORDER BY j.updated_at
      LIMIT 20
      `,
            [REQUERY_SCHEDULE_MINUTES.length],
        );

        let handled = 0;

        for (const job of jobs) {
            const attempt = job.requery_count + 1;

            // Claim the job so two app instances never re-query the same payment.
            const claimed: { payment_id: string }[] = returningRows(await this.dataSource.query(
                `
        UPDATE biller_submission_jobs
        SET requery_count = requery_count + 1,
            next_requery_at = NOW() + ($3::int * INTERVAL '1 minute')
        WHERE payment_id = $1
          AND requery_count = $2
          AND status = 'UNKNOWN'
        RETURNING payment_id
        `,
                [job.payment_id, job.requery_count, this.minutesUntilNext(attempt)],
            ));

            if (claimed.length === 0) {
                continue;
            }

            handled++;
            await this.requery(job, attempt);
        }

        return handled;
    }

    private minutesUntilNext(attempt: number): number {
        const next = REQUERY_SCHEDULE_MINUTES[attempt];
        const current = REQUERY_SCHEDULE_MINUTES[attempt - 1];
        return next === undefined ? 0 : next - current;
    }

    private async requery(job: DueJobRow, attempt: number): Promise<void> {
        let result: BillerSubmissionResult;

        try {
            const adapter = this.adapterFactory.getAdapter(job.provider_code);
            result = await adapter.queryStatus({
                paymentReference: job.payment_reference,
                billerReference: job.biller_reference ?? undefined,
            });
        } catch (error: unknown) {
            const message = error instanceof Error ? error.message : String(error);
            this.logger.warn(
                `Re-query ${attempt} for payment ${job.payment_id} failed: ${message}`,
            );
            return;
        }

        try {
            if (result.status === 'COMPLETED') {
                await this.paymentStatusService.completePayment(
                    job.payment_id,
                    result.billerReference,
                    result.response,
                );
                await this.markJob(job.payment_id, 'COMPLETED', result.billerReference);
                this.logger.log(`Payment ${job.payment_id} completed by re-query ${attempt}`);
                return;
            }

            if (result.status === 'FAILED') {
                await this.paymentStatusService.failPayment(
                    job.payment_id,
                    result.message || 'Biller reported failure on re-query',
                    result.response,
                );
                await this.markJob(job.payment_id, 'FAILED');
                this.logger.log(`Payment ${job.payment_id} failed and refunded by re-query ${attempt}`);
                return;
            }

            this.logger.log(
                `Payment ${job.payment_id} still unresolved after re-query ${attempt}`,
            );

            if (attempt >= REQUERY_SCHEDULE_MINUTES.length) {
                this.logger.warn(
                    `Payment ${job.payment_id}: re-queries exhausted, waiting for reconciliation`,
                );
            }
        } catch (error: unknown) {
            const message = error instanceof Error ? error.message : String(error);
            if (error instanceof ConflictException) {
                this.logger.warn(`Payment ${job.payment_id} was already resolved: ${message}`);
            } else {
                this.logger.error(`Re-query result for ${job.payment_id} not applied: ${message}`);
            }
        }
    }

    private async markJob(
        paymentId: string,
        status: 'COMPLETED' | 'FAILED',
        providerReference?: string,
    ): Promise<void> {
        await this.dataSource.query(
            `
      UPDATE biller_submission_jobs
      SET status = $2,
    provider_reference = COALESCE($3, provider_reference),
    next_requery_at = NULL,
    completed_at = NOW(),
    updated_at = NOW()
      WHERE payment_id = $1
      `,
            [paymentId, status, providerReference ?? null],
        );
    }
}