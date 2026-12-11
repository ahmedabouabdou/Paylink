
import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddAccountCredentials1797000001000
    implements MigrationInterface {

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`
      ALTER TABLE accounts
      ADD COLUMN password_hash VARCHAR(255) NOT NULL;
    `);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`
      ALTER TABLE accounts
      DROP COLUMN password_hash;
    `);
    }
}
