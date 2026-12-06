import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cents, dueForPeriod, monthInLima, normalizedReference, paymentAccruals, periodEnd, retryAt, shiftMonth, statementTotals, validPeriod } from '../modules/cakes/platformBilling.math';

test('Yape, Plin y tarjeta generan una sola comisión mensual de 1500 por 10000 cobrados', () => {
  const totals = statementTotals([
    { kind: 'PAYMENT', method: 'YAPE', baseAmount: 4000, commissionAmount: 600 },
    { kind: 'PAYMENT', method: 'PLIN', baseAmount: 2000, commissionAmount: 300 },
    { kind: 'PAYMENT', method: 'CARD', baseAmount: 4000, commissionAmount: 600 },
  ]);
  assert.equal(totals.baseAmount, 10000);
  assert.equal(totals.amountDue, 1500);
});
test('los anticipos y saldos conservan exactamente la comisión y excluyen delivery', () => {
  const entries = paymentAccruals(900, 1000, 0.15, [
    { sourceKey: 'deposit', amount: 500, occurredAt: new Date('2026-11-20T12:00:00-05:00'), method: 'YAPE', description: '' },
    { sourceKey: 'balance', amount: 500, occurredAt: new Date('2026-12-02T12:00:00-05:00'), method: 'CARD', description: '' },
  ]);
  assert.deepEqual(entries.map((entry) => [monthInLima(entry.occurredAt), entry.baseAmount, entry.commissionAmount]), [['2026-11', 450, 67.5], ['2026-12', 450, 67.5]]);
});
test('el redondeo acumulado no pierde centavos al dividir el pago', () => {
  const entries = paymentAccruals(100.01, 100.01, 0.15, [33.33, 33.33, 33.35, 20].map((amount, i) => ({ sourceKey: String(i), amount, occurredAt: new Date(), method: 'CASH', description: '' })));
  assert.equal(entries.reduce((total, entry) => total + cents(entry.baseAmount), 0), 10001);
  assert.equal(entries.reduce((total, entry) => total + cents(entry.commissionAmount), 0), 1500);
  assert.equal(entries[3].commissionAmount, 0);
});
test('las transferencias históricas se descuentan una sola vez', () => {
  const entries = [{ kind: 'PAYMENT' as const, method: 'YAPE', baseAmount: 1000, commissionAmount: 150 }, { kind: 'PREVIOUS_PAYMENT' as const, method: 'TRANSFER', baseAmount: 0, commissionAmount: -150 }];
  const totals = statementTotals(entries);
  assert.equal(totals.commissionAmount, 150); assert.equal(totals.previousPayments, 150); assert.equal(totals.amountDue, 0); assert.equal(totals.creditGenerated, 0);
});
test('una devolución posterior al cierre genera crédito que se consume en los próximos meses', () => {
  const december = statementTotals([{ kind: 'REFUND', method: 'YAPE', baseAmount: -400, commissionAmount: -60 }]);
  assert.equal(december.amountDue, 0); assert.equal(december.creditGenerated, 60);
  const january = statementTotals([{ kind: 'PAYMENT', method: 'PLIN', baseAmount: 200, commissionAmount: 30 }], december.creditBalance);
  assert.equal(january.amountDue, 0); assert.equal(january.creditApplied, 30); assert.equal(january.creditBalance, 30);
  const february = statementTotals([{ kind: 'PAYMENT', method: 'CARD', baseAmount: 1000, commissionAmount: 150 }], january.creditBalance);
  assert.equal(february.amountDue, 120); assert.equal(february.creditBalance, 0);
});
test('el corte mensual usa Lima y no UTC', () => {
  assert.equal(monthInLima(new Date('2026-12-01T04:59:59Z')), '2026-11');
  assert.equal(monthInLima(new Date('2026-12-01T05:00:00Z')), '2026-12');
  assert.equal(periodEnd('2026-11').toISOString(), '2026-12-01T05:00:00.000Z');
  assert.equal(dueForPeriod('2026-12').toISOString(), '2027-01-06T04:59:59.000Z');
  assert.equal(shiftMonth('2026-12', 1), '2027-01');
  assert.equal(validPeriod('2026-13'), false);
});
test('las referencias ignoran espacios y mayúsculas para impedir pagos duplicados', () => {
  assert.equal(normalizedReference('  op-123   banco  '), 'OP-123 BANCO');
});
test('los reintentos son limitados y no generan una cuarta cobranza', () => {
  const now = new Date('2026-12-05T14:00:00Z');
  assert.equal(retryAt(1, now)?.toISOString(), '2026-12-07T14:00:00.000Z');
  assert.equal(retryAt(2, now)?.toISOString(), '2026-12-08T14:00:00.000Z');
  assert.equal(retryAt(3, now), null);
});
