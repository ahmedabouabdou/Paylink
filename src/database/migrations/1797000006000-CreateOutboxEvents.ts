import { MigrationInterface, QueryRunner } from "typeorm";

export class CreateOutboxEvents1797000006000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE outbox_events (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

        event_type VARCHAR(100) NOT NULL,

        aggregate_type VARCHAR(50) NOT NULL,

        aggregate_id UUID NOT NULL,

        payload JSONB NOT NULL,

        status VARCHAR(20) NOT NULL DEFAULT 'PENDING'
          CHECK (status IN ('PENDING', 'PUBLISHED', 'FAILED')),

        attempts INTEGER NOT NULL DEFAULT 0,

        next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

        last_error TEXT,

        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

        published_at TIMESTAMPTZ,

        CONSTRAINT chk_outbox_attempts CHECK (attempts >= 0)
      );
    `);

    await queryRunner.query(`
      CREATE INDEX idx_outbox_events_pending
      ON outbox_events (status, next_attempt_at, created_at);
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP TABLE IF EXISTS outbox_events;
    `);
  }
}
