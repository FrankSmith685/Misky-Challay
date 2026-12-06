import Stripe from 'stripe';
import { env } from '@config/env';
import { ApiError } from '@shared/errors/ApiError';
import { cents } from './platformBilling.math';

export const billingProviderConfiguration = () => {
  const secret = env.PLATFORM_BILLING_STRIPE_SECRET_KEY;
  const live = Boolean(secret?.startsWith('sk_live_'));
  const configured = env.PLATFORM_BILLING_PROVIDER === 'stripe' && Boolean(secret && env.PLATFORM_BILLING_STRIPE_WEBHOOK_SECRET)
    && /^sk_(test|live)_/.test(secret ?? '') && secret !== env.STRIPE_SECRET_KEY
    && (!live || (env.NODE_ENV === 'production' && env.PLATFORM_BILLING_LIVE_ENABLED));
  return { provider: env.PLATFORM_BILLING_PROVIDER, configured, mode: configured ? live ? 'live' : 'test' : 'disabled' };
};
const stripeClient = () => {
  if (!billingProviderConfiguration().configured) throw ApiError.unprocessable('Configura la cuenta receptora de la plataforma antes de vincular una tarjeta.');
  return new Stripe(env.PLATFORM_BILLING_STRIPE_SECRET_KEY!, { httpClient: Stripe.createFetchHttpClient(), timeout: 20_000, maxNetworkRetries: 0 });
};

export type BillingCharge = { paymentId: number; statementId: number; period: string; amount: number; customerId: string; paymentMethodId: string; idempotencyKey: string };
export type BillingChargeResult = { id: string | null; status: 'PENDING' | 'SUCCEEDED' | 'FAILED'; amount: number; currency: string; paymentId: string; customerId: string; failureReason: string | null };
const shapeIntent = async (stripe: Stripe, original: Stripe.PaymentIntent): Promise<BillingChargeResult> => {
  // A challenge cannot be silently treated as a successful monthly charge.
  const intent = original.status === 'requires_action' ? await stripe.paymentIntents.cancel(original.id) : original;
  return { id: intent.id, status: intent.status === 'succeeded' ? 'SUCCEEDED'
    : ['canceled', 'requires_payment_method'].includes(intent.status) ? 'FAILED' : 'PENDING',
  amount: intent.amount / 100, currency: intent.currency.toUpperCase(), paymentId: intent.metadata.platformBillingPaymentId ?? '',
  customerId: typeof intent.customer === 'string' ? intent.customer : intent.customer?.id ?? '',
  failureReason: original.status === 'requires_action' ? 'La tarjeta requiere autenticación. Actualiza el medio de pago o paga la liquidación manualmente.'
    : intent.last_payment_error?.decline_code ? 'El banco rechazó el cargo. Revisa o cambia la tarjeta.' : intent.status === 'canceled' ? 'Cargo cancelado por la pasarela.' : null };
};

/** Hosted card setup: PAN/CVV never pass through this application. */
export const platformBillingProvider = {
  async setup(input: { email: string; nonce: string; customerId: string | null }) {
    const stripe = stripeClient();
    const customer = input.customerId ?? (await stripe.customers.create({ email: input.email, metadata: { purpose: 'platform_commission' } }, { idempotencyKey: `platform-billing-customer-${input.nonce}` })).id;
    const session = await stripe.checkout.sessions.create({ mode: 'setup', currency: 'pen', customer,
      payment_method_types: ['card'], client_reference_id: 'platform-commission-account-1',
      metadata: { purpose: 'platform_commission', nonce: input.nonce }, setup_intent_data: { metadata: { purpose: 'platform_commission', nonce: input.nonce } },
      success_url: `${env.FRONTEND_URL}/admin/tortas?seccion=commissions&billing=success&session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${env.FRONTEND_URL}/admin/tortas?seccion=commissions&billing=cancelled`,
      custom_text: { submit: { message: 'Autorizas el cobro mensual de la comisión acumulada de la plataforma según tu liquidación, desde el período aceptado. Puedes desactivarlo en el panel.' } },
    }, { idempotencyKey: `platform-billing-setup-${input.nonce}` });
    if (!session.url) throw ApiError.internal('La pasarela no devolvió el enlace para vincular la tarjeta.');
    return { customerId: customer, sessionId: session.id, url: session.url };
  },
  async completeSetup(sessionId: string, nonce: string, customerId: string) {
    const stripe = stripeClient();
    const session = await stripe.checkout.sessions.retrieve(sessionId, { expand: ['setup_intent.payment_method'] });
    const setup = session.setup_intent as Stripe.SetupIntent | null;
    const method = setup?.payment_method as Stripe.PaymentMethod | null;
    if (session.status !== 'complete' || session.metadata?.purpose !== 'platform_commission' || session.metadata.nonce !== nonce
      || session.customer !== customerId || setup?.status !== 'succeeded' || setup.metadata?.nonce !== nonce
      || method?.type !== 'card' || method.customer !== customerId) throw ApiError.conflict('La tarjeta todavía no tiene una autorización válida para esta cuenta.');
    return { paymentMethodId: method.id, brand: method.card?.brand ?? 'card', last4: method.card?.last4 ?? '' };
  },
  async charge(input: BillingCharge): Promise<BillingChargeResult> {
    const stripe = stripeClient();
    try {
      const result = await stripe.paymentIntents.create({ amount: cents(input.amount), currency: 'pen', customer: input.customerId,
        payment_method: input.paymentMethodId, off_session: true, confirm: true, payment_method_types: ['card'],
        description: `Comisión de plataforma · ${input.period}`, metadata: { purpose: 'platform_commission', platformBillingPaymentId: String(input.paymentId), statementId: String(input.statementId), period: input.period },
      }, { idempotencyKey: input.idempotencyKey });
      return shapeIntent(stripe, result);
    } catch (error) {
      const intent = (error as { payment_intent?: Stripe.PaymentIntent }).payment_intent;
      if (intent?.id) return shapeIntent(stripe, await stripe.paymentIntents.retrieve(intent.id));
      const rejection = error as { type?: string; statusCode?: number; code?: string };
      if (rejection.type === 'StripeInvalidRequestError' && rejection.statusCode === 400) return {
        id: null, status: 'FAILED', amount: input.amount, currency: 'PEN', paymentId: String(input.paymentId), customerId: input.customerId,
        failureReason: rejection.code === 'amount_too_small' ? 'El importe es menor al mínimo de la pasarela. Paga esta liquidación manualmente.'
          : 'La pasarela rechazó los datos del cargo antes de procesarlo. Revisa la configuración o paga manualmente.',
      };
      // A timeout may already have charged the card. Keep PENDING and reconcile.
      throw error;
    }
  },
  async retrieve(id: string) { const stripe = stripeClient(); return shapeIntent(stripe, await stripe.paymentIntents.retrieve(id)); },
  async find(paymentId: number) {
    const stripe = stripeClient();
    const results = await stripe.paymentIntents.search({ query: `metadata['purpose']:'platform_commission' AND metadata['platformBillingPaymentId']:'${paymentId}'`, limit: 2 });
    if (results.data.length > 1) throw ApiError.conflict('La pasarela tiene más de un cargo asociado. Revisa la conciliación.');
    return results.data[0] ? shapeIntent(stripe, results.data[0]) : null;
  },
  webhook(body: Buffer, signature?: string) {
    if (!signature) throw ApiError.badRequest('Falta la firma del webhook de facturación.');
    try {
      const event = stripeClient().webhooks.constructEvent(body, signature, env.PLATFORM_BILLING_STRIPE_WEBHOOK_SECRET!);
      if (event.type === 'checkout.session.completed') {
        const session = event.data.object as Stripe.Checkout.Session;
        return session.metadata?.purpose === 'platform_commission' ? { setupSessionId: session.id } : {};
      }
      if (event.type.startsWith('payment_intent.')) {
        const intent = event.data.object as Stripe.PaymentIntent;
        return intent.metadata.purpose === 'platform_commission' ? { paymentId: Number(intent.metadata.platformBillingPaymentId), providerReference: intent.id } : {};
      }
      return {};
    } catch { throw ApiError.badRequest('Firma del webhook de facturación inválida.'); }
  },
};
