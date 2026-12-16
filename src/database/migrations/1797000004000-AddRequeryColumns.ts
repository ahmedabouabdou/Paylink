import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddRequeryColumns1797000004000 implements MigrationInterface {
    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`
      ALTER TABLE biller_submission_jobs
        ADD COLUMN requery_count INTEGER NOT NULL DEFAULT 0,
        ADD COLUMN next_requery_at TIMESTAMPTZ;
    `);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`
      ALTER TABLE biller_submission_jobs
        DROP COLUMN IF EXISTS requery_count,
        DROP COLUMN IF EXISTS next_requery_at;
    `);
    }
}