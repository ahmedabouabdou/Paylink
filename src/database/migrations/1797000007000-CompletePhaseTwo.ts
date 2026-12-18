import { MigrationInterface, QueryRunner } from 'typeorm';

type SeedBiller = {
  code: string;
  name: string;
  category: string;
  service: string;
  field: [name: string, label: string, pattern: string];
  provider: string | null;
  fee: string;
};

// Catalogue and fee rules from section 2.6 of the brief.
const CATALOGUE: SeedBiller[] = [
  {
    code: 'ELECTROCO',
    name: 'ElectroCo',
    category: 'ELECTRICITY',
    service: 'Electricity bill',
    field: ['meterNumber', 'Meter number', '^[0-9]{6,14}$'],
    provider: 'ELECTROCO',
    fee: `'FIXED', 2.50, NULL, NULL, NULL, NULL, NULL`,
  },
  {
    code: 'AQUACO',
    name: 'AquaCo',
    category: 'WATER',
    service: 'Water bill',
    field: ['meterNumber', 'Meter number', '^[0-9]{6,14}$'],
    provider: 'AQUACO',
    fee: `'FIXED', 2.50, NULL, NULL, NULL, NULL, NULL`,
  },
  {
    code: 'TOPUPNET',
    name: 'TopUpNet',
    category: 'MOBILE',
    service: 'Mobile top-up',
    field: ['phoneNumber', 'Mobile number', '^[+]?[0-9]{10,14}$'],
    provider: 'TOPUPNET',
    fee: `'PERCENTAGE', NULL, 1.5, 1.00, NULL, NULL, NULL`,
  },
  {
    // NetCo's batch integration is optional, so the biller starts disabled.
    code: 'NETCO',
    name: 'NetCo',
    category: 'INTERNET',
    service: 'Internet bill',
    field: ['accountNumber', 'Account number', '^[0-9]{6,14}$'],
    provider: null,
    fee: `'TIERED', NULL, NULL, NULL, 200.00, 2.00, 4.00`,
  },
];

export class CompletePhaseTwo1797000007000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    // PayLink's own wallet. '!' is not a bcrypt hash, so nobody can log in.
    await queryRunner.query(`
      WITH platform AS (
        INSERT INTO accounts (full_name, phone, role, password_hash)
        SELECT 'PayLink Platform', 'PLATFORM', 'PLATFORM', '!'
        WHERE NOT EXISTS (SELECT 1 FROM accounts WHERE role = 'PLATFORM')
        RETURNING id
      )
      INSERT INTO wallets (account_id) SELECT id FROM platform
    `);

    // Every payment looks this account up, and there must be exactly one.
    await queryRunner.query(`
      CREATE UNIQUE INDEX uq_platform_account
      ON accounts (role) WHERE role = 'PLATFORM'
    `);

    await queryRunner.query(`
      INSERT INTO config_settings (setting_key, setting_value)
      VALUES ('commission.rate_percent', '40')
      ON CONFLICT (setting_key) DO NOTHING
    `);

    // The registered adapters decide which providers exist (hard case 8).
    await queryRunner.query(`
      ALTER TABLE biller_integrations
        DROP CONSTRAINT IF EXISTS chk_biller_integration_provider;
      ALTER TABLE biller_submission_jobs
        DROP CONSTRAINT IF EXISTS chk_submission_job_provider;
    `);

    // An event that is delivered twice must not notify the customer twice.
    await queryRunner.query(`
      CREATE UNIQUE INDEX uq_notification_payment_template
      ON notifications (payment_id, channel, template_key)
      WHERE payment_id IS NOT NULL
    `);

    await queryRunner.query(`
      CREATE UNIQUE INDEX uq_refund_request_open
      ON refund_requests (payment_id)
      WHERE status <> 'REJECTED'
    `);

    // PayLink's own reference, echoed by the biller. It identifies payments
    // that timed out before the biller's reference was known.
    await queryRunner.query(`
      ALTER TABLE settlement_lines
        ADD COLUMN payment_reference VARCHAR(50),
        -- 'PAYMENT_NOT_COMPLETED' does not fit in the original 20 characters.
        ALTER COLUMN status TYPE VARCHAR(40)
    `);

    await queryRunner.query(`
      CREATE INDEX idx_payments_biller_reference
      ON payments (biller_id, biller_reference);
      CREATE INDEX idx_ledger_payment ON ledger_entries (payment_id);
      CREATE INDEX idx_payments_customer_created
      ON payments (customer_account_id, created_at);
    `);

    // NOW() is the same for a whole transaction, so steps written together had
    // equal times and came back in a random order.
    await queryRunner.query(`
      ALTER TABLE payment_status_history
        ALTER COLUMN created_at SET DEFAULT clock_timestamp();
      ALTER TABLE audit_log
        ALTER COLUMN created_at SET DEFAULT clock_timestamp();
    `);

    for (const item of CATALOGUE) {
      await this.seed(queryRunner, item);
    }
  }

  private async seed(
    queryRunner: QueryRunner,
    item: SeedBiller,
  ): Promise<void> {
    const billers = await queryRunner.query(
      `
      INSERT INTO billers (code, name, category, active)
      VALUES ($1, $2, $3, $4)
      ON CONFLICT (code) DO NOTHING
      RETURNING id
      `,
      [item.code, item.name, item.category, item.provider !== null],
    );

    // A biller that an administrator already created is left untouched.
    if (billers.length === 0) {
      return;
    }

    const billerId = billers[0].id;
    const services = await queryRunner.query(
      `INSERT INTO biller_services (biller_id, name) VALUES ($1, $2) RETURNING id`,
      [billerId, item.service],
    );
    const serviceId = services[0].id;

    await queryRunner.query(
      `INSERT INTO input_fields (service_id, name, label, pattern) VALUES ($1, $2, $3, $4)`,
      [serviceId, ...item.field],
    );
    await queryRunner.query(
      `
      INSERT INTO fee_rules (
        service_id, strategy, fixed_amount, rate, min_fee,
        tier_threshold, low_fee, high_fee
      )
      VALUES ($1, ${item.fee})
      `,
      [serviceId],
    );

    if (item.provider) {
      await queryRunner.query(
        `INSERT INTO biller_integrations (biller_id, provider_code, active) VALUES ($1, $2, TRUE)`,
        [billerId, item.provider],
      );
    }
  }

  // Seeded billers and the platform wallet stay: payments may refer to them.
  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE audit_log ALTER COLUMN created_at SET DEFAULT NOW();
      ALTER TABLE payment_status_history
        ALTER COLUMN created_at SET DEFAULT NOW();
      DROP INDEX IF EXISTS uq_platform_account;
      DROP INDEX IF EXISTS idx_payments_customer_created;
      DROP INDEX IF EXISTS idx_ledger_payment;
      DROP INDEX IF EXISTS idx_payments_biller_reference;
      ALTER TABLE settlement_lines DROP COLUMN IF EXISTS payment_reference;
      DROP INDEX IF EXISTS uq_refund_request_open;
      DROP INDEX IF EXISTS uq_notification_payment_template;
      ALTER TABLE biller_submission_jobs
        ADD CONSTRAINT chk_submission_job_provider CHECK (
          provider_code IN ('ELECTROCO', 'AQUACO', 'TOPUPNET', 'NETCO')
        ) NOT VALID;
      ALTER TABLE biller_integrations
        ADD CONSTRAINT chk_biller_integration_provider CHECK (
          provider_code IN ('ELECTROCO', 'AQUACO', 'TOPUPNET', 'NETCO')
        ) NOT VALID;
      DELETE FROM config_settings WHERE setting_key = 'commission.rate_percent';
    `);
  }
}
