import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assertPriceConfirmation, type PriceConfirmation } from '../modules/checkout/priceConfirmation';
import { placeSchema } from '../modules/checkout/checkout.validation';

const confirmed: PriceConfirmation = {
  items: [{ productId: 14, variantId: 41, quantity: 1, unitPrice: 160, lineTotal: 160 }],
  subtotal: 160, deliveryFee: 10, discountTotal: 5, walletAmount: 15, grandTotal: 150,
  paymentPlan: 'FULL', amountDueNow: 150,
};
const plan = { paymentPlan: 'FULL' as const, depositAmount: 150 };

test('acepta exactamente el desglose confirmado, sin volver a sumar extras ni IGV', () => {
  assert.doesNotThrow(() => assertPriceConfirmation(confirmed, confirmed, plan));
  assert.doesNotThrow(() => assertPriceConfirmation({ ...confirmed, grandTotal: 150.00000001 }, confirmed, plan));
});
for (const key of ['subtotal', 'deliveryFee', 'discountTotal', 'walletAmount', 'grandTotal'] as const) {
  test(`bloquea cambios en ${key} antes de cobrar`, () => {
    assert.throws(() => assertPriceConfirmation(confirmed, { ...confirmed, [key]: confirmed[key] + 1 }, plan),
      { code: 'PRICE_CHANGED', statusCode: 409 });
  });
}
test('compara cada producto aunque el total del pedido no cambie', () => {
  assert.throws(() => assertPriceConfirmation(confirmed, { ...confirmed, items: [{ ...confirmed.items[0], unitPrice: 181, lineTotal: 181 }] }, plan), { code: 'PRICE_CHANGED' });
  assert.throws(() => assertPriceConfirmation(confirmed, { ...confirmed, items: [] }, plan), { code: 'PRICE_CHANGED' });
  assert.throws(() => assertPriceConfirmation(confirmed, { ...confirmed, items: [{ ...confirmed.items[0], variantId: 42 }] }, plan), { code: 'PRICE_CHANGED' });
});
test('verifica el anticipo y el plan de pago además del total', () => {
  const deposit = { ...confirmed, paymentPlan: 'DEPOSIT_BALANCE' as const, amountDueNow: 75 };
  assert.doesNotThrow(() => assertPriceConfirmation(deposit, confirmed, { paymentPlan: 'DEPOSIT_BALANCE', depositAmount: 75 }));
  assert.throws(() => assertPriceConfirmation(deposit, confirmed, { paymentPlan: 'DEPOSIT_BALANCE', depositAmount: 80 }), { code: 'PRICE_CHANGED' });
  assert.throws(() => assertPriceConfirmation(deposit, confirmed, plan), { code: 'PRICE_CHANGED' });
});
test('conserva compatibilidad con clientes anteriores que no enviaban la confirmación', () => {
  assert.doesNotThrow(() => assertPriceConfirmation(undefined, confirmed, plan));
});
test('HTTP conserva la confirmación y rechaza importes inválidos', () => {
  const body = {
    items: [{ productId: 14, variantId: 41, quantity: 1 }], deliveryType: 'PICKUP', branchId: 1,
    idempotencyKey: 'price-test-only', termsAccepted: true, termsVersion: 1, priceConfirmation: confirmed,
  };
  assert.deepEqual(placeSchema.parse({ body }).body.priceConfirmation, confirmed);
  assert.equal(placeSchema.safeParse({ body: { ...body, priceConfirmation: { ...confirmed, grandTotal: -1 } } }).success, false);
});
