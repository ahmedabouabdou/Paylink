
import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateBillerSubmissionJobs1797000003000
  implements MigrationInterface
{
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE biller_submission_jobs (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

        payment_id UUID NOT NULL UNIQUE,

        provider_code VARCHAR(30) NOT NULL,

        status VARCHAR(20) NOT NULL DEFAULT 'QUEUED',

        attempt_count INTEGER NOT NULL DEFAULT 0,

        next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

        locked_until TIMESTAMPTZ,

        provider_reference VARCHAR(120),

        last_error TEXT,

        provider_response JSONB,

        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

        submitted_at TIMESTAMPTZ,

        completed_at TIMESTAMPTZ,

        CONSTRAINT fk_submission_job_payment
          FOREIGN KEY (payment_id)
          REFERENCES payments(id)
          ON DELETE RESTRICT,

        CONSTRAINT chk_submission_job_provider
          CHECK (
            provider_code IN (
              'ELECTROCO',
              'AQUACO',
              'TOPUPNET',
              'NETCO'
            )
          ),

        CONSTRAINT chk_submission_job_status
          CHECK (
            status IN (
              'QUEUED',
              'SUBMITTING',
              'PENDING',
              'COMPLETED',
              'FAILED',
              'UNKNOWN'
            )
          ),

        CONSTRAINT chk_submission_job_attempts
          CHECK (attempt_count >= 0)
      );
    `);

    await queryRunner.query(`
      CREATE INDEX idx_submission_jobs_ready
      ON biller_submission_jobs (
        status,
        next_attempt_at
      );
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP TABLE IF EXISTS biller_submission_jobs;
    `);
  }
}
