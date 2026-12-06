import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';

test('liquidación mensual con MySQL real y pasarela simulada', { skip: process.env.BILLING_INTEGRATION_DB !== 'true' }, async (context) => {
  assert.match(process.env.DB_NAME ?? '', /^DulceFlow_billing_test_\d{8}$/);
  assert.match(process.env.DB_HOST ?? 'localhost', /^(localhost|127\.0\.0\.1)$/);
  process.env.PLATFORM_BILLING_PROVIDER = 'stripe';
  process.env.PLATFORM_BILLING_STRIPE_SECRET_KEY = 'sk_test_local_billing_fixture';
  process.env.PLATFORM_BILLING_STRIPE_WEBHOOK_SECRET = 'whsec_local_billing_fixture';
  context.mock.method(globalThis, 'fetch', async () => {
    throw new Error('La prueba de liquidación no envía solicitudes externas');
  });
  const models = await import('../database/models');
  const { sequelize, Branch, User, Order, OrderItem, Payment, Refund, CakeCommission, CakeCommissionSettlement,
    PlatformBillingAccount, PlatformCommissionStatement, PlatformCommissionMovement, PlatformCommissionPayment } = models;
  models.registerModels();
  const { platformBillingService: billing, BILLING_CONSENT_VERSION } = await import('../modules/cakes/platformBilling.service');
  const { cakeCommissionService } = await import('../modules/cakes/cakeCommission.service');
  const gateway = await import('../modules/cakes/platformBilling.provider');
  const branch = (await Branch.findOne())!;
  const actor = (await User.findOne({ where: { isSuperAdmin: true } }))!;
  assert.ok(branch && actor);
  const reset = async () => {
    await sequelize.transaction(async (transaction) => {
      await sequelize.query('SET FOREIGN_KEY_CHECKS=0', { transaction });
      try {
        for (const table of ['platform_commission_movements', 'platform_commission_payments', 'platform_commission_statements', 'platform_billing_accounts', 'cake_commission_settlements', 'cake_commissions', 'refunds', 'payments']) await sequelize.query(`DELETE FROM ${table}`, { transaction });
      } finally { await sequelize.query('SET FOREIGN_KEY_CHECKS=1', { transaction }); }
    });
  };
  const order = async (base: number, delivery = 0) => {
    const created = await Order.create({ orderNumber: `BILL-${randomUUID().slice(0, 12)}`, userId: null, branchId: branch.id,
      deliveryType: 'DELIVERY', subtotal: base, deliveryFee: delivery, grandTotal: base + delivery, status: 'CONFIRMED',
      placedAt: new Date('2026-09-10T12:00:00-05:00') });
    await OrderItem.create({ orderId: created.id, productId: null, variantId: null, productNameSnapshot: 'Producto de prueba', quantity: 1, unitPrice: base, lineTotal: base });
    return created;
  };
  const receive = async (target: InstanceType<typeof Order>, amount: number, method: string, date: string, stage: 'FULL' | 'DEPOSIT' | 'BALANCE' = 'FULL') => {
    const payment = await Payment.create({ payableId: target.id, provider: method.toLowerCase(), method, amount, status: 'SUCCEEDED', stage,
      idempotencyKey: randomUUID(), capturedAt: new Date(date), createdAt: new Date(date), updatedAt: new Date(date) });
    await sequelize.transaction(async (transaction) => { await cakeCommissionService.ensureForOrder(target, transaction); });
    return payment;
  };
  const initialize = () => billing.initialize();
  const automatic = async () => {
    await PlatformBillingAccount.update({ autoChargeEnabled: true, autoChargeFromPeriod: '2026-10', consentAcceptedAt: new Date(),
      consentVersion: BILLING_CONSENT_VERSION, paymentMethodId: 'pm_test', providerCustomerId: 'cus_test' }, { where: { id: 1 } });
  };
  const result = (payment: InstanceType<typeof PlatformCommissionPayment>, status: 'PENDING' | 'SUCCEEDED' | 'FAILED' = 'SUCCEEDED') => ({
    id: `pi_test_${payment.id}`, paymentId: String(payment.id), status, amount: Number(payment.amount), currency: 'PEN', customerId: 'cus_test', failureReason: status === 'FAILED' ? 'Rechazado en prueba' : null,
  });
  try {
    await context.test('suma todos los medios, excluye delivery y congela el cierre sin duplicarlo', async () => {
      await reset();
      await receive(await order(4000, 200), 4200, 'YAPE', '2026-10-20T10:00:00-05:00');
      await receive(await order(2000, 100), 2100, 'PLIN', '2026-10-21T10:00:00-05:00');
      await receive(await order(4000, 100), 4100, 'CARD', '2026-10-22T10:00:00-05:00');
      await initialize(); await initialize();
      assert.equal(await PlatformCommissionMovement.count(), 3);
      const [a, b] = await Promise.all([billing.issue('2026-10'), billing.issue('2026-10')]);
      assert.equal(a.id, b.id); assert.equal(Number(a.baseAmount), 10000); assert.equal(Number(a.amountDue), 1500);
      assert.equal(await PlatformCommissionStatement.count(), 1);
      await assert.rejects(billing.issue('2026-11', actor.id, new Date('2026-11-30T21:00:00-05:00')));
      const saved = JSON.stringify((await PlatformCommissionStatement.findByPk(a.id))!.toJSON());
      const commission = (await CakeCommission.findOne())!;
      await cakeCommissionService.adjust(commission.id, -100, 'Corrección posterior al cierre', actor.id);
      assert.equal(JSON.stringify((await PlatformCommissionStatement.findByPk(a.id))!.toJSON()), saved);
      assert.equal(Number((await PlatformCommissionMovement.findOne({ where: { statementId: null, kind: 'ADJUSTMENT' } }))!.commissionAmount), -15);
    });
    await context.test('anticipo en octubre y saldo en noviembre se liquidan en meses distintos', async () => {
      await reset(); const target = await order(900, 100);
      await receive(target, 500, 'YAPE', '2026-10-20T10:00:00-05:00', 'DEPOSIT'); await initialize();
      const october = await billing.issue('2026-10'); assert.equal(Number(october.amountDue), 67.5);
      await receive(target, 500, 'CARD', '2026-11-02T10:00:00-05:00', 'BALANCE');
      const november = await billing.issue('2026-11', actor.id, new Date('2026-12-01T05:00:00Z'));
      assert.equal(Number(november.amountDue), 67.5); assert.equal(Number((await PlatformCommissionStatement.findByPk(october.id))!.amountDue), 67.5);
    });
    await context.test('importa transferencias anteriores sin volver a cobrar y bloquea la liquidación vieja', async () => {
      await reset(); const target = await order(1000); await receive(target, 1000, 'PLIN', '2026-10-10T10:00:00-05:00');
      const commission = (await CakeCommission.findOne({ where: { orderId: target.id } }))!;
      await cakeCommissionService.liquidate(commission.id, actor.id, 'ANTERIOR-001', 150);
      await initialize();
      const statement = await billing.issue('2026-10');
      assert.equal(Number(statement.commissionAmount), 150);
      assert.equal(Number(statement.amountDue), 0);
      const transfer = (await PlatformCommissionMovement.findOne({ where: { kind: 'PREVIOUS_PAYMENT' } }))!;
      assert.equal(Number(transfer.commissionAmount), -150);
      await assert.rejects(cakeCommissionService.liquidate(commission.id, actor.id, 'ANOTHER', 1));
    });
    await context.test('el pago manual exige verificación e importe exacto y es idempotente', async () => {
      await reset(); await receive(await order(1000), 1000, 'YAPE', '2026-10-10T10:00:00-05:00'); await initialize();
      const statement = await billing.issue('2026-10');
      const input = { method: 'YAPE', reference: ' mensual-001 ', amount: 150, verified: true };
      await assert.rejects(billing.recordManual(statement.id, { ...input, verified: false }, actor.id));
      await assert.rejects(billing.recordManual(statement.id, { ...input, amount: 149.99 }, actor.id));
      await Promise.all([billing.recordManual(statement.id, input, actor.id), billing.recordManual(statement.id, { ...input, reference: 'MENSUAL-001' }, actor.id)]);
      assert.equal(await PlatformCommissionPayment.count({ where: { status: 'SUCCEEDED' } }), 1);
      assert.equal((await PlatformCommissionStatement.findByPk(statement.id))!.status, 'PAID');
      await assert.rejects(billing.recordManual(statement.id, { ...input, reference: 'OTRO-PAGO' }, actor.id));
      assert.equal(Number(await CakeCommissionSettlement.sum('amount')), 150);
      const paidCommission = (await CakeCommission.findOne())!;
      await cakeCommissionService.adjust(paidCommission.id, -100, 'Corrección tras el pago mensual', actor.id);
      assert.equal(Number((await PlatformCommissionStatement.findByPk(statement.id))!.amountDue), 150);
      assert.equal(Number((await PlatformCommissionMovement.findOne({ where: { kind: 'ADJUSTMENT', statementId: null } }))!.commissionAmount), -15);
    });
    await context.test('una devolución después del pago conserva el cierre y genera crédito para otro mes', async () => {
      await reset(); const target = await order(1000); const payment = await receive(target, 1000, 'PLIN', '2026-09-10T10:00:00-05:00'); await initialize();
      const september = await billing.issue('2026-09');
      await billing.recordManual(september.id, { method: 'PLIN', reference: 'SEPTIEMBRE-001', amount: 150, verified: true }, actor.id);
      await sequelize.transaction(async (transaction) => {
        await Refund.create({ paymentId: payment.id, amount: 400, reason: 'Devolución de prueba', status: 'SUCCEEDED', createdAt: new Date('2026-10-10T10:00:00-05:00'), updatedAt: new Date('2026-10-10T10:00:00-05:00') }, { transaction, silent: true });
        await cakeCommissionService.applyRefund(payment.id, 400, transaction);
      });
      const october = await billing.issue('2026-10');
      assert.equal(Number(october.creditGenerated), 60); assert.equal(Number(october.amountDue), 0);
      assert.equal(Number((await PlatformCommissionStatement.findByPk(september.id))!.amountDue), 150);
      await receive(await order(1000), 1000, 'CARD', '2026-11-10T10:00:00-05:00');
      const november = await billing.issue('2026-11', actor.id, new Date('2026-12-01T05:00:00Z'));
      assert.equal(Number(november.creditApplied), 60); assert.equal(Number(november.amountDue), 90);
      await billing.issue('2026-11', actor.id, new Date('2026-12-01T05:00:00Z'));
      assert.equal(Number((await PlatformBillingAccount.findByPk(1))!.creditBalance), 0);
      await billing.recordManual(november.id, { method: 'BANK_TRANSFER', reference: 'NOVIEMBRE-001', amount: 90, verified: true }, actor.id);
      const { cakeFinanceService } = await import('../modules/cakes/cakeFinance.service');
      const summary = await cakeFinanceService.platformSummary();
      assert.equal(summary.earned, 240); assert.equal(summary.received, 240);
    });
    await context.test('dos procesos automáticos producen un solo cargo y un solo recibo', async () => {
      await reset(); await receive(await order(1000), 1000, 'YAPE', '2026-10-10T10:00:00-05:00'); await initialize();
      const statement = await billing.issue('2026-10'); await automatic();
      context.mock.method(gateway.platformBillingProvider, 'find', async () => null);
      const remote = new Map();
      context.mock.method(gateway.platformBillingProvider, 'charge', async (input: import('../modules/cakes/platformBilling.provider').BillingCharge) => {
        if (!remote.has(input.idempotencyKey)) remote.set(input.idempotencyKey, result((await PlatformCommissionPayment.findByPk(input.paymentId))!));
        return remote.get(input.idempotencyKey);
      });
      await Promise.all([billing.charge(statement.id), billing.charge(statement.id)]);
      assert.equal(remote.size, 1); assert.equal(await PlatformCommissionPayment.count(), 1);
      assert.equal((await PlatformCommissionStatement.findByPk(statement.id))!.status, 'PAID');
      const recorded = (await PlatformCommissionPayment.findOne())!;
      await billing.applyProviderResult(recorded.id, result(recorded));
      assert.equal(Number(await CakeCommissionSettlement.sum('amount')), 150);
    });
    await context.test('un timeout bloquea otro pago y se concilia sin emitir un segundo cargo', async () => {
      await reset(); await receive(await order(1000), 1000, 'CARD', '2026-10-10T10:00:00-05:00'); await initialize();
      const statement = await billing.issue('2026-10'); await automatic();
      context.mock.method(gateway.platformBillingProvider, 'find', async () => null);
      context.mock.method(gateway.platformBillingProvider, 'charge', async () => { throw new Error('Network timeout after capture'); });
      await billing.charge(statement.id);
      const pending = (await PlatformCommissionPayment.findOne())!;
      assert.equal(pending.status, 'PENDING');
      await assert.rejects(billing.recordManual(statement.id, { method: 'YAPE', reference: 'DUPLICATE', amount: 150, verified: true }, actor.id));
      context.mock.method(gateway.platformBillingProvider, 'find', async () => result(pending));
      await billing.reconcilePayment(pending.id);
      assert.equal((await PlatformCommissionStatement.findByPk(statement.id))!.status, 'PAID');
      assert.equal(await PlatformCommissionPayment.count(), 1);
    });
    await context.test('rechaza confirmaciones con importe, moneda, cliente o referencia incorrectos', async () => {
      await reset(); await receive(await order(1000), 1000, 'CARD', '2026-10-10T10:00:00-05:00'); await initialize();
      const statement = await billing.issue('2026-10'); await automatic();
      const payment = await PlatformCommissionPayment.create({ statementId: statement.id, source: 'AUTOMATIC', method: 'CARD', status: 'PENDING', amount: 150,
        idempotencyKey: randomUUID(), attemptNumber: 1, providerCustomerId: 'cus_test', paymentMethodId: 'pm_test', providerReference: 'pi_expected' });
      for (const change of [{ amount: 1 }, { currency: 'USD' }, { customerId: 'cus_other' }, { paymentId: '999999' }, { id: 'pi_other' }]) await assert.rejects(billing.applyProviderResult(payment.id, { ...result(payment), id: 'pi_expected', ...change }));
      assert.equal((await PlatformCommissionStatement.findByPk(statement.id))!.status, 'ISSUED');
    });
    await context.test('un resultado incierto de más de 23 horas nunca vuelve a crear un cargo', async () => {
      await reset(); await receive(await order(1000), 1000, 'CARD', '2026-10-10T10:00:00-05:00'); await initialize();
      const statement = await billing.issue('2026-10'); await automatic();
      const payment = await PlatformCommissionPayment.create({ statementId: statement.id, source: 'AUTOMATIC', method: 'CARD', status: 'PENDING', amount: 150,
        idempotencyKey: randomUUID(), attemptNumber: 1, providerCustomerId: 'cus_test', paymentMethodId: 'pm_test', createdAt: new Date(Date.now() - 25 * 3600000) });
      context.mock.method(gateway.platformBillingProvider, 'find', async () => null);
      let creates = 0;
      context.mock.method(gateway.platformBillingProvider, 'charge', async () => { creates++; throw new Error('No debe crear otro cargo'); });
      await billing.reconcilePayment(payment.id);
      assert.equal(creates, 0); assert.equal((await PlatformCommissionPayment.findByPk(payment.id))!.status, 'PENDING');
    });
    await context.test('rechazos confirmados permiten tres intentos y webhooks repetidos no cambian la fecha', async () => {
      await reset(); await receive(await order(1000), 1000, 'CARD', '2026-10-10T10:00:00-05:00'); await initialize();
      const statement = await billing.issue('2026-10'); await automatic();
      context.mock.method(gateway.platformBillingProvider, 'find', async () => null);
      context.mock.method(gateway.platformBillingProvider, 'charge', async (input: import('../modules/cakes/platformBilling.provider').BillingCharge) => result((await PlatformCommissionPayment.findByPk(input.paymentId))!, 'FAILED'));
      await billing.charge(statement.id);
      const first = (await PlatformCommissionPayment.findOne())!;
      const scheduled = first.nextRetryAt!.getTime();
      await billing.applyProviderResult(first.id, result(first, 'FAILED'), new Date(Date.now() + 3600000));
      assert.equal((await PlatformCommissionPayment.findByPk(first.id))!.nextRetryAt!.getTime(), scheduled);
      await assert.rejects(billing.charge(statement.id));
      await billing.charge(statement.id, new Date(), true); await billing.charge(statement.id, new Date(), true);
      await assert.rejects(billing.charge(statement.id, new Date(), true));
      assert.equal(await PlatformCommissionPayment.count(), 3);
      await billing.recordManual(statement.id, { method: 'BANK_TRANSFER', reference: 'PAGO-DESPUES-RECHAZO', amount: 150, verified: true }, actor.id);
      assert.equal((await PlatformCommissionStatement.findByPk(statement.id))!.status, 'PAID');
    });
    await context.test('la autorización del mes actual no cobra deudas anteriores', async () => {
      await reset(); await receive(await order(1000), 1000, 'YAPE', '2026-10-10T10:00:00-05:00'); await initialize();
      const statement = await billing.issue('2026-10'); await automatic();
      await PlatformBillingAccount.update({ autoChargeFromPeriod: '2026-11' }, { where: { id: 1 } });
      await assert.rejects(billing.charge(statement.id)); assert.equal(await PlatformCommissionPayment.count(), 0);
    });
    await context.test('desactivar la autorización impide cargos y callbacks de vínculos anteriores', async () => {
      await reset(); await receive(await order(1000), 1000, 'YAPE', '2026-10-10T10:00:00-05:00'); await initialize();
      const statement = await billing.issue('2026-10'); await automatic();
      await PlatformBillingAccount.update({ setupNonce: 'old', setupSessionId: 'cs_test_old' }, { where: { id: 1 } });
      await billing.disableAutomatic();
      await assert.rejects(billing.charge(statement.id)); await assert.rejects(billing.completeCardSetup('cs_test_old'));
      assert.equal(await PlatformCommissionPayment.count(), 0);
    });
  } finally { context.mock.restoreAll(); await sequelize.close(); }
});
