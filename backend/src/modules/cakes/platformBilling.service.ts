import { randomUUID } from 'node:crypto';
import { Op, Transaction } from 'sequelize';
import { CakeCommission, CakeCommissionSettlement, Notification, Order, Payment, PlatformBillingAccount, PlatformCommissionMovement, PlatformCommissionPayment, PlatformCommissionStatement, User, sequelize } from '@database/models';
import { env } from '@config/env';
import { logger } from '@config/logger';
import { ApiError } from '@shared/errors/ApiError';
import { cakeCommissionService, getPlatformCommissionRate } from './cakeCommission.service';
import { syncCommissionLedger } from './commissionLedger.service';
import { cents, dueForPeriod, monthInLima, normalizedReference, periodEnd, retryAt, shiftMonth, statementTotals, validPeriod } from './platformBilling.math';
import { billingProviderConfiguration, platformBillingProvider, type BillingChargeResult } from './platformBilling.provider';

export const BILLING_CONSENT_VERSION = 'monthly-commission-v1';
const actionUrl = (id?: number) => `/admin/tortas?seccion=commissions${id ? `&liquidacion=${id}` : ''}`;
// Read committed is essential: a process waiting for the account lock must see
// the receipt/statement committed by the previous holder, not an older snapshot.
const billingTransaction = <T>(work: (transaction: Transaction) => Promise<T>) => sequelize.transaction({ isolationLevel: Transaction.ISOLATION_LEVELS.READ_COMMITTED }, work);
const accountIn = async (transaction: Transaction) => {
  await PlatformBillingAccount.findOrCreate({ where: { id: 1 }, defaults: { id: 1 }, transaction });
  return (await PlatformBillingAccount.findByPk(1, { transaction, lock: transaction.LOCK.UPDATE }))!;
};
const statementIn = async (id: number, transaction: Transaction) => {
  const statement = await PlatformCommissionStatement.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
  if (!statement) throw ApiError.notFound('Liquidación mensual no encontrada.');
  return statement;
};

/** Compatibility allocation; the monthly receipt remains the source of truth. */
const allocateToOrders = async (statement: PlatformCommissionStatement, amount: number, transaction: Transaction, payment?: PlatformCommissionPayment) => {
  let remaining = cents(amount);
  const movements = await PlatformCommissionMovement.findAll({ where: { statementId: statement.id }, transaction });
  const earned = new Map<number, number>();
  for (const movement of movements) earned.set(movement.commissionId, (earned.get(movement.commissionId) ?? 0) + cents(Number(movement.commissionAmount)));
  for (const [commissionId, eligibility] of [...earned].sort((a, b) => a[0] - b[0])) {
    if (remaining <= 0 || eligibility <= 0) continue;
    const commission = await CakeCommission.findByPk(commissionId, { transaction, lock: transaction.LOCK.UPDATE });
    if (!commission) continue;
    const settled = cents(Number(await CakeCommissionSettlement.sum('amount', { where: { commissionId }, transaction }) ?? 0));
    const allocated = cents(Number(await CakeCommissionSettlement.sum('amount', { where: { commissionId, monthlyStatementId: statement.id }, transaction }) ?? 0));
    const share = Math.min(remaining, Math.max(0, cents(Number(commission.commissionAmount)) - settled), Math.max(0, eligibility - allocated));
    if (!share) continue;
    await CakeCommissionSettlement.create({ commissionId, monthlyPaymentId: payment?.id ?? null, monthlyStatementId: statement.id,
      amount: share / 100, reference: `monthly-${payment ? `payment-${payment.id}` : `credit-${statement.id}`}-order-${commissionId}`,
      actorId: payment?.verifiedBy ?? statement.closedBy ?? 0,
      notes: payment ? `Pago único de la liquidación ${statement.period}. Referencia: ${payment.reference ?? payment.providerReference}`.slice(0, 500) : `Crédito aplicado en la liquidación ${statement.period}.`,
    }, { transaction });
    if (settled + share >= cents(Number(commission.commissionAmount))) {
      commission.status = 'LIQUIDATED'; commission.liquidatedAt = new Date(); commission.liquidatedBy = payment?.verifiedBy ?? null;
      await commission.save({ transaction });
    }
    remaining -= share;
  }
};

/** In-app billing notices only: no external message is sent by ledger processing. */
const notify = async (statement: PlatformCommissionStatement, kind: string, title: string, body: string, suffix = '') => {
  const users = await User.findAll({ where: { isSuperAdmin: true, status: 'ACTIVE' }, attributes: ['id'] });
  for (const user of users) await Notification.findOrCreate({ where: { idempotencyKey: `platform-billing-${statement.id}-${kind}-${suffix}-${user.id}` }, defaults: {
    userId: user.id, channel: 'IN_APP', template: `PLATFORM_BILLING_${kind}`.slice(0, 60), recipient: `user:${user.id}`, subject: title,
    body, actionUrl: actionUrl(statement.id), audience: 'STAFF', status: 'SENT', provider: 'in_app', sentAt: new Date(),
    idempotencyKey: `platform-billing-${statement.id}-${kind}-${suffix}-${user.id}`,
  } });
};

const chargeDate = (statement: PlatformCommissionStatement) => new Date(statement.dueAt.getTime() - 15 * 60 * 60 * 1000 + 1000);

export const platformBillingService = {
  async initialize() {
    return billingTransaction(async (transaction) => {
      const account = await accountIn(transaction);
      if (account.initializedAt) return;
      // Recover paid orders missing their old commission. No order/payment changes.
      const payments = await Payment.findAll({ where: { payableType: 'ORDER', status: ['SUCCEEDED', 'REFUNDED'] }, attributes: ['payableId'], transaction });
      const walletOrders = await Order.findAll({ where: { walletAmount: { [Op.gt]: 0 }, depositPaidAt: { [Op.ne]: null } }, attributes: ['id'], transaction });
      const orderIds = [...new Set([...payments.map((payment) => payment.payableId), ...walletOrders.map((order) => order.id)])];
      const commissions = await CakeCommission.findAll({ transaction, order: [['id', 'ASC']], lock: transaction.LOCK.UPDATE });
      const existing = new Set(commissions.map((commission) => commission.orderId));
      for (const orderId of orderIds.filter((id) => !existing.has(id))) {
        const order = await Order.findByPk(orderId, { transaction });
        if (order) await cakeCommissionService.ensureForOrder(order, transaction);
      }
      for (const commission of commissions) await syncCommissionLedger(commission, transaction);
      account.initializedAt = new Date();
      await account.save({ transaction });
    });
  },

  async overview() {
    const account = await PlatformBillingAccount.findByPk(1);
    const period = monthInLima();
    const [statements, movements, rate] = await Promise.all([
      PlatformCommissionStatement.findAll({ order: [['period', 'DESC']], limit: 120 }),
      PlatformCommissionMovement.findAll({ where: { statementId: null, occurredAt: { [Op.lt]: periodEnd(period) } }, order: [['occurredAt', 'ASC'], ['id', 'ASC']] }),
      getPlatformCommissionRate(),
    ]);
    const pending = await PlatformCommissionPayment.findAll({ where: { status: 'PENDING' }, attributes: ['statementId'] });
    const pendingIds = new Set(pending.map((payment) => payment.statementId));
    const totals = statementTotals(movements, Number(account?.creditBalance ?? 0));
    return { initialized: Boolean(account?.initializedAt), rate, timezone: 'America/Lima', currency: 'PEN', billingDay: account?.billingDay ?? 5,
      hasClosablePeriods: statements[0] ? statements[0].period < shiftMonth(period, -1) : movements.some((movement) => monthInLima(movement.occurredAt) < period),
      provider: billingProviderConfiguration(), jobsEnabled: env.JOBS_ENABLED,
      account: { autoChargeEnabled: account?.autoChargeEnabled ?? false, autoChargeFromPeriod: account?.autoChargeFromPeriod ?? null,
        cardBrand: account?.cardBrand ?? null, cardLast4: account?.cardLast4 ?? null, email: account?.email ?? null,
        consentAcceptedAt: account?.consentAcceptedAt ?? null, consentVersion: BILLING_CONSENT_VERSION },
      creditBalance: Number(account?.creditBalance ?? 0), draft: { period, ...totals, movements: movements.map((entry) => entry.toJSON()) },
      statements: statements.map((statement) => ({ ...statement.toJSON(), isOverdue: statement.status === 'ISSUED' && statement.dueAt < new Date(),
        paymentPending: pendingIds.has(statement.id), autoChargeEligible: Boolean(account?.autoChargeEnabled && account.autoChargeFromPeriod && statement.period >= account.autoChargeFromPeriod && chargeDate(statement) <= new Date()) })),
    };
  },

  async detail(id: number) {
    const statement = await PlatformCommissionStatement.findByPk(id);
    if (!statement) throw ApiError.notFound('Liquidación mensual no encontrada.');
    const [movements, payments] = await Promise.all([
      PlatformCommissionMovement.findAll({ where: { statementId: id }, order: [['occurredAt', 'ASC'], ['id', 'ASC']] }),
      PlatformCommissionPayment.findAll({ where: { statementId: id }, order: [['id', 'DESC']] }),
    ]);
    return { statement: { ...statement.toJSON(), isOverdue: statement.status === 'ISSUED' && statement.dueAt < new Date() }, movements, payments: payments.map((payment) => ({ id: payment.id, source: payment.source, method: payment.method, status: payment.status,
      amount: Number(payment.amount), reference: payment.reference, providerReference: payment.providerReference, failureReason: payment.failureReason,
      attemptNumber: payment.attemptNumber, nextRetryAt: payment.nextRetryAt, verifiedBy: payment.verifiedBy, notes: payment.notes, paidAt: payment.paidAt, createdAt: payment.createdAt })) };
  },

  async issue(period: string, actorId: number | null = null, now = new Date()) {
    if (!validPeriod(period) || period >= monthInLima(now)) throw ApiError.unprocessable('Solo se pueden cerrar meses que ya terminaron en Lima.');
    const statement = await billingTransaction(async (transaction) => {
      const account = await accountIn(transaction);
      if (!account.initializedAt) throw ApiError.conflict('Prepara primero el historial de comisiones.');
      const prior = await PlatformCommissionStatement.findOne({ where: { period }, transaction });
      if (prior) return prior;
      const latest = await PlatformCommissionStatement.findOne({ order: [['period', 'DESC']], transaction });
      if (latest && period !== shiftMonth(latest.period, 1)) throw ApiError.conflict('Cierra los meses en orden para conservar los créditos.');
      // The account lock serializes closings. An unlocked snapshot avoids gap
      // locks blocking incoming customer payments; late commits roll forward.
      const movements = await PlatformCommissionMovement.findAll({ where: { statementId: null, occurredAt: { [Op.lt]: periodEnd(period) } }, transaction, order: [['id', 'ASC']] });
      const totals = statementTotals(movements, Number(account.creditBalance));
      const created = await PlatformCommissionStatement.create({ period, status: totals.amountDue > 0 ? 'ISSUED' : 'CREDITED',
        baseAmount: totals.baseAmount, commissionAmount: totals.commissionAmount, previousPayments: totals.previousPayments,
        creditApplied: totals.creditApplied, creditGenerated: totals.creditGenerated, amountDue: totals.amountDue,
        dueAt: dueForPeriod(period, account.billingDay), issuedAt: now, closedBy: actorId }, { transaction });
      if (movements.length) await PlatformCommissionMovement.update({ statementId: created.id }, { where: { id: movements.map((movement) => movement.id), statementId: null }, transaction });
      account.creditBalance = totals.creditBalance;
      await account.save({ transaction });
      if (totals.creditApplied > 0) await allocateToOrders(created, totals.creditApplied, transaction);
      return created;
    });
    await notify(statement, 'ISSUED', `Liquidación mensual ${period}`, `Comisión a pagar: S/ ${Number(statement.amountDue).toFixed(2)}. Revisa el detalle y la fecha de vencimiento.`);
    return statement;
  },

  async closeDue(actorId: number | null = null, now = new Date()) {
    await this.initialize();
    const latest = await PlatformCommissionStatement.findOne({ order: [['period', 'DESC']] });
    const first = await PlatformCommissionMovement.findOne({ where: { statementId: null }, order: [['occurredAt', 'ASC']] });
    if (!latest && !first) return [];
    let period = latest ? shiftMonth(latest.period, 1) : monthInLima(first!.occurredAt);
    const created: PlatformCommissionStatement[] = [];
    for (let index = 0; period < monthInLima(now) && index < 240; index++, period = shiftMonth(period, 1)) created.push(await this.issue(period, actorId, now));
    return created;
  },

  async recordManual(id: number, input: { method: string; reference: string; amount: number; notes?: string; verified: boolean }, actorId: number) {
    if (!input.verified) throw ApiError.unprocessable('Confirma que verificaste el ingreso en la cuenta receptora.');
    const reference = normalizedReference(input.reference);
    const payment = await billingTransaction(async (transaction) => {
      await accountIn(transaction);
      const statement = await statementIn(id, transaction);
      const prior = await PlatformCommissionPayment.findOne({ where: { reference }, transaction });
      if (prior) {
        if (prior.statementId === id && prior.status === 'SUCCEEDED' && cents(Number(prior.amount)) === cents(input.amount) && prior.method === input.method) return prior;
        throw ApiError.conflict('La referencia ya está registrada en otro pago.');
      }
      if (statement.status !== 'ISSUED') throw ApiError.conflict('Esta liquidación ya no tiene un saldo por pagar.');
      if (cents(input.amount) !== cents(Number(statement.amountDue))) throw ApiError.unprocessable('Registra un único pago por el importe exacto de la liquidación.');
      if (await PlatformCommissionPayment.count({ where: { statementId: id, status: 'PENDING' }, transaction })) throw ApiError.conflict('Hay un cargo automático pendiente de confirmar. Concílialo antes de registrar otro pago.');
      const created = await PlatformCommissionPayment.create({ statementId: id, successfulStatementId: id, idempotencyKey: `manual-${randomUUID()}`,
        source: 'MANUAL', method: input.method, status: 'SUCCEEDED', amount: input.amount, reference, attemptNumber: 0,
        verifiedBy: actorId, notes: input.notes?.trim() || null, paidAt: new Date() }, { transaction });
      statement.status = 'PAID'; statement.paidAt = created.paidAt;
      await statement.save({ transaction });
      await allocateToOrders(statement, input.amount, transaction, created);
      return created;
    });
    const statement = (await PlatformCommissionStatement.findByPk(id))!;
    await notify(statement, 'PAID', `Liquidación ${statement.period} pagada`, `Pago único verificado por S/ ${Number(payment.amount).toFixed(2)}. Referencia: ${reference}.`);
    return this.detail(id);
  },

  async startCardSetup(email: string, actorId: number, consent: boolean) {
    if (!consent) throw ApiError.unprocessable('Acepta la autorización de cargos mensuales antes de vincular la tarjeta.');
    if (!billingProviderConfiguration().configured) throw ApiError.unprocessable('La cuenta receptora de la plataforma todavía no está configurada.');
    const nonce = randomUUID();
    const customerId = await billingTransaction(async (transaction) => {
      const account = await accountIn(transaction);
      account.setupNonce = nonce; account.setupSessionId = null; account.autoChargeEnabled = false;
      account.email = email; account.consentAcceptedAt = new Date(); account.consentAcceptedBy = actorId;
      account.consentVersion = BILLING_CONSENT_VERSION; account.autoChargeFromPeriod = monthInLima();
      await account.save({ transaction });
      return account.providerCustomerId;
    });
    const result = await platformBillingProvider.setup({ email, nonce, customerId });
    await billingTransaction(async (transaction) => {
      const account = await accountIn(transaction);
      if (account.setupNonce !== nonce) throw ApiError.conflict('La autorización cambió. Inicia nuevamente la vinculación.');
      account.providerCustomerId = result.customerId; account.setupSessionId = result.sessionId;
      await account.save({ transaction });
    });
    return { url: result.url };
  },

  async completeCardSetup(sessionId: string) {
    const account = await PlatformBillingAccount.findByPk(1);
    if (!account?.setupNonce || account.setupSessionId !== sessionId || !account.providerCustomerId) throw ApiError.conflict('La solicitud para vincular la tarjeta ya no está vigente.');
    const card = await platformBillingProvider.completeSetup(sessionId, account.setupNonce, account.providerCustomerId);
    await billingTransaction(async (transaction) => {
      const locked = await accountIn(transaction);
      if (locked.setupNonce !== account.setupNonce || locked.setupSessionId !== sessionId) throw ApiError.conflict('La autorización fue reemplazada o desactivada.');
      locked.paymentMethodId = card.paymentMethodId; locked.cardBrand = card.brand; locked.cardLast4 = card.last4;
      locked.autoChargeEnabled = true;
      await locked.save({ transaction });
    });
  },

  async disableAutomatic() {
    await billingTransaction(async (transaction) => {
      const account = await accountIn(transaction);
      account.autoChargeEnabled = false; account.setupNonce = null; account.setupSessionId = null;
      await account.save({ transaction });
    });
  },

  async charge(id: number, now = new Date(), explicitRetry = false) {
    if (!billingProviderConfiguration().configured) throw ApiError.unprocessable('Configura primero la cuenta receptora de la plataforma.');
    const payment = await billingTransaction(async (transaction) => {
      const account = await accountIn(transaction);
      const statement = await statementIn(id, transaction);
      if (statement.status !== 'ISSUED') throw ApiError.conflict('La liquidación ya fue pagada o no tiene saldo.');
      if (!account.autoChargeEnabled || !account.paymentMethodId || !account.providerCustomerId || !account.consentAcceptedAt || account.consentVersion !== BILLING_CONSENT_VERSION) throw ApiError.conflict('La empresa debe vincular su tarjeta y autorizar los cargos mensuales.');
      if (!account.autoChargeFromPeriod || statement.period < account.autoChargeFromPeriod) throw ApiError.conflict('Los períodos anteriores a la autorización se pagan manualmente.');
      if (chargeDate(statement) > now) throw ApiError.conflict('El cargo se habilita el día de vencimiento a las 9:00 a. m. de Lima.');
      const previous = await PlatformCommissionPayment.findOne({ where: { statementId: id, source: 'AUTOMATIC' }, order: [['id', 'DESC']], transaction });
      if (previous?.status === 'PENDING') return previous;
      if (previous?.status === 'SUCCEEDED') throw ApiError.conflict('El cargo de esta liquidación ya fue confirmado.');
      if (previous && (previous.attemptNumber >= 3 || (!explicitRetry && (!previous.nextRetryAt || previous.nextRetryAt > now)))) throw ApiError.conflict('Espera el próximo reintento o realiza un pago manual verificado.');
      const attemptNumber = (previous?.attemptNumber ?? 0) + 1;
      return PlatformCommissionPayment.create({ statementId: id, idempotencyKey: `platform-statement-${id}-attempt-${attemptNumber}`,
        source: 'AUTOMATIC', method: 'CARD', status: 'PENDING', amount: Number(statement.amountDue), attemptNumber,
        providerCustomerId: account.providerCustomerId, paymentMethodId: account.paymentMethodId }, { transaction });
    });
    await this.reconcilePayment(payment.id, now);
    return this.detail(id);
  },

  async applyProviderResult(paymentId: number, result: BillingChargeResult, now = new Date()) {
    const resultInfo = await billingTransaction(async (transaction) => {
      await accountIn(transaction);
      const payment = await PlatformCommissionPayment.findByPk(paymentId, { transaction, lock: transaction.LOCK.UPDATE });
      if (!payment || payment.source !== 'AUTOMATIC') throw ApiError.notFound('Cargo de plataforma no encontrado.');
      const statement = await statementIn(payment.statementId, transaction);
      if (result.paymentId !== String(payment.id) || result.currency !== 'PEN' || cents(result.amount) !== cents(Number(payment.amount))
        || result.customerId !== payment.providerCustomerId || (!result.id && result.status !== 'FAILED')
        || (payment.providerReference && payment.providerReference !== result.id)) throw ApiError.conflict('El cargo de la pasarela no coincide con la liquidación. Requiere conciliación.');
      if (payment.status === 'SUCCEEDED') return { statement, payment };
      if (payment.status === 'FAILED' && result.status !== 'FAILED') throw ApiError.conflict('La pasarela cambió un cargo ya rechazado. Revisa antes de emitir otro pago.');
      if (payment.status === 'FAILED') return { statement, payment };
      payment.providerReference = result.id; payment.status = result.status; payment.failureReason = result.failureReason;
      if (result.status === 'SUCCEEDED') {
        if (statement.status !== 'ISSUED') throw ApiError.conflict('La liquidación ya fue cancelada con otro pago. Revisa el cargo.');
        payment.successfulStatementId = statement.id; payment.paidAt = now; payment.nextRetryAt = null;
        statement.status = 'PAID'; statement.paidAt = now;
        await statement.save({ transaction });
        await payment.save({ transaction });
        await allocateToOrders(statement, Number(payment.amount), transaction, payment);
      } else {
        payment.nextRetryAt = result.status === 'FAILED' ? retryAt(payment.attemptNumber, now) : null;
        await payment.save({ transaction });
      }
      return { statement, payment };
    });
    if (result.status === 'SUCCEEDED') await notify(resultInfo.statement, 'PAID', `Liquidación ${resultInfo.statement.period} pagada`, `Cargo mensual confirmado por S/ ${result.amount.toFixed(2)}.`);
    if (result.status === 'FAILED') await notify(resultInfo.statement, 'FAILED', 'No se pudo cobrar la comisión mensual', result.failureReason ?? 'Actualiza la tarjeta de la empresa o realiza un pago manual verificado.', String(resultInfo.payment.attemptNumber));
  },

  async reconcilePayment(id: number, now = new Date()) {
    const payment = await PlatformCommissionPayment.findByPk(id);
    if (!payment || payment.status !== 'PENDING' || payment.source !== 'AUTOMATIC') return;
    const statement = await PlatformCommissionStatement.findByPk(payment.statementId);
    if (!statement) return;
    try {
      let result = payment.providerReference ? await platformBillingProvider.retrieve(payment.providerReference) : await platformBillingProvider.find(payment.id);
      // Never recreate an uncertain charge after Stripe's idempotency retention.
      if (!result && now.getTime() - payment.createdAt.getTime() < 23 * 60 * 60 * 1000) result = await platformBillingProvider.charge({
        paymentId: payment.id, statementId: statement.id, period: statement.period, amount: Number(payment.amount),
        customerId: payment.providerCustomerId!, paymentMethodId: payment.paymentMethodId!, idempotencyKey: payment.idempotencyKey,
      });
      if (result) await this.applyProviderResult(id, result, now);
      else await PlatformCommissionPayment.update({ failureReason: 'Cargo sin confirmación de la pasarela. Requiere conciliación; no se emitirá otro cargo.' }, { where: { id, status: 'PENDING' } });
    } catch {
      await PlatformCommissionPayment.update({ failureReason: 'No se pudo confirmar el resultado con la pasarela. El cargo sigue pendiente para evitar duplicados.' }, { where: { id, status: 'PENDING' } });
      await notify(statement, 'REVIEW', 'Cargo mensual pendiente de confirmación', 'Estamos conciliando con la pasarela. No registres otro pago hasta conocer el resultado.');
    }
  },

  async webhook(body: Buffer, signature?: string) {
    const event = platformBillingProvider.webhook(body, signature);
    if (event.setupSessionId) {
      const account = await PlatformBillingAccount.findByPk(1);
      if (account?.setupNonce && account.setupSessionId === event.setupSessionId) await this.completeCardSetup(event.setupSessionId);
    }
    if (event.paymentId && event.providerReference) {
      const payment = await PlatformCommissionPayment.findByPk(event.paymentId);
      if (payment && payment.source === 'AUTOMATIC') await this.applyProviderResult(payment.id, await platformBillingProvider.retrieve(event.providerReference));
    }
  },

  async run(now = new Date()) {
    await this.closeDue(null, now);
    if (billingProviderConfiguration().configured) {
      const pending = await PlatformCommissionPayment.findAll({ where: { source: 'AUTOMATIC', status: 'PENDING' }, limit: 100 });
      for (const payment of pending) await this.reconcilePayment(payment.id, now);
    }
    const statements = await PlatformCommissionStatement.findAll({ where: { status: 'ISSUED' }, order: [['period', 'ASC']] });
    const account = await PlatformBillingAccount.findByPk(1);
    for (const statement of statements) {
      if (statement.dueAt < now) await notify(statement, 'OVERDUE', `Liquidación ${statement.period} vencida`, `Saldo pendiente: S/ ${Number(statement.amountDue).toFixed(2)}. Revisa los medios de pago en Comisiones.`);
      if (!account?.autoChargeEnabled || !account.autoChargeFromPeriod || statement.period < account.autoChargeFromPeriod
        || chargeDate(statement) > now || !billingProviderConfiguration().configured) continue;
      try { await this.charge(statement.id, now); }
      catch (error) { if (!(error instanceof ApiError && error.statusCode === 409)) logger.error('No se pudo procesar la liquidación mensual', { statementId: statement.id }); }
    }
  },
};
