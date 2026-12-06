import { randomUUID } from 'node:crypto';
import { Op, type CreationAttributes, type Transaction } from 'sequelize';
import { CakeCommission, CakeCommissionSettlement, Order, OrderItem, Payment, PlatformCommissionMovement, Refund } from '@database/models';
import { orderProductBase } from './cakeCommission.math';
import { cents, money, paymentAccruals, type AccrualInput } from './platformBilling.math';

/** Called while the order commission is locked, in the same payment transaction. */
export const syncCommissionLedger = async (commission: CakeCommission, transaction: Transaction): Promise<void> => {
  const order = await Order.findByPk(commission.orderId, { transaction });
  if (!order) return;
  const [items, payments, existing, settlements] = await Promise.all([
    OrderItem.findAll({ where: { orderId: order.id }, transaction }),
    Payment.findAll({ where: { payableType: 'ORDER', payableId: order.id, status: { [Op.in]: ['SUCCEEDED', 'REFUNDED'] } }, order: [['capturedAt', 'ASC'], ['id', 'ASC']], transaction }),
    PlatformCommissionMovement.findAll({ where: { commissionId: commission.id }, transaction }),
    CakeCommissionSettlement.findAll({ where: { commissionId: commission.id, monthlyPaymentId: null, monthlyStatementId: null }, transaction }),
  ]);
  const fullBase = orderProductBase(items, Number(order.discountTotal));
  const collectible = money(Number(order.grandTotal) + Number(order.walletAmount));
  const rate = Number(commission.rate);
  const keys = new Set(existing.map((entry) => entry.sourceKey));
  const common = { commissionId: commission.id, orderId: order.id, orderNumber: order.orderNumber, branchId: order.branchId, rate };
  const entries: Array<CreationAttributes<PlatformCommissionMovement>> = [];
  const receipts: AccrualInput[] = payments.filter((payment) => payment.safeResponseJson?.directRefundRequired !== true).map((payment) => ({
    sourceKey: `payment-${payment.id}`, amount: Number(payment.amount),
    occurredAt: payment.capturedAt ?? payment.authorizedAt ?? payment.updatedAt ?? payment.createdAt,
    method: (payment.method ?? payment.provider).toUpperCase().slice(0, 30),
    description: payment.stage === 'DEPOSIT' ? 'Anticipo cobrado' : payment.stage === 'BALANCE' ? 'Saldo cobrado' : 'Pago confirmado',
  }));
  if (Number(order.walletAmount) > 0) receipts.unshift({ sourceKey: `wallet-${order.id}`, amount: Number(order.walletAmount),
    occurredAt: order.depositPaidAt ?? commission.createdAt, method: 'WALLET', description: 'Saldo de billetera aplicado al pedido' });
  receipts.sort((a, b) => a.occurredAt.getTime() - b.occurredAt.getTime() || a.sourceKey.localeCompare(b.sourceKey));
  for (const entry of paymentAccruals(fullBase, collectible, rate, receipts)) {
    if (!keys.has(entry.sourceKey)) entries.push({ ...common, ...entry });
  }
  const refunds = payments.length ? await Refund.findAll({ where: { paymentId: payments.map((payment) => payment.id), status: 'SUCCEEDED' }, order: [['updatedAt', 'ASC'], ['id', 'ASC']], transaction }) : [];
  let refundBase = 0;
  let refundFee = 0;
  for (const refund of refunds) {
    const payment = payments.find((entry) => entry.id === refund.paymentId)!;
    if (payment.safeResponseJson?.directRefundRequired === true) continue;
    const nextBase = Math.min(cents(Number(commission.baseAmount)), refundBase + cents(Number(refund.amount) * (collectible > 0 ? Math.min(1, fullBase / collectible) : 0)));
    const nextFee = Math.round(nextBase * rate);
    const sourceKey = `refund-${refund.id}`;
    if (!keys.has(sourceKey)) entries.push({ ...common, sourceKey, kind: 'REFUND', method: (payment.method ?? payment.provider).toUpperCase().slice(0, 30),
      baseAmount: -(nextBase - refundBase) / 100, commissionAmount: -(nextFee - refundFee) / 100,
      occurredAt: refund.updatedAt, description: `Devolución: ${refund.reason}`.slice(0, 500) });
    refundBase = nextBase; refundFee = nextFee;
  }
  // Transfers recorded before monthly billing are real credits, never charged again.
  for (const settlement of settlements) {
    const sourceKey = `legacy-settlement-${settlement.id}`;
    if (!keys.has(sourceKey)) entries.push({ ...common, sourceKey, kind: 'PREVIOUS_PAYMENT', method: 'TRANSFER', baseAmount: 0,
      // Historical payments settle the earliest accrued debt of their order,
      // even when the bank transfer happened in a later month.
      commissionAmount: -Number(settlement.amount), occurredAt: receipts[0]?.occurredAt ?? commission.createdAt,
      description: `Transferencia previa del ${settlement.createdAt.toISOString().slice(0, 10)}: ${settlement.reference}`.slice(0, 500) });
  }
  const all = [...existing, ...entries];
  const earned = all.filter((entry) => entry.kind !== 'PREVIOUS_PAYMENT');
  const baseDifference = cents(Math.max(0, Number(commission.baseAmount) + Number(commission.adjustmentAmount) - Number(commission.refundAmount))) - earned.reduce((sum, entry) => sum + cents(Number(entry.baseAmount)), 0);
  const feeDifference = cents(Number(commission.commissionAmount)) - earned.reduce((sum, entry) => sum + cents(Number(entry.commissionAmount)), 0);
  if (baseDifference || feeDifference) entries.push({ ...common, sourceKey: `adjustment-${commission.id}-${randomUUID()}`, kind: 'ADJUSTMENT', method: 'ADJUSTMENT',
    baseAmount: baseDifference / 100, commissionAmount: feeDifference / 100,
    occurredAt: existing.length ? new Date() : commission.updatedAt,
    description: commission.notes?.slice(0, 500) || 'Ajuste de la base y conciliación de comisión' });
  if (entries.length) await PlatformCommissionMovement.bulkCreate(entries, { transaction });
};
