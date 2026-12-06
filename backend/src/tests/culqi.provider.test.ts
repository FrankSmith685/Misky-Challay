import assert from 'node:assert/strict';
import { test } from 'node:test';

test('Culqi crea un checkout interno, cobra el token y autentica el webhook', async () => {
  process.env.NODE_ENV = 'test';
  process.env.CULQI_PUBLIC_KEY = 'pk_test_local';
  process.env.CULQI_SECRET_KEY = 'sk_test_local';
  process.env.CULQI_WEBHOOK_USERNAME = 'dulceflow';
  process.env.CULQI_WEBHOOK_PASSWORD = 'webhook-password';
  process.env.STRIPE_SECRET_KEY = '';
  process.env.STRIPE_WEBHOOK_SECRET = '';
  process.env.MERCADOPAGO_ACCESS_TOKEN = '';
  process.env.MERCADOPAGO_WEBHOOK_SECRET = '';
  process.env.MERCADOPAGO_MODE = '';
  const { CulqiProvider } = await import('../integrations/payments/culqi.provider');
  const provider = new CulqiProvider();
  const originalFetch = globalThis.fetch;
  const requests: Array<{ url: string; method: string; body?: Record<string, unknown> }> = [];
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    const method = init?.method ?? 'GET';
    const body = init?.body ? JSON.parse(String(init.body)) as Record<string, unknown> : undefined;
    requests.push({ url, method, body });
    if (method === 'POST' && url.endsWith('/v2/charges')) {
      return Response.json({
        id: 'chr_test_local_charge', amount: 1250, currency_code: 'PEN',
        source: { object: 'card', type: 'card' }, metadata: { payment_id: '9' },
      }, { status: 201 });
    }
    if (method === 'POST' && url.endsWith('/v2/refunds')) {
      return Response.json({ id: 'ref_test_local', status: 'Completa' }, { status: 201 });
    }
    return Response.json({
      id: 'chr_test_local_charge', amount: 1250, currency_code: 'PEN',
      source: { object: 'card', type: 'card' }, metadata: { payment_id: '9' },
    });
  };

  try {
    const checkout = await provider.createCheckout({
      orderId: 10, orderNumber: 'DF-TEST-1', amount: 12.5, currency: 'PEN',
      description: 'Pedido de prueba', idempotencyKey: 'payment-9',
      successUrl: 'http://localhost:5174/checkout/confirmacion?pedido=DF-TEST-1',
      cancelUrl: 'http://localhost:5174/checkout/confirmacion?pedido=DF-TEST-1&pago=cancelado',
    });
    assert.match(checkout.checkoutUrl, /\/checkout\/culqi\?pedido=DF-TEST-1/);
    assert.match(checkout.providerReference, /^culqi_intent_10_/);
    assert.equal(requests.length, 0, 'crear el checkout no debe cobrar todavía');

    const charge = await provider.createCharge({
      paymentId: 9, orderId: 10, orderNumber: 'DF-TEST-1', amount: 12.5, currency: 'PEN',
      customerEmail: 'review@culqi.com', description: 'Pedido de prueba', sourceId: 'tkn_test_local',
      idempotencyKey: 'payment-9',
    });
    assert.ok(charge.outcome);
    assert.equal(charge.outcome.kind, 'PAID');
    if (charge.outcome.kind !== 'PAID') throw new Error('El cargo de prueba no resulto pagado');
    assert.equal(charge.outcome.providerReference, 'chr_test_local_charge');
    assert.equal(requests[0].body?.amount, 1250);
    assert.equal((requests[0].body?.metadata as Record<string, unknown>).payment_id, '9');

    const authorization = `Basic ${Buffer.from('dulceflow:webhook-password').toString('base64')}`;
    const webhook = await provider.parseWebhook(
      Buffer.from(JSON.stringify({ id: 'evt_test_charge', type: 'charge.creation.succeeded', data: { id: 'chr_test_local_charge' } })),
      authorization,
    );
    assert.equal(webhook.kind, 'PAID');
    if (webhook.kind !== 'PAID') throw new Error('El webhook de prueba no resulto pagado');
    assert.deepEqual(webhook, {
      kind: 'PAID', eventId: 'evt_test_charge', eventType: 'charge.creation.succeeded',
      providerReference: 'chr_test_local_charge', paymentId: 9, method: 'card', amount: 12.5, currency: 'PEN',
    });
    await assert.rejects(
      provider.parseWebhook(Buffer.from('{}'), 'Basic invalid'),
      /Autenticacion del webhook de Culqi invalida/,
    );

    const refund = await provider.refund({ providerReference: 'chr_test_local_charge', amount: 12.5, reason: 'Prueba' });
    assert.deepEqual(refund, { providerReference: 'ref_test_local', succeeded: true });
  } finally {
    globalThis.fetch = originalFetch;
  }
});
