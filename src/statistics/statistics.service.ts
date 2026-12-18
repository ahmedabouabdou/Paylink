import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';

const IN_DAY = (column: string) => `
  ${column} >= $1::date::timestamp AT TIME ZONE 'Africa/Cairo'
  AND ${column} < ($1::date + 1)::timestamp AT TIME ZONE 'Africa/Cairo'
`;

@Injectable()
export class StatisticsService {
  constructor(private readonly dataSource: DataSource) {}

  /** Totals of one Cairo business day, today by default (FR-28). */
  async daily(requestedDate?: string) {
    const days: { day: string }[] = await this.dataSource.query(
      `SELECT COALESCE($1::date, (NOW() AT TIME ZONE 'Africa/Cairo')::date)::text AS day`,
      [requestedDate ?? null],
    );
    const date = days[0].day;

    const [billers, totals] = await Promise.all([
      this.dataSource.query(
        `
        SELECT
          b.name AS biller,
          COUNT(*)::int AS payments,
          (COUNT(*) FILTER (WHERE p.status = 'Completed'))::int AS completed,
          (COUNT(*) FILTER (
            WHERE p.status IN ('Failed', 'Refunded')))::int AS failed,
          (COUNT(*) FILTER (WHERE p.status = 'Rejected'))::int AS rejected,
          (COUNT(*) FILTER (WHERE p.status = 'Unknown'))::int AS unknown,
          COALESCE(SUM(p.bill_amount) FILTER (
            WHERE p.status = 'Completed'), 0)::text AS "completedAmount"
        FROM payments p
        INNER JOIN billers b ON b.id = p.biller_id
        WHERE ${IN_DAY('p.created_at')}
        GROUP BY b.name
        ORDER BY b.name
        `,
        [date],
      ),
      this.dataSource.query(
        `
        SELECT
          COALESCE(SUM(amount) FILTER (
            WHERE entry_type = 'FEE_INCOME'), 0)::text AS "feesEarned",
          COALESCE(SUM(amount) FILTER (
            WHERE entry_type = 'COMMISSION' AND amount > 0), 0)::text
            AS "commissionsPaid"
        FROM ledger_entries
        WHERE ${IN_DAY('created_at')}
        `,
        [date],
      ),
    ]);

    return { date, totals: totals[0], billers };
  }

  async auditLog(entityId?: string) {
    return this.dataSource.query(
      `
      SELECT
        l.id, a.full_name AS actor, l.action,
        l.entity_type AS "entityType", l.entity_id AS "entityId",
        l.reason, l.metadata, l.created_at AS "createdAt"
      FROM audit_log l
      LEFT JOIN accounts a ON a.id = l.actor_account_id
      WHERE $1::uuid IS NULL OR l.entity_id = $1
      ORDER BY l.created_at DESC
      LIMIT 100
      `,
      [entityId ?? null],
    );
  }
}
