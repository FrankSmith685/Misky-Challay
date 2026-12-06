import assert from 'node:assert/strict';
import { test } from 'node:test';
import Stripe from 'stripe';

test('la tarjeta de la empresa usa una cuenta separada, autorización sin cargo y cobro exacto idempotente', async (context) => {
  process.env.NODE_ENV = 'test';
  process.env.PLATFORM_BILLING_PROVIDER = 'stripe';
  process.env.PLATFORM_BILLING_STRIPE_SECRET_KEY = 'sk_test_platform_billing_test';
  process.env.PLATFORM_BILLING_STRIPE_WEBHOOK_SECRET = 'whsec_platform_billing_test';
  process.env.PLATFORM_BILLING_LIVE_ENABLED = 'false';
  const { platformBillingProvider: provider, billingProviderConfiguration } = await import('../modules/cakes/platformBilling.provider');
  assert.equal(billingProviderConfiguration().configured, true);
  assert.equal(billingProviderConfiguration().mode, 'test');
  const originalFetch = globalThis.fetch;
  const calls: Array<{ path: string; method: string; body: URLSearchParams; key: string | null }> = [];
  let scenario = 'success';
  const intent = (status = 'succeeded') => ({ id: 'pi_commission_10', object: 'payment_intent', amount: 15000, currency: 'pen', status,
    customer: 'cus_platform', metadata: { purpose: 'platform_commission', platformBillingPaymentId: '10', statementId: '1' } });
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    assert.equal(url.origin, 'https://api.stripe.com');
    const body = new URLSearchParams(String(init?.body ?? ''));
    const headers = new Headers(init?.headers);
    assert.equal(headers.get('authorization'), 'Bearer sk_test_platform_billing_test');
    calls.push({ path: url.pathname, method: init?.method ?? 'GET', body, key: headers.get('idempotency-key') });
    if (url.pathname === '/v1/customers') return Response.json({ id: 'cus_platform' });
    if (url.pathname === '/v1/checkout/sessions') return Response.json({ id: 'cs_test_setup', url: 'https://checkout.stripe.com/test-setup' });
    if (url.pathname === '/v1/checkout/sessions/cs_test_setup') return Response.json({ id: 'cs_test_setup', status: 'complete', customer: 'cus_platform', metadata: { purpose: 'platform_commission', nonce: scenario === 'wrong-nonce' ? 'other' : 'nonce-test' },
      setup_intent: { id: 'seti_test', status: 'succeeded', metadata: { nonce: 'nonce-test' }, payment_method: { id: 'pm_platform', type: 'card', customer: 'cus_platform', card: { brand: 'visa', last4: '4242' } } } });
    if (url.pathname === '/v1/payment_intents' && scenario === 'minimum') return Response.json({ error: { type: 'invalid_request_error', message: 'Amount too small', code: 'amount_too_small' } }, { status: 400 });
    if (url.pathname === '/v1/payment_intents' && scenario === 'challenge') return Response.json({ error: { type: 'card_error', message: 'Authentication required', code: 'authentication_required', payment_intent: intent('requires_action') } }, { status: 402 });
    if (url.pathname === '/v1/payment_intents') return Response.json(intent());
    if (url.pathname === '/v1/payment_intents/pi_commission_10') return Response.json(intent(scenario === 'challenge' ? 'requires_action' : 'succeeded'));
    if (url.pathname === '/v1/payment_intents/pi_commission_10/cancel') return Response.json(intent('canceled'));
    if (url.pathname === '/v1/payment_intents/search') return Response.json({ object: 'search_result', data: [intent()], has_more: false });
    throw new Error(`Petición de prueba no prevista: ${url.pathname}`);
  };
  try {
    await context.test('vincula la tarjeta en Checkout setup sin crear un pago', async () => {
      const setup = await provider.setup({ email: 'empresa@example.test', nonce: 'nonce-test', customerId: null });
      assert.equal(setup.sessionId, 'cs_test_setup'); assert.equal(setup.customerId, 'cus_platform');
      const call = calls.find((entry) => entry.path === '/v1/checkout/sessions')!;
      assert.equal(call.body.get('mode'), 'setup'); assert.equal(call.body.get('customer'), 'cus_platform');
      assert.equal(call.body.get('metadata[nonce]'), 'nonce-test');
      assert.equal(calls.some((entry) => entry.path === '/v1/payment_intents'), false);
      assert.deepEqual(await provider.completeSetup('cs_test_setup', 'nonce-test', 'cus_platform'), { paymentMethodId: 'pm_platform', brand: 'visa', last4: '4242' });
      scenario = 'wrong-nonce'; await assert.rejects(provider.completeSetup('cs_test_setup', 'nonce-test', 'cus_platform')); scenario = 'success';
    });
    await context.test('cobra el total de la liquidación fuera de sesión con clave estable', async () => {
      const charge = await provider.charge({ paymentId: 10, statementId: 1, period: '2026-10', amount: 150, customerId: 'cus_platform', paymentMethodId: 'pm_platform', idempotencyKey: 'platform-statement-1-attempt-1' });
      assert.equal(charge.status, 'SUCCEEDED'); assert.equal(charge.amount, 150); assert.equal(charge.paymentId, '10');
      const call = calls.find((entry) => entry.path === '/v1/payment_intents')!;
      assert.equal(call.body.get('amount'), '15000'); assert.equal(call.body.get('currency'), 'pen');
      assert.equal(call.body.get('off_session'), 'true'); assert.equal(call.key, 'platform-statement-1-attempt-1');
      assert.equal((await provider.find(10))?.id, 'pi_commission_10');
    });
    await context.test('una tarjeta que exige autenticación no queda como pagada', async () => {
      scenario = 'challenge';
      const charge = await provider.charge({ paymentId: 10, statementId: 1, period: '2026-10', amount: 150, customerId: 'cus_platform', paymentMethodId: 'pm_platform', idempotencyKey: 'platform-statement-1-attempt-2' });
      assert.equal(charge.status, 'FAILED'); assert.match(charge.failureReason!, /autenticación/);
      assert.ok(calls.find((entry) => entry.path.endsWith('/cancel'))); scenario = 'success';
    });
    await context.test('un importe menor al mínimo se rechaza sin bloquear el pago manual', async () => {
      scenario = 'minimum';
      const charge = await provider.charge({ paymentId: 10, statementId: 1, period: '2026-10', amount: 0.01, customerId: 'cus_platform', paymentMethodId: 'pm_platform', idempotencyKey: 'platform-small' });
      assert.equal(charge.status, 'FAILED'); assert.equal(charge.id, null); assert.match(charge.failureReason!, /mínimo/); scenario = 'success';
    });
    await context.test('el webhook exige una firma válida de la cuenta de plataforma', () => {
      const payload = JSON.stringify({ id: 'evt_platform', object: 'event', type: 'payment_intent.succeeded', data: { object: intent() } });
      const signature = Stripe.webhooks.generateTestHeaderString({ payload, secret: 'whsec_platform_billing_test' });
      assert.deepEqual(provider.webhook(Buffer.from(payload), signature), { paymentId: 10, providerReference: 'pi_commission_10' });
      assert.throws(() => provider.webhook(Buffer.from(payload), 'bad-signature'));
      assert.throws(() => provider.webhook(Buffer.from(payload)));
    });
  } finally { globalThis.fetch = originalFetch; }
});
