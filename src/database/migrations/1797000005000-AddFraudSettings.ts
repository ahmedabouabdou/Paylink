import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddFraudSettings1797000005000 implements MigrationInterface {
    async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`
      INSERT INTO config_settings (setting_key, setting_value) VALUES
        ('payment.min_amount', '5.00'),
        ('payment.max_amount', '10000.00'),
        ('daily_limit.basic', '5000.00'),
        ('daily_limit.verified', '30000.00'),
        ('velocity.max_payments', '5'),
        ('velocity.window_seconds', '60'),
        ('velocity.block_minutes', '10')
      ON CONFLICT (setting_key) DO NOTHING
    `);
    }

    async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`
      DELETE FROM config_settings
      WHERE setting_key LIKE 'payment.%'
         OR setting_key LIKE 'daily_limit.%'
         OR setting_key LIKE 'velocity.%'
    `);
    }
}