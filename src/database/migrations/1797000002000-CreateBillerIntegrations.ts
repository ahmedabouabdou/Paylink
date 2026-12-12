
import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateBillerIntegrations1797000002000
  implements MigrationInterface
{
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE biller_integrations (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        biller_id UUID NOT NULL UNIQUE,
        provider_code VARCHAR(30) NOT NULL,
        active BOOLEAN NOT NULL DEFAULT FALSE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

        CONSTRAINT fk_biller_integration_biller
          FOREIGN KEY (biller_id)
          REFERENCES billers(id)
          ON DELETE RESTRICT,

        CONSTRAINT chk_biller_integration_provider
          CHECK (
            provider_code IN (
              'ELECTROCO',
              'AQUACO',
              'TOPUPNET',
              'NETCO'
            )
          )
      );
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP TABLE IF EXISTS biller_integrations;
    `);
  }
}
