
import {
  Injectable,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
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

export interface DifferenceRow {
  id: string;
  difference_type: string;
  description: string | null;
  payment_id: string | null;
  settlement_line_id: string | null;
}

@Injectable()
export class ReconciliationService {
  constructor(private readonly dataSource: DataSource) {}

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
            amount, status, raw_data
          )
          VALUES ($1, $2, $3, 'RECEIVED', $4::jsonb)
          `,
          [
            file.id,
            line.externalReference,
            line.amount.toFixed(2),
            JSON.stringify(
              line.rawData ?? {
                externalReference: line.externalReference,
                amount: line.amount,
              },
            ),
          ],
        );
      }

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

  async processReceivedSettlements() {
    return this.dataSource.transaction(async (manager) => {
      const files: SettlementFileRow[] =
        await manager.query(
          `
          SELECT id, biller_id, file_name, file_date, status
          FROM settlement_files
          WHERE status = 'RECEIVED'
          ORDER BY file_date ASC, uploaded_at ASC
          FOR UPDATE SKIP LOCKED
          `,
        );

      const results = [];

      for (const file of files) {
        results.push(await this.processFile(manager, file));
      }

      return {
        processedFiles: results.length,
        results,
      };
    });
  }

  async processSettlementFile(settlementFileId: string) {
    return this.dataSource.transaction(async (manager) => {
      const files: SettlementFileRow[] =
        await manager.query(
          `
          SELECT id, biller_id, file_name, file_date, status
          FROM settlement_files
          WHERE id = $1
          FOR UPDATE
          `,
          [settlementFileId],
        );

      if (files.length === 0) {
        throw new NotFoundException('Settlement file was not found');
      }

      if (files[0].status !== 'RECEIVED') {
        throw new BadRequestException(
          `Settlement file cannot be processed: ${files[0].status}`,
        );
      }

      return this.processFile(manager, files[0]);
    });
  }

  private async processFile(
    manager: EntityManager,
    file: SettlementFileRow,
  ) {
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
        SELECT id, external_reference, amount::text AS amount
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
            AND biller_reference = $2
          LIMIT 1
          `,
          [file.biller_id, line.external_reference],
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
          AND p.completed_at >= $2::date
          AND p.completed_at < ($2::date + INTERVAL '1 day')
          AND NOT EXISTS (
            SELECT 1
            FROM settlement_lines sl
            WHERE sl.settlement_file_id = $3
              AND sl.external_reference = p.biller_reference
          )
        `,
        [file.biller_id, file.file_date, file.id],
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

    const differences: DifferenceRow[] =
      await manager.query(
        `
        SELECT id, difference_type, description,
               payment_id, settlement_line_id
        FROM reconciliation_differences
        WHERE report_id = $1
        ORDER BY created_at ASC
        `,
        [reportId],
      );

    return {
      settlementFileId: file.id,
      reportId,
      fileName: file.file_name,
      fileDate: file.file_date,
      totalRecords: lines.length,
      matchedRecords,
      differenceCount,
      status: 'COMPLETED',
      differences,
    };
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
