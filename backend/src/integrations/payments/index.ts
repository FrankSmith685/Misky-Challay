import { env, isProduction } from '@config/env';
import { logger } from '@config/logger';
import { PAYMENT_PROVIDER } from '@config/constants';
import { ApiError } from '@shared/errors/ApiError';
import { MockProvider } from './mock.provider';
import { StripeProvider } from './stripe.provider';
import { MercadoPagoProvider } from './mercadopago.provider';
import { CulqiProvider } from './culqi.provider';
import type { PaymentProvider } from './payment.provider';

let provider: PaymentProvider | null = null;
let legacyStripe: StripeProvider | null = null;

export const getCheckoutProviderName = () => {
  if (env.CULQI_SECRET_KEY) return PAYMENT_PROVIDER.CULQI;
  if (env.MERCADOPAGO_ACCESS_TOKEN) return PAYMENT_PROVIDER.MERCADOPAGO;
  return isProduction ? null : 'mock';
};

/** Pasarela que puede abrir nuevos cobros de la tienda. */
export const getPaymentProvider = (): PaymentProvider => {
  if (provider) return provider;

  const checkoutProvider = getCheckoutProviderName();
  if (checkoutProvider === PAYMENT_PROVIDER.CULQI) {
    provider = new CulqiProvider();
    logger.success(`Pagos: Culqi (${env.CULQI_SECRET_KEY?.startsWith('sk_live') ? 'LIVE' : 'test'})`);
    return provider;
  }

  if (checkoutProvider === PAYMENT_PROVIDER.MERCADOPAGO) {
    provider = new MercadoPagoProvider();
    logger.success(`Pagos: Mercado Pago (${env.MERCADOPAGO_MODE === 'live' ? 'LIVE' : 'test'})`);
    return provider;
  }

  if (!checkoutProvider) {
    throw ApiError.unprocessable('El pago en línea no está configurado');
  }

  provider = new MockProvider();
  logger.warn('Pagos: SIMULADOR local (configura Culqi o Mercado Pago para cobrar)');
  return provider;
};

/** Conserva el acceso a las operaciones de una pasarela retirada para sus cobros ya registrados. */
export const getPaymentProviderFor = (
  name: string,
): Omit<PaymentProvider, 'createCheckout' | 'createCharge'> | null => {
  if (name === getCheckoutProviderName()) return getPaymentProvider();
  if (name === PAYMENT_PROVIDER.STRIPE && env.STRIPE_SECRET_KEY) {
    return legacyStripe ??= new StripeProvider();
  }
  return null;
};

export type { PaymentProvider } from './payment.provider';
