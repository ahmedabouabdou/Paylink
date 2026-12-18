
import {
  Injectable,
  Logger,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { returningRows } from '../database/returning-rows';
import { recordEvent } from '../outbox/events';
import { REQUERY_SCHEDULE_MINUTES } from '../payment/requery-schedule';
import { PaymentStatusService } from '../payment/payment-status.service';
import { CreateSettlementDto } from './dto/create-settlement.dto';

interface SettlementFileRow {
  id: string;
  biller_id: string;
  file_name: string;
  file_date: string;
  status: string;
}

interface SettlementLineRow {
  id: string;
  external_reference: string;
  payment_reference: string | null;
  amount: string;
}

interface PaymentMatchRow {
  id: string;
  status: string;
  bill_amount: string;
}

interface MissingPaymentRow {
  id: string;
  biller_reference: string;
}

@Injectable()
export class ReconciliationService {
  private readonly logger = new Logger(ReconciliationService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly paymentStatusService: PaymentStatusService,
  ) {}

  async importSettlement(dto: CreateSettlementDto) {
    if (!dto.lines || dto.lines.length === 0) {
      throw new BadRequestException(
        'The settlement file must contain at least one line',
      );
    }

    const references = dto.lines.map(
      (line) => line.externalReference,
    );

    if (new Set(references).size !== references.length) {
      throw new BadRequestException(
        'Settlement file contains duplicate external references',
      );
    }

    return this.dataSource.transaction(async (manager) => {
      const billers = await manager.query(
        `
        SELECT id FROM billers
        WHERE id = $1 AND active = TRUE
        FOR SHARE
        `,
        [dto.billerId],
      );

      if (billers.length === 0) {
        throw new NotFoundException('Active biller was not found');
      }

      const files: SettlementFileRow[] =
        await manager.query(
          `
          INSERT INTO settlement_files (
            biller_id, file_name, file_date, status
          )
          VALUES ($1, $2, $3, 'RECEIVED')
          RETURNING id, biller_id, file_name, file_date, status
          `,
          [dto.billerId, dto.fileName, dto.fileDate],
        );

      const file = files[0];

      for (const line of dto.lines) {
        await manager.query(
          `
          INSERT INTO settlement_lines (
            settlement_file_id, external_reference,
            payment_reference, amount, status, raw_data
          )
          VALUES ($1, $2, $3, $4, 'RECEIVED', $5::jsonb)
          `,
          [
            file.id,
            line.externalReference,
            line.paymentReference ?? null,
            line.amount,
            JSON.stringify(
              line.rawData ?? {
                externalReference: line.externalReference,
                amount: line.amount,
              },
            ),
          ],
        );
      }

      // The worker reconciles the file as soon as it receives this event.
      await recordEvent(
        manager,
        'SETTLEMENT_RECEIVED',
        'SETTLEMENT_FILE',
        file.id,
        { settlementFileId: file.id },
      );

      return {
        message: 'Settlement file received and queued',
        settlementFileId: file.id,
        fileName: file.file_name,
        fileDate: file.file_date,
        totalRecords: dto.lines.length,
        status: 'RECEIVED',
      };
    });
  }

  /** One broken file must not stop the others. */
  async processReceivedSettlements() {
    const files: { id: string }[] = await this.dataSource.query(
      `
      SELECT id FROM settlement_files
      WHERE status = 'RECEIVED'
      ORDER BY file_date ASC, uploaded_at ASC
      `,
    );

    const results = [];

    for (const file of files) {
      try {
        results.push(await this.processSettlementFile(file.id));
      } catch (error: unknown) {
        this.logger.error(
          `Settlement file ${file.id} was not processed: ${String(error)}`,
        );
      }
    }

    return { processedFiles: results.length, results };
  }

  /** Safe to repeat: a processed file returns its existing report. */
  async processSettlementFile(settlementFileId: string) {
    await this.settleUnknownPayments(settlementFileId);

    const reportId = await this.dataSource.transaction(async (manager) => {
      const files: SettlementFileRow[] = await manager.query(
        `
        SELECT id, biller_id, file_name, file_date::text AS file_date, status
        FROM settlement_files
        WHERE id = $1
        FOR UPDATE
        `,
        [settlementFileId],
      );

      if (files.length === 0) {
        throw new NotFoundException('Settlement file was not found');
      }

      if (files[0].status === 'RECEIVED') {
        return this.processFile(manager, files[0]);
      }

      const reports: { id: string }[] = await manager.query(
        `SELECT id FROM reconciliation_reports WHERE settlement_file_id = $1`,
        [settlementFileId],
      );

      if (reports.length === 0) {
        throw new BadRequestException(
          `Settlement file cannot be processed: ${files[0].status}`,
        );
      }

      return reports[0].id;
    });

    return this.getReport(reportId);
  }

  /**
   * The settlement file is the biller's final word on an Unknown payment.
   * Listed with the same amount: the biller was paid, so complete it.
   * Not listed: the biller never received it, so fail and refund it. That
   * needs certainty, so the business day must be over, every re-query used,
   * and the payment not so late that it may be in the next file.
   */
  private async settleUnknownPayments(settlementFileId: string) {
    const payments: {
      id: string;
      external_reference: string | null;
    }[] = await this.dataSource.query(
      `
      SELECT p.id, sl.external_reference
      FROM settlement_files sf
      INNER JOIN payments p
        ON p.biller_id = sf.biller_id AND p.status = 'Unknown'
      INNER JOIN biller_submission_jobs j ON j.payment_id = p.id
      LEFT JOIN settlement_lines sl
        ON sl.settlement_file_id = sf.id
        AND (sl.payment_reference = p.reference
          OR sl.external_reference = p.biller_reference)
      CROSS JOIN LATERAL (
        SELECT
          sf.file_date::timestamp AT TIME ZONE 'Africa/Cairo' AS starts,
          (sf.file_date + 1)::timestamp AT TIME ZONE 'Africa/Cairo' AS ends
      ) AS business_day
      WHERE sf.id = $1
        AND sf.status = 'RECEIVED'
        AND (
          (sl.id IS NOT NULL AND sl.amount = p.bill_amount)
          OR (
            sl.id IS NULL
            AND business_day.ends <= NOW()
            AND j.requery_count >= $2
            AND p.created_at >= business_day.starts
            AND p.created_at < business_day.ends - INTERVAL '15 minutes'
          )
        )
      `,
      [settlementFileId, REQUERY_SCHEDULE_MINUTES.length],
    );

    for (const payment of payments) {
      const response = { source: 'SETTLEMENT_FILE', settlementFileId };

      if (payment.external_reference) {
        await this.paymentStatusService.completePayment(
          payment.id,
          payment.external_reference,
          response,
        );
      } else {
        await this.paymentStatusService.failPayment(
          payment.id,
          'The biller did not receive the payment',
          response,
        );
      }

      await this.dataSource.query(
        `
        UPDATE biller_submission_jobs
        SET status = $2, completed_at = NOW(), updated_at = NOW()
        WHERE payment_id = $1
        `,
        [payment.id, payment.external_reference ? 'COMPLETED' : 'FAILED'],
      );
    }
  }

  private async processFile(
    manager: EntityManager,
    file: SettlementFileRow,
  ): Promise<string> {
    await manager.query(
      `
      UPDATE settlement_files
      SET status = 'PROCESSING'
      WHERE id = $1
      `,
      [file.id],
    );

    const lines: SettlementLineRow[] =
      await manager.query(
        `
        SELECT id, external_reference, payment_reference, amount::text AS amount
        FROM settlement_lines
        WHERE settlement_file_id = $1
        ORDER BY created_at ASC
        `,
        [file.id],
      );

    const reports: { id: string }[] =
      await manager.query(
        `
        INSERT INTO reconciliation_reports (
          biller_id, settlement_file_id, report_date,
          total_records, matched_records, difference_count, status
        )
        VALUES ($1, $2, $3, $4, 0, 0, 'PROCESSING')
        RETURNING id
        `,
        [file.biller_id, file.id, file.file_date, lines.length],
      );

    const reportId = reports[0].id;
    let matchedRecords = 0;
    let differenceCount = 0;

    for (const line of lines) {
      const payments: PaymentMatchRow[] =
        await manager.query(
          `
          SELECT id, status, bill_amount::text AS bill_amount
          FROM payments
          WHERE biller_id = $1
            AND (biller_reference = $2 OR reference = $3)
          LIMIT 1
          `,
          [file.biller_id, line.external_reference, line.payment_reference],
        );

      if (payments.length === 0) {
        await this.recordDifference(
          manager, reportId, null, line.id,
          'UNMATCHED_SETTLEMENT',
          `No payment found for reference ${line.external_reference}`,
        );

        await manager.query(
          `UPDATE settlement_lines SET status = 'UNMATCHED' WHERE id = $1`,
          [line.id],
        );

        differenceCount++;
        continue;
      }

      const payment = payments[0];

      if (payment.status !== 'Completed') {
        await this.recordDifference(
          manager, reportId, payment.id, line.id,
          'PAYMENT_NOT_COMPLETED',
          `Payment status is ${payment.status}, not Completed`,
        );

        await manager.query(
          `
          UPDATE settlement_lines
          SET status = 'PAYMENT_NOT_COMPLETED',
              matched_payment_id = $2
          WHERE id = $1
          `,
          [line.id, payment.id],
        );

        differenceCount++;
        continue;
      }

      const amountResult = await manager.query(
        `
        SELECT ROUND($1::numeric, 2) = ROUND($2::numeric, 2)
          AS matches
        `,
        [line.amount, payment.bill_amount],
      );

      if (!amountResult[0].matches) {
        await this.recordDifference(
          manager, reportId, payment.id, line.id,
          'AMOUNT_MISMATCH',
          `Settlement amount ${line.amount} does not match bill amount ${payment.bill_amount}`,
        );

        await manager.query(
          `
          UPDATE settlement_lines
          SET status = 'AMOUNT_MISMATCH',
              matched_payment_id = $2
          WHERE id = $1
          `,
          [line.id, payment.id],
        );

        differenceCount++;
        continue;
      }

      await manager.query(
        `
        UPDATE settlement_lines
        SET status = 'MATCHED', matched_payment_id = $2
        WHERE id = $1
        `,
        [line.id, payment.id],
      );

      matchedRecords++;
    }

    const missingPayments: MissingPaymentRow[] =
      await manager.query(
        `
        SELECT p.id, p.biller_reference
        FROM payments p
        WHERE p.biller_id = $1
          AND p.status = 'Completed'
          AND p.biller_reference IS NOT NULL
          AND p.completed_at >= $2::date::timestamp AT TIME ZONE 'Africa/Cairo'
          AND p.completed_at < ($2::date + 1)::timestamp AT TIME ZONE 'Africa/Cairo'
          -- An earlier file may already have settled it.
          AND NOT EXISTS (
            SELECT 1
            FROM settlement_lines sl
            WHERE sl.matched_payment_id = p.id
          )
        `,
        [file.biller_id, file.file_date],
      );

    for (const payment of missingPayments) {
      await this.recordDifference(
        manager, reportId, payment.id, null,
        'PAYMENT_NOT_IN_SETTLEMENT',
        `Completed payment ${payment.id} is missing from the settlement file`,
      );

      differenceCount++;
    }

    await manager.query(
      `
      UPDATE reconciliation_reports
      SET matched_records = $2,
          difference_count = $3,
          status = 'COMPLETED'
      WHERE id = $1
      `,
      [reportId, matchedRecords, differenceCount],
    );

    await manager.query(
      `
      UPDATE settlement_files
      SET status = 'PROCESSED', processed_at = NOW()
      WHERE id = $1
      `,
      [file.id],
    );

    return reportId;
  }

  async listReports(settlementFileId?: string) {
    return this.dataSource.query(
      `
      SELECT
        r.id,
        r.settlement_file_id AS "settlementFileId",
        b.name AS biller,
        r.report_date::text AS "reportDate",
        r.total_records AS "totalRecords",
        r.matched_records AS "matchedRecords",
        r.difference_count AS "differenceCount",
        r.status,
        r.created_at AS "createdAt"
      FROM reconciliation_reports r
      INNER JOIN billers b ON b.id = r.biller_id
      WHERE $1::uuid IS NULL OR r.settlement_file_id = $1
      ORDER BY r.created_at DESC
      LIMIT 100
      `,
      [settlementFileId ?? null],
    );
  }

  async getReport(reportId: string) {
    const reports = await this.dataSource.query(
      `
      SELECT
        r.id,
        r.settlement_file_id AS "settlementFileId",
        f.file_name AS "fileName",
        r.report_date::text AS "reportDate",
        r.total_records AS "totalRecords",
        r.matched_records AS "matchedRecords",
        r.difference_count AS "differenceCount",
        r.status
      FROM reconciliation_reports r
      INNER JOIN settlement_files f ON f.id = r.settlement_file_id
      WHERE r.id = $1
      `,
      [reportId],
    );

    if (reports.length === 0) {
      throw new NotFoundException('Reconciliation report was not found');
    }

    const differences = await this.dataSource.query(
      `
      SELECT
        d.id,
        d.difference_type AS type,
        d.description,
        d.payment_id AS "paymentId",
        p.reference AS "paymentReference",
        l.external_reference AS "externalReference",
        d.status
      FROM reconciliation_differences d
      LEFT JOIN payments p ON p.id = d.payment_id
      LEFT JOIN settlement_lines l ON l.id = d.settlement_line_id
      WHERE d.report_id = $1
      ORDER BY d.created_at ASC, d.id
      `,
      [reportId],
    );

    return { ...reports[0], differences };
  }

  async reviewDifference(id: string, actorId: string, reason: string) {
    return this.dataSource.transaction(async (manager) => {
      const rows = returningRows<{ id: string; status: string }>(
        await manager.query(
          `
          UPDATE reconciliation_differences
          SET status = 'REVIEWED', reviewed_by = $2, reviewed_at = NOW()
          WHERE id = $1 AND status = 'OPEN'
          RETURNING id, status
          `,
          [id, actorId],
        ),
      );

      if (rows.length === 0) {
        throw new NotFoundException('Open difference was not found');
      }

      await manager.query(
        `
        INSERT INTO audit_log (
          actor_account_id, action, entity_type, entity_id, reason
        )
        VALUES (
          $1, 'RECONCILIATION_DIFFERENCE_REVIEWED',
          'RECONCILIATION_DIFFERENCE', $2, $3
        )
        `,
        [actorId, id, reason],
      );

      return rows[0];
    });
  }

  private async recordDifference(
    manager: EntityManager,
    reportId: string,
    paymentId: string | null,
    settlementLineId: string | null,
    differenceType: string,
    description: string,
  ): Promise<void> {
    await manager.query(
      `
      INSERT INTO reconciliation_differences (
        report_id, payment_id, settlement_line_id,
        difference_type, description, status
      )
      VALUES ($1, $2, $3, $4, $5, 'OPEN')
      `,
      [reportId, paymentId, settlementLineId, differenceType, description],
    );
  }
}
