import {
    ConflictException,
    Injectable,
    Logger,
    NotFoundException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';

import { PaymentStatusService } from './payment-status.service';
import { TopUpNetCallbackDto } from './dto/topupnet-callback.dto';

type PaymentLookupRow = {
    id: string;
    biller_id: string;
};

@Injectable()
export class TopUpNetCallbackService {
    private readonly logger = new Logger(TopUpNetCallbackService.name);

    constructor(
        private readonly dataSource: DataSource,
        private readonly paymentStatusService: PaymentStatusService,
    ) { }

    async handle(dto: TopUpNetCallbackDto) {
        // 1. Find the payment by its PayLink reference.
        const payments: PaymentLookupRow[] = await this.dataSource.query(
            `
      SELECT p.id, p.biller_id
      FROM payments p
      INNER JOIN biller_submission_jobs j ON j.payment_id = p.id
      WHERE p.reference = $1 AND j.provider_code = 'TOPUPNET'
      `,
            [dto.paymentReference],
        );

        if (payments.length === 0) {
            throw new NotFoundException('Payment was not found for this callback');
        }

        const payment = payments[0];

        // 2. Store the callback. The unique index on
        //    (biller_id, external_event_id) rejects exact duplicates.
        const eventId = `${dto.reference}:${dto.status}`;

        const inserted: { id: string }[] = await this.dataSource.query(
            `
      INSERT INTO biller_callbacks (biller_id, payment_id, external_event_id, payload)
      VALUES ($1, $2, $3, $4::jsonb)
      ON CONFLICT (biller_id, external_event_id)
        WHERE external_event_id IS NOT NULL
      DO NOTHING
      RETURNING id
      `,
            [payment.biller_id, payment.id, eventId, JSON.stringify(dto)],
        );

        if (inserted.length === 0) {
            this.logger.warn(
                `Duplicate TopUpNet callback ignored: event=${eventId} payment=${payment.id}`,
            );
            return { received: true, duplicate: true, paymentId: payment.id };
        }

        const callbackId = inserted[0].id;
        const response = {
            provider: 'TOPUPNET',
            viaCallback: true,
            reference: dto.reference,
            status: dto.status,
        };

        // 3. Apply the result through the normal payment state machine.
        try {
            if (dto.status === 'SUCCESS') {
                await this.paymentStatusService.completePayment(
                    payment.id,
                    dto.reference,
                    response,
                );
            } else {
                await this.paymentStatusService.failPayment(
                    payment.id,
                    'TopUpNet reported that the top-up failed',
                    response,
                    dto.reference,
                );
            }
        } catch (error: unknown) {
            if (error instanceof ConflictException) {
                // Late or contradictory callback: the payment is already final.
                this.logger.warn(
                    `TopUpNet callback ${eventId} ignored: ${error.message}`,
                );
                await this.markProcessed(callbackId);
                return {
                    received: true,
                    ignored: true,
                    reason: error.message,
                    paymentId: payment.id,
                };
            }

            // Real error: remove the row so TopUpNet's retry is processed.
            await this.dataSource.query(
                `DELETE FROM biller_callbacks WHERE id = $1`,
                [callbackId],
            );
            throw error;
        }

        // 4. Keep the submission job in sync, then mark the callback done.
        await this.dataSource.query(
            `
      UPDATE biller_submission_jobs
      SET status = $2,
          provider_reference = COALESCE($3, provider_reference),
          completed_at = NOW(),
          updated_at = NOW()
      WHERE payment_id = $1
      `,
            [
                payment.id,
                dto.status === 'SUCCESS' ? 'COMPLETED' : 'FAILED',
                dto.reference,
            ],
        );

        await this.markProcessed(callbackId);

        return { received: true, processed: true, paymentId: payment.id };
    }

    private async markProcessed(callbackId: string): Promise<void> {
        await this.dataSource.query(
            `UPDATE biller_callbacks SET processed = TRUE, processed_at = NOW() WHERE id = $1`,
            [callbackId],
        );
    }
}