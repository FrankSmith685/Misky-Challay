import { DataTypes, type QueryInterface } from 'sequelize';
import type { MigrationParams } from 'umzug';
import { addColumnIfMissing, removeColumnIfPresent } from '../migrationHelpers';

export const up = async ({ context: q }: MigrationParams<QueryInterface>): Promise<void> => {
  // Separate statements and receipts from customer orders/payments. No historical
  // payment or commission is deleted or marked paid by this migration.
  const suffix = 'ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci';
  const timestamps = 'created_at DATETIME NOT NULL, updated_at DATETIME NOT NULL';
  await q.sequelize.query(`CREATE TABLE IF NOT EXISTS platform_billing_accounts (
    id INT UNSIGNED PRIMARY KEY DEFAULT 1, billing_day INT UNSIGNED NOT NULL DEFAULT 5,
    credit_balance DECIMAL(12,2) NOT NULL DEFAULT 0, initialized_at DATETIME NULL,
    auto_charge_enabled BOOLEAN NOT NULL DEFAULT FALSE, auto_charge_from_period VARCHAR(7) NULL,
    provider_customer_id VARCHAR(100) NULL, payment_method_id VARCHAR(100) NULL,
    setup_session_id VARCHAR(255) NULL, setup_nonce VARCHAR(50) NULL,
    card_brand VARCHAR(30) NULL, card_last4 VARCHAR(4) NULL, email VARCHAR(160) NULL,
    consent_accepted_at DATETIME NULL, consent_accepted_by BIGINT UNSIGNED NULL,
    consent_version VARCHAR(30) NULL, ${timestamps}) ${suffix}`);
  await q.sequelize.query(`CREATE TABLE IF NOT EXISTS platform_commission_statements (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, period VARCHAR(7) NOT NULL,
    status ENUM('ISSUED','PAID','CREDITED') NOT NULL, base_amount DECIMAL(12,2) NOT NULL,
    commission_amount DECIMAL(12,2) NOT NULL, previous_payments DECIMAL(12,2) NOT NULL,
    credit_applied DECIMAL(12,2) NOT NULL, credit_generated DECIMAL(12,2) NOT NULL,
    amount_due DECIMAL(12,2) NOT NULL, due_at DATETIME NOT NULL, issued_at DATETIME NOT NULL,
    paid_at DATETIME NULL, closed_by BIGINT UNSIGNED NULL, ${timestamps},
    UNIQUE KEY uq_platform_statement_period(period)) ${suffix}`);
  await q.sequelize.query(`CREATE TABLE IF NOT EXISTS platform_commission_movements (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, commission_id BIGINT UNSIGNED NOT NULL,
    order_id BIGINT UNSIGNED NOT NULL, order_number VARCHAR(50) NOT NULL, branch_id BIGINT UNSIGNED NOT NULL,
    source_key VARCHAR(120) NOT NULL, kind ENUM('PAYMENT','REFUND','ADJUSTMENT','PREVIOUS_PAYMENT') NOT NULL,
    method VARCHAR(30) NOT NULL, base_amount DECIMAL(12,2) NOT NULL, commission_amount DECIMAL(12,2) NOT NULL,
    rate DECIMAL(5,4) NOT NULL, occurred_at DATETIME NOT NULL, description VARCHAR(500) NOT NULL,
    statement_id BIGINT UNSIGNED NULL, ${timestamps}, UNIQUE KEY uq_platform_movement_source(source_key),
    KEY idx_platform_movement_open(statement_id,occurred_at), KEY idx_platform_movement_commission(commission_id),
    CONSTRAINT fk_platform_movement_statement FOREIGN KEY(statement_id) REFERENCES platform_commission_statements(id),
    CONSTRAINT fk_platform_movement_commission FOREIGN KEY(commission_id) REFERENCES cake_commissions(id)) ${suffix}`);
  await q.sequelize.query(`CREATE TABLE IF NOT EXISTS platform_commission_payments (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, statement_id BIGINT UNSIGNED NOT NULL,
    successful_statement_id BIGINT UNSIGNED NULL, idempotency_key VARCHAR(100) NOT NULL,
    source ENUM('MANUAL','AUTOMATIC') NOT NULL, method VARCHAR(30) NOT NULL,
    status ENUM('PENDING','SUCCEEDED','FAILED') NOT NULL, amount DECIMAL(12,2) NOT NULL,
    reference VARCHAR(160) NULL, provider_reference VARCHAR(160) NULL, failure_reason VARCHAR(255) NULL,
    provider_customer_id VARCHAR(100) NULL, payment_method_id VARCHAR(100) NULL,
    attempt_number INT UNSIGNED NOT NULL, next_retry_at DATETIME NULL, verified_by BIGINT UNSIGNED NULL,
    notes VARCHAR(500) NULL, paid_at DATETIME NULL, ${timestamps},
    UNIQUE KEY uq_platform_payment_key(idempotency_key), UNIQUE KEY uq_platform_payment_reference(reference),
    UNIQUE KEY uq_platform_payment_success(successful_statement_id), KEY idx_platform_payment_statement(statement_id),
    CONSTRAINT fk_platform_payment_statement FOREIGN KEY(statement_id) REFERENCES platform_commission_statements(id)) ${suffix}`);
  await addColumnIfMissing(q, 'cake_commission_settlements', 'monthly_payment_id', { type: DataTypes.BIGINT.UNSIGNED, allowNull: true });
  await addColumnIfMissing(q, 'cake_commission_settlements', 'monthly_statement_id', { type: DataTypes.BIGINT.UNSIGNED, allowNull: true });
};

export const down = async ({ context: q }: MigrationParams<QueryInterface>): Promise<void> => {
  // Refuse to erase a financial ledger that has started operating.
  const [rows] = await q.sequelize.query('SELECT COUNT(*) AS total FROM platform_commission_statements');
  if (Number((rows as Array<{ total: number }>)[0]?.total)) throw new Error('Las liquidaciones mensuales tienen historial. Restaura una copia para revertir.');
  await removeColumnIfPresent(q, 'cake_commission_settlements', 'monthly_payment_id');
  await removeColumnIfPresent(q, 'cake_commission_settlements', 'monthly_statement_id');
  for (const table of ['platform_commission_payments', 'platform_commission_movements', 'platform_commission_statements', 'platform_billing_accounts']) await q.dropTable(table);
};
