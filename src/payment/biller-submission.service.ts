
import {
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import { returningRows } from '../database/returning-rows';
import { DataSource } from 'typeorm';

import { BillerAdapterFactory } from '../integration/services/biller-adapter.factory';

import { billerTimeoutMs } from '../integration/adapters/http';

import {
  BillerAdapter,
  BillerPaymentRequest,
  BillerSubmissionResult,
} from '../integration/interfaces/biller-adapter.interface';

import { PaymentStatusService } from './payment-status.service';

type SubmissionJobRow = {
  provider_code: string;
  status: string;
};

type PaymentStatusRow = {
  status: string;
};

@Injectable()
export class BillerSubmissionService {
  private readonly timeoutMs = billerTimeoutMs();

  constructor(
    private readonly dataSource: DataSource,
    private readonly adapterFactory: BillerAdapterFactory,
    private readonly paymentStatusService: PaymentStatusService,
  ) {}

  async submitPayment(request: BillerPaymentRequest) {
    // 1. Find the submission job associated with this payment.
    const jobs: SubmissionJobRow[] =
      await this.dataSource.query(
        `
        SELECT provider_code, status
        FROM biller_submission_jobs
        WHERE payment_id = $1
        `,
        [request.paymentId],
      );

    if (jobs.length === 0) {
      throw new NotFoundException(
        'Biller submission job was not found',
      );
    }

    const job = jobs[0];

    // 2. Select the appropriate biller adapter.
    const adapter: BillerAdapter =
      this.adapterFactory.getAdapter(job.provider_code);

    // 3. Atomically claim the job.
    // Only one request can change QUEUED to SUBMITTING.
    const claimed = returningRows(await this.dataSource.query(
      `
      UPDATE biller_submission_jobs
      SET status = 'SUBMITTING',
          attempt_count = attempt_count + 1,
          submitted_at = NOW(),
          updated_at = NOW()
      WHERE payment_id = $1
        AND status = 'QUEUED'
      RETURNING id
      `,
      [request.paymentId],
    ));

    // 4. Prevent duplicate submissions.
    if (claimed.length === 0) {
      const paymentRows: PaymentStatusRow[] =
        await this.dataSource.query(
          `
          SELECT status
          FROM payments
          WHERE id = $1
          `,
          [request.paymentId],
        );

      if (paymentRows.length === 0) {
        throw new NotFoundException(
          'Payment was not found',
        );
      }

      return {
        paymentId: request.paymentId,
        status: paymentRows[0].status,
        message:
          'Submission was already claimed. No duplicate biller request was sent.',
      };
    }

    // 5. Move the payment from FundsHeld to SentToBiller.
    try {
      await this.paymentStatusService.markSentToBiller(
        request.paymentId,
      );
        } catch (error: unknown) {
      const paymentRows: PaymentStatusRow[] =
        await this.dataSource.query(
          `
          SELECT status
          FROM payments
          WHERE id = $1
          `,
          [request.paymentId],
        );

      const currentStatus = paymentRows[0]?.status;

      if (currentStatus === 'Unknown') {
        // Unknown payments must be reconciled, never resubmitted.
        await this.dataSource.query(
          `
          UPDATE biller_submission_jobs
          SET status = 'UNKNOWN',
              updated_at = NOW()
          WHERE payment_id = $1
            AND status = 'SUBMITTING'
          `,
          [request.paymentId],
        );
      } else if (currentStatus === 'FundsHeld') {
        // Safe to retry because the biller has not been contacted.
        await this.dataSource.query(
          `
          UPDATE biller_submission_jobs
          SET status = 'QUEUED',
              attempt_count = GREATEST(attempt_count - 1, 0),
              submitted_at = NULL,
              updated_at = NOW()
          WHERE payment_id = $1
            AND status = 'SUBMITTING'
          `,
          [request.paymentId],
        );
      }

      throw error;
    }

    // 6. Send the payment to the biller.
    let result: BillerSubmissionResult;

    try {
      result = await this.submitWithTimeout(
        adapter,
        request,
      );
    } catch (error: unknown) {
      const reason =
        error instanceof Error
          ? error.message
          : 'Biller communication failed';

      // A communication error does not prove failure.
      // Funds must remain held until the result is known.
      await this.paymentStatusService.markUnknown(
        request.paymentId,
        reason,
      );

      await this.updateJob(
        request.paymentId,
        'UNKNOWN',
        undefined,
        reason,
      );

      return {
        paymentId: request.paymentId,
        status: 'Unknown',
        providerStatus: 'UNKNOWN',
        message:
          'Payment is being processed. Your funds remain held.',
      };
    }

    // 7. Process the provider's response.
    switch (result.status) {
      case 'COMPLETED': {
        const transition =
          await this.paymentStatusService.completePayment(
            request.paymentId,
            result.billerReference,
            result.response,
          );

        await this.updateJob(
          request.paymentId,
          'COMPLETED',
          result,
        );

        return {
          ...transition,
          providerStatus: 'COMPLETED',
          billerReference: result.billerReference,
        };
      }

      case 'FAILED': {
        const reason =
          result.message || 'Biller rejected the payment';

        const transition =
          await this.paymentStatusService.failPayment(
            request.paymentId,
            reason,
            result.response,
            result.billerReference,
          );

        await this.updateJob(
          request.paymentId,
          'FAILED',
          result,
          reason,
        );

        return {
          ...transition,
          providerStatus: 'FAILED',
          reason,
        };
      }

      case 'PENDING': {
        // TopUpNet accepted the request but has not
        // confirmed the final result yet.
        await this.updateJob(
          request.paymentId,
          'PENDING',
          result,
        );

        return {
          paymentId: request.paymentId,
          status: 'SentToBiller',
          providerStatus: 'PENDING',
          message:
            result.message ||
            'Payment accepted. Waiting for biller confirmation.',
        };
      }

      case 'UNKNOWN': {
        const reason =
          result.message || 'Biller could not confirm payment';

        await this.paymentStatusService.markUnknown(
          request.paymentId,
          reason,
        );

        await this.updateJob(
          request.paymentId,
          'UNKNOWN',
          result,
          reason,
        );

        return {
          paymentId: request.paymentId,
          status: 'Unknown',
          providerStatus: 'UNKNOWN',
          message: reason,
        };
      }
    }
  }

  // Apply the live-biller timeout.
  private async submitWithTimeout(
    adapter: BillerAdapter,
    request: BillerPaymentRequest,
  ): Promise<BillerSubmissionResult> {
    let timer: ReturnType<typeof setTimeout> | undefined;

    const timeoutPromise = new Promise<never>(
      (_, reject) => {
        timer = setTimeout(() => {
          reject(
            new Error(
              `Biller request timed out after ${this.timeoutMs / 1000} seconds`,
            ),
          );
        }, this.timeoutMs);
      },
    );

    try {
      return await Promise.race([
        adapter.submitPayment(request),
        timeoutPromise,
      ]);
    } finally {
      if (timer) {
        clearTimeout(timer);
      }
    }
  }

  // Persist the provider response and submission status.
  private async updateJob(
    paymentId: string,
    status: string,
    result?: BillerSubmissionResult,
    lastError?: string,
  ): Promise<void> {
    const providerResponse = result?.response
      ? JSON.stringify(result.response)
      : null;

    await this.dataSource.query(
      `
      UPDATE biller_submission_jobs
      SET status = $2::varchar,
          provider_reference = COALESCE(
            $3,
            provider_reference
          ),
          last_error = $4,
          provider_response = COALESCE(
            $5::jsonb,
            provider_response
          ),
          completed_at = CASE
            WHEN $2::varchar IN ('COMPLETED', 'FAILED')
            THEN NOW()
            ELSE completed_at
          END,
          updated_at = NOW()
      WHERE payment_id = $1
        -- A callback may already have settled the job.
        AND status NOT IN ('COMPLETED', 'FAILED')
      `,
      [
        paymentId,
        status,
        result?.billerReference ?? null,
        lastError ?? null,
        providerResponse,
      ],
    );
  }
}
