
import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreatePayLinkDatabase1797000000000
    implements MigrationInterface {

    public async up(queryRunner: QueryRunner): Promise<void> {

        // Enable UUID generation
        await queryRunner.query(`
      CREATE EXTENSION IF NOT EXISTS pgcrypto;
    `);

        // ==================================================
        // 1. ACCOUNTS
        // ==================================================
        await queryRunner.query(`
      CREATE TABLE accounts (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        full_name VARCHAR(120) NOT NULL,
        phone VARCHAR(20) NOT NULL UNIQUE,
        email VARCHAR(120) UNIQUE,
        role VARCHAR(10) NOT NULL
          CHECK (role IN ('CUSTOMER', 'AGENT', 'SUPPORT', 'ADMIN', 'PLATFORM')),
        verification_level VARCHAR(10) NOT NULL DEFAULT 'BASIC'
          CHECK (verification_level IN ('BASIC', 'VERIFIED')),
        status VARCHAR(10) NOT NULL DEFAULT 'ACTIVE'
          CHECK (status IN ('ACTIVE', 'BLOCKED')),
        blocked_until TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

        // ==================================================
        // 2. WALLETS
        // ==================================================
        await queryRunner.query(`
      CREATE TABLE wallets (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        account_id UUID NOT NULL UNIQUE,
        currency CHAR(3) NOT NULL DEFAULT 'EGP',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

        CONSTRAINT fk_wallet_account
          FOREIGN KEY (account_id)
          REFERENCES accounts(id)
          ON DELETE RESTRICT
      );
    `);

        // ==================================================
        // 3. BILLERS
        // ==================================================
        await queryRunner.query(`
      CREATE TABLE billers (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        code VARCHAR(20) NOT NULL UNIQUE,
        name VARCHAR(80) NOT NULL,
        category VARCHAR(12) NOT NULL,
        active BOOLEAN NOT NULL DEFAULT TRUE
      );
    `);

        // ==================================================
        // 4. BILLER SERVICES
        // ==================================================
        await queryRunner.query(`
      CREATE TABLE biller_services (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        biller_id UUID NOT NULL,
        name VARCHAR(80) NOT NULL,
        min_amount NUMERIC(18,2) NOT NULL DEFAULT 5,
        max_amount NUMERIC(18,2) NOT NULL DEFAULT 10000,
        active BOOLEAN NOT NULL DEFAULT TRUE,

        CONSTRAINT fk_service_biller
          FOREIGN KEY (biller_id)
          REFERENCES billers(id)
          ON DELETE RESTRICT,

        CONSTRAINT chk_service_amounts
          CHECK (
            min_amount >= 0
            AND max_amount >= min_amount
          )
      );
    `);

        // ==================================================
        // 5. INPUT FIELDS
        // ==================================================
        await queryRunner.query(`
      CREATE TABLE input_fields (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        service_id UUID NOT NULL,
        name VARCHAR(40) NOT NULL,
        label VARCHAR(80) NOT NULL,
        pattern VARCHAR(120),
        required BOOLEAN NOT NULL DEFAULT TRUE,

        CONSTRAINT fk_input_service
          FOREIGN KEY (service_id)
          REFERENCES biller_services(id)
          ON DELETE RESTRICT
      );
    `);

        // ==================================================
        // 6. FEE RULES
        // ==================================================
        await queryRunner.query(`
      CREATE TABLE fee_rules (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        service_id UUID NOT NULL UNIQUE,
        strategy VARCHAR(12) NOT NULL
          CHECK (strategy IN ('FIXED', 'PERCENTAGE', 'TIERED')),
        fixed_amount NUMERIC(18,2),
        rate NUMERIC(6,4),
        min_fee NUMERIC(18,2),
        tier_threshold NUMERIC(18,2),
        low_fee NUMERIC(18,2),
        high_fee NUMERIC(18,2),

        CONSTRAINT fk_fee_service
          FOREIGN KEY (service_id)
          REFERENCES biller_services(id)
          ON DELETE RESTRICT,

        CONSTRAINT chk_fee_values CHECK (
          (fixed_amount IS NULL OR fixed_amount >= 0)
          AND (rate IS NULL OR rate >= 0)
          AND (min_fee IS NULL OR min_fee >= 0)
          AND (tier_threshold IS NULL OR tier_threshold >= 0)
          AND (low_fee IS NULL OR low_fee >= 0)
          AND (high_fee IS NULL OR high_fee >= 0)
        ),

        CONSTRAINT chk_fee_strategy CHECK (
          (strategy = 'FIXED' AND fixed_amount IS NOT NULL)
          OR
          (strategy = 'PERCENTAGE'
            AND rate IS NOT NULL AND min_fee IS NOT NULL)
          OR
          (strategy = 'TIERED'
            AND tier_threshold IS NOT NULL
            AND low_fee IS NOT NULL
            AND high_fee IS NOT NULL)
        )
      );
    `);

        // ==================================================
        // 7. PROMOTIONS
        // ==================================================
        await queryRunner.query(`
      CREATE TABLE promotions (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        biller_id UUID NOT NULL,
        start_date TIMESTAMPTZ NOT NULL,
        end_date TIMESTAMPTZ NOT NULL,
        active BOOLEAN NOT NULL DEFAULT TRUE,

        CONSTRAINT fk_promotion_biller
          FOREIGN KEY (biller_id)
          REFERENCES billers(id)
          ON DELETE RESTRICT,

        CONSTRAINT chk_promotion_dates
          CHECK (end_date > start_date)
      );
    `);

        // ==================================================
        // 8. CONFIGURATION SETTINGS
        // ==================================================
        await queryRunner.query(`
      CREATE TABLE config_settings (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        setting_key VARCHAR(100) NOT NULL UNIQUE,
        setting_value TEXT NOT NULL,
        description VARCHAR(255),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

        // ==================================================
        // 9. PAYMENTS
        // ==================================================
        await queryRunner.query(`
      CREATE TABLE payments (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        reference VARCHAR(50) NOT NULL UNIQUE,
        customer_account_id UUID NOT NULL,
        wallet_id UUID NOT NULL,
        biller_id UUID NOT NULL,
        service_id UUID NOT NULL,
        agent_account_id UUID,
        customer_input JSONB NOT NULL DEFAULT '{}'::jsonb,
        biller_reference VARCHAR(100),

        bill_amount NUMERIC(18,2) NOT NULL
          CHECK (bill_amount >= 0),
        fee_amount NUMERIC(18,2) NOT NULL DEFAULT 0
          CHECK (fee_amount >= 0),
        total_amount NUMERIC(18,2) NOT NULL
          CHECK (total_amount > 0),

        status VARCHAR(20) NOT NULL DEFAULT 'Initiated'
          CHECK (status IN (
            'Initiated',
            'FundsHeld',
            'SentToBiller',
            'Completed',
            'Rejected',
            'Failed',
            'Unknown',
            'Refunded'
          )),

        failure_reason VARCHAR(255),
        biller_response JSONB,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        completed_at TIMESTAMPTZ,

        CONSTRAINT fk_payment_customer
          FOREIGN KEY (customer_account_id)
          REFERENCES accounts(id),

        CONSTRAINT fk_payment_wallet
          FOREIGN KEY (wallet_id)
          REFERENCES wallets(id),

        CONSTRAINT fk_payment_biller
          FOREIGN KEY (biller_id)
          REFERENCES billers(id),

        CONSTRAINT fk_payment_service
          FOREIGN KEY (service_id)
          REFERENCES biller_services(id),

        CONSTRAINT fk_payment_agent
          FOREIGN KEY (agent_account_id)
          REFERENCES accounts(id),

        CONSTRAINT chk_payment_total
          CHECK (total_amount = bill_amount + fee_amount)
      );
    `);

        // ==================================================
        // 10. LEDGER ENTRIES
        // ==================================================
        await queryRunner.query(`
      CREATE TABLE ledger_entries (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        wallet_id UUID NOT NULL,
        payment_id UUID,
        entry_type VARCHAR(12) NOT NULL
          CHECK (entry_type IN (
            'TOPUP',
            'HOLD',
            'RELEASE',
            'CAPTURE',
            'FEE_INCOME',
            'COMMISSION',
            'REFUND'
          )),
        bucket VARCHAR(10) NOT NULL
          CHECK (bucket IN ('AVAILABLE', 'HELD')),
        amount NUMERIC(18,2) NOT NULL
          CHECK (amount <> 0),
        reason VARCHAR(255) NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

        CONSTRAINT fk_ledger_wallet
          FOREIGN KEY (wallet_id)
          REFERENCES wallets(id)
          ON DELETE RESTRICT,

        CONSTRAINT fk_ledger_payment
          FOREIGN KEY (payment_id)
          REFERENCES payments(id)
          ON DELETE RESTRICT
      );
    `);

        // ==================================================
        // 11. PAYMENT STATUS HISTORY
        // ==================================================
        await queryRunner.query(`
      CREATE TABLE payment_status_history (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        payment_id UUID NOT NULL,
        from_status VARCHAR(20),
        to_status VARCHAR(20) NOT NULL,
        reason VARCHAR(255),
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

        CONSTRAINT fk_history_payment
          FOREIGN KEY (payment_id)
          REFERENCES payments(id)
          ON DELETE RESTRICT
      );
    `);

        // ==================================================
        // 12. IDEMPOTENCY RECORDS
        // ==================================================
        await queryRunner.query(`
      CREATE TABLE idempotency_records (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        account_id UUID NOT NULL,
        idempotency_key VARCHAR(150) NOT NULL,
        request_hash VARCHAR(128) NOT NULL,
        payment_id UUID,
        response_body JSONB,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        expires_at TIMESTAMPTZ,

        CONSTRAINT fk_idempotency_account
          FOREIGN KEY (account_id)
          REFERENCES accounts(id),

        CONSTRAINT fk_idempotency_payment
          FOREIGN KEY (payment_id)
          REFERENCES payments(id),

        CONSTRAINT uq_idempotency_account_key
          UNIQUE (account_id, idempotency_key)
      );
    `);

        // ==================================================
        // 13. REFUND REQUESTS
        // ==================================================
        await queryRunner.query(`
      CREATE TABLE refund_requests (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        payment_id UUID NOT NULL,
        requested_by UUID NOT NULL,
        reviewed_by UUID,
        reason VARCHAR(255) NOT NULL,
        status VARCHAR(12) NOT NULL DEFAULT 'PENDING'
          CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED')),
        requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        reviewed_at TIMESTAMPTZ,

        CONSTRAINT fk_refund_payment
          FOREIGN KEY (payment_id)
          REFERENCES payments(id),

        CONSTRAINT fk_refund_requester
          FOREIGN KEY (requested_by)
          REFERENCES accounts(id),

        CONSTRAINT fk_refund_reviewer
          FOREIGN KEY (reviewed_by)
          REFERENCES accounts(id)
      );
    `);

        // ==================================================
        // 14. BILLER CALLBACKS
        // ==================================================
        await queryRunner.query(`
      CREATE TABLE biller_callbacks (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        biller_id UUID NOT NULL,
        payment_id UUID,
        external_event_id VARCHAR(150),
        payload JSONB NOT NULL,
        processed BOOLEAN NOT NULL DEFAULT FALSE,
        received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        processed_at TIMESTAMPTZ,

        CONSTRAINT fk_callback_biller
          FOREIGN KEY (biller_id)
          REFERENCES billers(id),

        CONSTRAINT fk_callback_payment
          FOREIGN KEY (payment_id)
          REFERENCES payments(id)
      );
    `);

        await queryRunner.query(`
      CREATE UNIQUE INDEX uq_biller_callback_event
      ON biller_callbacks(biller_id, external_event_id)
      WHERE external_event_id IS NOT NULL;
    `);

        // ==================================================
        // 15. SETTLEMENT FILES
        // ==================================================
        await queryRunner.query(`
      CREATE TABLE settlement_files (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        biller_id UUID NOT NULL,
        file_name VARCHAR(255) NOT NULL,
        file_date DATE NOT NULL,
        status VARCHAR(15) NOT NULL DEFAULT 'RECEIVED'
          CHECK (status IN (
            'RECEIVED',
            'PROCESSING',
            'PROCESSED',
            'FAILED'
          )),
        uploaded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        processed_at TIMESTAMPTZ,

        CONSTRAINT fk_settlement_biller
          FOREIGN KEY (biller_id)
          REFERENCES billers(id)
      );
    `);

        // ==================================================
        // 16. SETTLEMENT LINES
        // ==================================================
        await queryRunner.query(`
      CREATE TABLE settlement_lines (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        settlement_file_id UUID NOT NULL,
        external_reference VARCHAR(100) NOT NULL,
        amount NUMERIC(18,2) NOT NULL,
        status VARCHAR(20) NOT NULL,
        matched_payment_id UUID,
        raw_data JSONB,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

        CONSTRAINT fk_line_file
          FOREIGN KEY (settlement_file_id)
          REFERENCES settlement_files(id),

        CONSTRAINT fk_line_payment
          FOREIGN KEY (matched_payment_id)
          REFERENCES payments(id),

        CONSTRAINT uq_settlement_reference
          UNIQUE (settlement_file_id, external_reference)
      );
    `);

        // ==================================================
        // 17. RECONCILIATION REPORTS
        // ==================================================
        await queryRunner.query(`
      CREATE TABLE reconciliation_reports (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        biller_id UUID NOT NULL,
        settlement_file_id UUID NOT NULL UNIQUE,
        report_date DATE NOT NULL,
        total_records INTEGER NOT NULL DEFAULT 0,
        matched_records INTEGER NOT NULL DEFAULT 0,
        difference_count INTEGER NOT NULL DEFAULT 0,
        status VARCHAR(15) NOT NULL DEFAULT 'COMPLETED',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

        CONSTRAINT fk_report_biller
          FOREIGN KEY (biller_id)
          REFERENCES billers(id),

        CONSTRAINT fk_report_file
          FOREIGN KEY (settlement_file_id)
          REFERENCES settlement_files(id),

        CONSTRAINT chk_report_counts CHECK (
          total_records >= 0
          AND matched_records >= 0
          AND difference_count >= 0
        )
      );
    `);

        // ==================================================
        // 18. RECONCILIATION DIFFERENCES
        // ==================================================
        await queryRunner.query(`
      CREATE TABLE reconciliation_differences (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        report_id UUID NOT NULL,
        payment_id UUID,
        settlement_line_id UUID,
        difference_type VARCHAR(40) NOT NULL,
        description VARCHAR(255),
        status VARCHAR(15) NOT NULL DEFAULT 'OPEN'
          CHECK (status IN ('OPEN', 'REVIEWED', 'RESOLVED')),
        reviewed_by UUID,
        reviewed_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

        CONSTRAINT fk_difference_report
          FOREIGN KEY (report_id)
          REFERENCES reconciliation_reports(id),

        CONSTRAINT fk_difference_payment
          FOREIGN KEY (payment_id)
          REFERENCES payments(id),

        CONSTRAINT fk_difference_line
          FOREIGN KEY (settlement_line_id)
          REFERENCES settlement_lines(id),

        CONSTRAINT fk_difference_reviewer
          FOREIGN KEY (reviewed_by)
          REFERENCES accounts(id)
      );
    `);

        // ==================================================
        // 19. NOTIFICATIONS
        // ==================================================
        await queryRunner.query(`
      CREATE TABLE notifications (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        account_id UUID NOT NULL,
        payment_id UUID,
        channel VARCHAR(10) NOT NULL
          CHECK (channel IN ('SMS', 'EMAIL', 'PUSH')),
        recipient VARCHAR(150) NOT NULL,
        template_key VARCHAR(100) NOT NULL,
        message TEXT NOT NULL,
        status VARCHAR(15) NOT NULL DEFAULT 'PENDING'
          CHECK (status IN (
            'PENDING',
            'SENT',
            'FAILED',
            'UNDELIVERED'
          )),
        attempts INTEGER NOT NULL DEFAULT 0,
        max_attempts INTEGER NOT NULL DEFAULT 3,
        next_retry_at TIMESTAMPTZ,
        last_error TEXT,
        sent_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

        CONSTRAINT fk_notification_account
          FOREIGN KEY (account_id)
          REFERENCES accounts(id),

        CONSTRAINT fk_notification_payment
          FOREIGN KEY (payment_id)
          REFERENCES payments(id),

        CONSTRAINT chk_notification_attempts
          CHECK (attempts >= 0 AND max_attempts >= 1)
      );
    `);

        // ==================================================
        // 20. AUDIT LOG
        // ==================================================
        await queryRunner.query(`
      CREATE TABLE audit_log (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        actor_account_id UUID,
        action VARCHAR(100) NOT NULL,
        entity_type VARCHAR(80) NOT NULL,
        entity_id UUID,
        reason VARCHAR(255) NOT NULL,
        metadata JSONB,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

        CONSTRAINT fk_audit_actor
          FOREIGN KEY (actor_account_id)
          REFERENCES accounts(id)
      );
    `);

        // ==================================================
        // INDEXES
        // ==================================================
        await queryRunner.query(`
      CREATE INDEX idx_services_biller
      ON biller_services(biller_id);

      CREATE INDEX idx_fields_service
      ON input_fields(service_id);

      CREATE INDEX idx_promotions_biller_dates
      ON promotions(biller_id, start_date, end_date);

      CREATE INDEX idx_ledger_wallet
      ON ledger_entries(wallet_id);

      CREATE INDEX idx_ledger_created
      ON ledger_entries(created_at);

      CREATE INDEX idx_payments_customer
      ON payments(customer_account_id);

      CREATE INDEX idx_payments_status
      ON payments(status);

      CREATE INDEX idx_payments_created
      ON payments(created_at);

      CREATE INDEX idx_payment_history
      ON payment_status_history(payment_id, created_at);

      CREATE INDEX idx_notifications_retry
      ON notifications(status, next_retry_at);

      CREATE INDEX idx_audit_created
      ON audit_log(created_at);

      CREATE INDEX idx_audit_entity
      ON audit_log(entity_type, entity_id);
    `);

        // ==================================================
        // PROTECT FINANCIAL LEDGER
        // ==================================================
        await queryRunner.query(`
      CREATE FUNCTION prevent_ledger_mutation()
      RETURNS TRIGGER AS $$
      BEGIN
        RAISE EXCEPTION
          'Ledger entries cannot be updated or deleted';
      END;
      $$ LANGUAGE plpgsql;
    `);

        await queryRunner.query(`
      CREATE TRIGGER trg_ledger_immutable
      BEFORE UPDATE OR DELETE ON ledger_entries
      FOR EACH ROW
      EXECUTE FUNCTION prevent_ledger_mutation();
    `);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {

        // Remove trigger and function first
        await queryRunner.query(`
      DROP TRIGGER IF EXISTS trg_ledger_immutable ON ledger_entries;
    `);

        await queryRunner.query(`
      DROP FUNCTION IF EXISTS prevent_ledger_mutation();
    `);

        // Drop tables in reverse dependency order
        await queryRunner.query(`DROP TABLE IF EXISTS audit_log;`);
        await queryRunner.query(`DROP TABLE IF EXISTS notifications;`);
        await queryRunner.query(`DROP TABLE IF EXISTS reconciliation_differences;`);
        await queryRunner.query(`DROP TABLE IF EXISTS reconciliation_reports;`);
        await queryRunner.query(`DROP TABLE IF EXISTS settlement_lines;`);
        await queryRunner.query(`DROP TABLE IF EXISTS settlement_files;`);
        await queryRunner.query(`DROP TABLE IF EXISTS biller_callbacks;`);
        await queryRunner.query(`DROP TABLE IF EXISTS refund_requests;`);
        await queryRunner.query(`DROP TABLE IF EXISTS idempotency_records;`);
        await queryRunner.query(`DROP TABLE IF EXISTS payment_status_history;`);
        await queryRunner.query(`DROP TABLE IF EXISTS ledger_entries;`);
        await queryRunner.query(`DROP TABLE IF EXISTS payments;`);
        await queryRunner.query(`DROP TABLE IF EXISTS config_settings;`);
        await queryRunner.query(`DROP TABLE IF EXISTS promotions;`);
        await queryRunner.query(`DROP TABLE IF EXISTS fee_rules;`);
        await queryRunner.query(`DROP TABLE IF EXISTS input_fields;`);
        await queryRunner.query(`DROP TABLE IF EXISTS biller_services;`);
        await queryRunner.query(`DROP TABLE IF EXISTS billers;`);
        await queryRunner.query(`DROP TABLE IF EXISTS wallets;`);
        await queryRunner.query(`DROP TABLE IF EXISTS accounts;`);
    }
}
