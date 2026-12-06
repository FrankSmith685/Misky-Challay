import { CreationOptional, DataTypes, InferAttributes, InferCreationAttributes, Model } from 'sequelize';
import { sequelize } from '../connection';

export class PlatformBillingAccount extends Model<InferAttributes<PlatformBillingAccount>, InferCreationAttributes<PlatformBillingAccount>> {
  declare id: CreationOptional<number>;
  declare billingDay: CreationOptional<number>;
  declare creditBalance: CreationOptional<number>;
  declare initializedAt: CreationOptional<Date | null>;
  declare autoChargeEnabled: CreationOptional<boolean>;
  declare autoChargeFromPeriod: CreationOptional<string | null>;
  declare providerCustomerId: CreationOptional<string | null>;
  declare paymentMethodId: CreationOptional<string | null>;
  declare setupSessionId: CreationOptional<string | null>;
  declare setupNonce: CreationOptional<string | null>;
  declare cardBrand: CreationOptional<string | null>;
  declare cardLast4: CreationOptional<string | null>;
  declare email: CreationOptional<string | null>;
  declare consentAcceptedAt: CreationOptional<Date | null>;
  declare consentAcceptedBy: CreationOptional<number | null>;
  declare consentVersion: CreationOptional<string | null>;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;
}
PlatformBillingAccount.init({
  id: { type: DataTypes.INTEGER.UNSIGNED, primaryKey: true, defaultValue: 1 },
  billingDay: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 5 },
  creditBalance: { type: DataTypes.DECIMAL(12, 2), allowNull: false, defaultValue: 0 },
  initializedAt: { type: DataTypes.DATE, allowNull: true },
  autoChargeEnabled: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
  autoChargeFromPeriod: { type: DataTypes.STRING(7), allowNull: true },
  providerCustomerId: { type: DataTypes.STRING(100), allowNull: true },
  paymentMethodId: { type: DataTypes.STRING(100), allowNull: true },
  setupSessionId: { type: DataTypes.STRING(255), allowNull: true },
  setupNonce: { type: DataTypes.STRING(50), allowNull: true },
  cardBrand: { type: DataTypes.STRING(30), allowNull: true },
  cardLast4: { type: DataTypes.STRING(4), allowNull: true },
  email: { type: DataTypes.STRING(160), allowNull: true },
  consentAcceptedAt: { type: DataTypes.DATE, allowNull: true },
  consentAcceptedBy: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true },
  consentVersion: { type: DataTypes.STRING(30), allowNull: true },
  createdAt: { type: DataTypes.DATE, allowNull: false }, updatedAt: { type: DataTypes.DATE, allowNull: false },
}, { sequelize, modelName: 'PlatformBillingAccount', tableName: 'platform_billing_accounts' });

export class PlatformCommissionStatement extends Model<InferAttributes<PlatformCommissionStatement>, InferCreationAttributes<PlatformCommissionStatement>> {
  declare id: CreationOptional<number>;
  declare period: string;
  declare status: 'ISSUED' | 'PAID' | 'CREDITED';
  declare baseAmount: number;
  declare commissionAmount: number;
  declare previousPayments: number;
  declare creditApplied: number;
  declare creditGenerated: number;
  declare amountDue: number;
  declare dueAt: Date;
  declare issuedAt: Date;
  declare paidAt: CreationOptional<Date | null>;
  declare closedBy: CreationOptional<number | null>;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;
}
PlatformCommissionStatement.init({
  id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
  period: { type: DataTypes.STRING(7), allowNull: false },
  status: { type: DataTypes.ENUM('ISSUED', 'PAID', 'CREDITED'), allowNull: false },
  baseAmount: { type: DataTypes.DECIMAL(12, 2), allowNull: false },
  commissionAmount: { type: DataTypes.DECIMAL(12, 2), allowNull: false },
  previousPayments: { type: DataTypes.DECIMAL(12, 2), allowNull: false },
  creditApplied: { type: DataTypes.DECIMAL(12, 2), allowNull: false },
  creditGenerated: { type: DataTypes.DECIMAL(12, 2), allowNull: false },
  amountDue: { type: DataTypes.DECIMAL(12, 2), allowNull: false },
  dueAt: { type: DataTypes.DATE, allowNull: false },
  issuedAt: { type: DataTypes.DATE, allowNull: false },
  paidAt: { type: DataTypes.DATE, allowNull: true },
  closedBy: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true },
  createdAt: { type: DataTypes.DATE, allowNull: false }, updatedAt: { type: DataTypes.DATE, allowNull: false },
}, { sequelize, modelName: 'PlatformCommissionStatement', tableName: 'platform_commission_statements', indexes: [{ name: 'uq_platform_statement_period', unique: true, fields: ['period'] }] });

/** Immutable movements. Assignment to a statement is the only permitted update. */
export class PlatformCommissionMovement extends Model<InferAttributes<PlatformCommissionMovement>, InferCreationAttributes<PlatformCommissionMovement>> {
  declare id: CreationOptional<number>;
  declare commissionId: number;
  declare orderId: number;
  declare orderNumber: string;
  declare branchId: number;
  declare sourceKey: string;
  declare kind: 'PAYMENT' | 'REFUND' | 'ADJUSTMENT' | 'PREVIOUS_PAYMENT';
  declare method: string;
  declare baseAmount: number;
  declare commissionAmount: number;
  declare rate: number;
  declare occurredAt: Date;
  declare description: string;
  declare statementId: CreationOptional<number | null>;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;
}
PlatformCommissionMovement.init({
  id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
  commissionId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, references: { model: 'cake_commissions', key: 'id' } },
  orderId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false },
  orderNumber: { type: DataTypes.STRING(50), allowNull: false },
  branchId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false },
  sourceKey: { type: DataTypes.STRING(120), allowNull: false },
  kind: { type: DataTypes.ENUM('PAYMENT', 'REFUND', 'ADJUSTMENT', 'PREVIOUS_PAYMENT'), allowNull: false },
  method: { type: DataTypes.STRING(30), allowNull: false },
  baseAmount: { type: DataTypes.DECIMAL(12, 2), allowNull: false },
  commissionAmount: { type: DataTypes.DECIMAL(12, 2), allowNull: false },
  rate: { type: DataTypes.DECIMAL(5, 4), allowNull: false },
  occurredAt: { type: DataTypes.DATE, allowNull: false },
  description: { type: DataTypes.STRING(500), allowNull: false },
  statementId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, references: { model: 'platform_commission_statements', key: 'id' } },
  createdAt: { type: DataTypes.DATE, allowNull: false }, updatedAt: { type: DataTypes.DATE, allowNull: false },
}, { sequelize, modelName: 'PlatformCommissionMovement', tableName: 'platform_commission_movements', indexes: [
  { name: 'uq_platform_movement_source', unique: true, fields: ['source_key'] },
  { name: 'idx_platform_movement_open', fields: ['statement_id', 'occurred_at'] },
  { name: 'idx_platform_movement_commission', fields: ['commission_id'] },
] });

export class PlatformCommissionPayment extends Model<InferAttributes<PlatformCommissionPayment>, InferCreationAttributes<PlatformCommissionPayment>> {
  declare id: CreationOptional<number>;
  declare statementId: number;
  declare successfulStatementId: CreationOptional<number | null>;
  declare idempotencyKey: string;
  declare source: 'MANUAL' | 'AUTOMATIC';
  declare method: string;
  declare status: 'PENDING' | 'SUCCEEDED' | 'FAILED';
  declare amount: number;
  declare reference: CreationOptional<string | null>;
  declare providerReference: CreationOptional<string | null>;
  declare providerCustomerId: CreationOptional<string | null>;
  declare paymentMethodId: CreationOptional<string | null>;
  declare failureReason: CreationOptional<string | null>;
  declare attemptNumber: number;
  declare nextRetryAt: CreationOptional<Date | null>;
  declare verifiedBy: CreationOptional<number | null>;
  declare notes: CreationOptional<string | null>;
  declare paidAt: CreationOptional<Date | null>;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;
}
PlatformCommissionPayment.init({
  id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
  statementId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, references: { model: 'platform_commission_statements', key: 'id' } },
  successfulStatementId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true },
  idempotencyKey: { type: DataTypes.STRING(100), allowNull: false },
  source: { type: DataTypes.ENUM('MANUAL', 'AUTOMATIC'), allowNull: false },
  method: { type: DataTypes.STRING(30), allowNull: false },
  status: { type: DataTypes.ENUM('PENDING', 'SUCCEEDED', 'FAILED'), allowNull: false },
  amount: { type: DataTypes.DECIMAL(12, 2), allowNull: false },
  reference: { type: DataTypes.STRING(160), allowNull: true },
  providerReference: { type: DataTypes.STRING(160), allowNull: true },
  providerCustomerId: { type: DataTypes.STRING(100), allowNull: true },
  paymentMethodId: { type: DataTypes.STRING(100), allowNull: true },
  failureReason: { type: DataTypes.STRING(255), allowNull: true },
  attemptNumber: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
  nextRetryAt: { type: DataTypes.DATE, allowNull: true },
  verifiedBy: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true },
  notes: { type: DataTypes.STRING(500), allowNull: true },
  paidAt: { type: DataTypes.DATE, allowNull: true },
  createdAt: { type: DataTypes.DATE, allowNull: false }, updatedAt: { type: DataTypes.DATE, allowNull: false },
}, { sequelize, modelName: 'PlatformCommissionPayment', tableName: 'platform_commission_payments', indexes: [
  { name: 'uq_platform_payment_key', unique: true, fields: ['idempotency_key'] },
  { name: 'uq_platform_payment_reference', unique: true, fields: ['reference'] },
  { name: 'uq_platform_payment_success', unique: true, fields: ['successful_statement_id'] },
  { name: 'idx_platform_payment_statement', fields: ['statement_id'] },
] });
