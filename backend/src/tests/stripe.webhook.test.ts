import assert from 'node:assert/strict';
import { test } from 'node:test';
import Stripe from 'stripe';

test('Culqi abre los cobros nuevos y los webhooks históricos de Stripe siguen verificándose', async () => {
  const secret = 'whsec_test_dulceflow';
  process.env.NODE_ENV = 'test';
  process.env.STRIPE_SECRET_KEY = 'sk_test_dulceflow';
  process.env.STRIPE_WEBHOOK_SECRET = secret;
  process.env.CULQI_PUBLIC_KEY = 'pk_test_dulceflow';
  process.env.CULQI_SECRET_KEY = 'sk_test_dulceflow_culqi';
  process.env.CULQI_WEBHOOK_USERNAME = 'dulceflow';
  process.env.CULQI_WEBHOOK_PASSWORD = 'webhook-password';
  process.env.MERCADOPAGO_ACCESS_TOKEN = '';
  process.env.MERCADOPAGO_WEBHOOK_SECRET = '';
  process.env.MERCADOPAGO_MODE = 'test';

  const { getCheckoutProviderName, getPaymentProvider, getPaymentProviderFor } = await import('../integrations/payments');
  assert.equal(getCheckoutProviderName(), 'culqi');
  assert.equal(getPaymentProvider().name, 'culqi');
  const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);
  const provider = getPaymentProviderFor('stripe');
  assert.ok(provider);
  assert.equal(provider.name, 'stripe');
  const parse = async (type: string, paymentStatus: string) => {
    const payload = JSON.stringify({
      id: `evt_${type}_${paymentStatus}`,
      type,
      data: { object: { id: 'cs_test_cake', payment_status: paymentStatus, payment_method_types: ['card'] } },
    });
    const signature = stripe.webhooks.generateTestHeaderString({ payload, secret });
    return provider.parseWebhook(Buffer.from(payload), signature);
  };

  assert.equal((await parse('checkout.session.completed', 'unpaid')).kind, 'IGNORED');
  assert.deepEqual(await parse('checkout.session.async_payment_succeeded', 'paid'), {
    kind: 'PAID',
    eventId: 'evt_checkout.session.async_payment_succeeded_paid',
    eventType: 'checkout.session.async_payment_succeeded',
    providerReference: 'cs_test_cake',
    method: 'card',
  });
  assert.equal((await parse('checkout.session.async_payment_failed', 'unpaid')).kind, 'FAILED');
  await assert.rejects(
    async () => provider.parseWebhook(Buffer.from('{}'), 'firma-invalida'),
    /Firma del webhook invalida/,
  );
});
