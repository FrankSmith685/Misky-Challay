import crypto from 'node:crypto';
import { env } from '@config/env';
import { ApiError } from '@shared/errors/ApiError';
import type {
  CreateChargeInput,
  CreateChargeResult,
  CreateCheckoutInput,
  CreateCheckoutResult,
  CulqiAuthentication3DS,
  PaymentProvider,
  RefundInput,
  RefundResult,
  WebhookContext,
  WebhookOutcome,
} from './payment.provider';

const API_ORIGIN = 'https://api.culqi.com';

interface CulqiCharge {
  id?: string;
  object?: string;
  amount?: number;
  currency_code?: string;
  outcome?: { type?: string; user_message?: string; merchant_message?: string };
  source?: { object?: string; type?: string };
  metadata?: Record<string, unknown>;
}

interface CulqiRequestResult<T> {
  status: number;
  payload: T | null;
}

interface CulqiOrder {
  id?: string;
  amount?: number;
  currency_code?: string;
  state?: string;
  metadata?: Record<string, unknown>;
}

interface CulqiEvent {
  id?: string;
  type?: string;
  data?: unknown;
}

const cents = (amount: number): number => {
  if (!Number.isFinite(amount) || amount <= 0) throw ApiError.unprocessable('El importe del pago no es valido');
  return Math.round(amount * 100);
};

const paymentIdFrom = (metadata: Record<string, unknown> | undefined): number | undefined => {
  const value = metadata?.payment_id;
  const parsed = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : NaN;
  return Number.isInteger(parsed) && parsed > 0 ? parsed : undefined;
};

const safeIdempotencySuffix = (value: string): string =>
  crypto.createHash('sha256').update(value).digest('hex').slice(0, 20);

/** Culqi Panel permite proteger el webhook con Basic Auth. */
export const validateCulqiWebhookAuth = (header: string | undefined): void => {
  if (!header || !env.CULQI_WEBHOOK_USERNAME || !env.CULQI_WEBHOOK_PASSWORD) {
    throw ApiError.unauthorized('Faltan las credenciales del webhook de Culqi');
  }
  const match = /^Basic\s+(.+)$/i.exec(header);
  if (!match) throw ApiError.unauthorized('Autenticacion del webhook de Culqi invalida');
  let decoded: string;
  try {
    decoded = Buffer.from(match[1], 'base64').toString('utf8');
  } catch {
    throw ApiError.unauthorized('Autenticacion del webhook de Culqi invalida');
  }
  const expected = `${env.CULQI_WEBHOOK_USERNAME}:${env.CULQI_WEBHOOK_PASSWORD}`;
  const actual = Buffer.from(decoded);
  const wanted = Buffer.from(expected);
  if (actual.length !== wanted.length || !crypto.timingSafeEqual(actual, wanted)) {
    throw ApiError.unauthorized('Autenticacion del webhook de Culqi invalida');
  }
};

export class CulqiProvider implements PaymentProvider {
  readonly name = 'culqi';
  readonly isLive = true;

  constructor() {
    if (!env.CULQI_PUBLIC_KEY || !env.CULQI_SECRET_KEY) {
      throw new Error('CULQI_PUBLIC_KEY y CULQI_SECRET_KEY son obligatorias');
    }
  }

  private async requestWithStatus<T>(path: string, method = 'GET', body?: unknown): Promise<CulqiRequestResult<T>> {
    let response: Response;
    try {
      response = await fetch(`${API_ORIGIN}${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${env.CULQI_SECRET_KEY}`,
          Accept: 'application/json',
          'Content-Type': 'application/json',
          'x-culqi-product': 'online',
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(15_000),
      });
    } catch (error) {
      // Node's native fetch exposes network and timeout failures as a generic
      // "fetch failed" error. That text reached the customer as a 500 and made
      // it look like the card had been rejected. Keep the payment pending so it
      // can be retried, but report a controlled gateway-unavailable response.
      const timedOut = error instanceof DOMException && error.name === 'TimeoutError';
      throw new ApiError(
        503,
        timedOut
          ? 'Culqi no respondio a tiempo. Intentalo de nuevo.'
          : 'No se pudo conectar con Culqi. Intentalo de nuevo en unos segundos.',
        'CULQI_UNAVAILABLE',
      );
    }
    const payload = await response.json().catch(() => null) as T & {
      code?: unknown;
      type?: unknown;
      user_message?: unknown;
      merchant_message?: unknown;
    } | null;
    if (!response.ok) {
      // Culqi v2 usa `type` en algunos errores (por ejemplo,
      // `authentication_error`) y `code` en otros recursos.
      const code = typeof payload?.code === 'string'
        ? payload.code
        : typeof payload?.type === 'string'
          ? payload.type
          : 'Culqi rechazo la operacion';
      throw ApiError.unprocessable(`No se pudo procesar el pago (${code.slice(0, 80)})`);
    }
    return { status: response.status, payload };
  }

  private async request<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
    const result = await this.requestWithStatus<T>(path, method, body);
    return result.payload as T;
  }

  async createCheckout(input: CreateCheckoutInput): Promise<CreateCheckoutResult> {
    if (input.currency.toUpperCase() !== 'PEN') {
      throw ApiError.unprocessable('Culqi Checkout requiere moneda PEN');
    }
    const expiresAt = Math.floor((Date.now() + env.CULQI_CHECKOUT_TTL_MINUTES * 60_000) / 1000);
    const providerReference = `culqi_intent_${input.orderId}_${safeIdempotencySuffix(input.idempotencyKey)}`;
    return {
      providerReference,
      // Culqi Checkout se abre dentro de nuestra app; no hay una URL alojada por Stripe.
      checkoutUrl: `${env.FRONTEND_URL}/checkout/culqi?pedido=${encodeURIComponent(input.orderNumber)}&abrir=1`,
      safeResponse: {
        id: providerReference,
        status: 'requires_source',
        amount: cents(input.amount),
        currency: input.currency.toUpperCase(),
        expiresAt,
      },
    };
  }

  async createCharge(input: CreateChargeInput): Promise<CreateChargeResult> {
    if (!/^((tkn|ype)_(test|live)_)[A-Za-z0-9_-]+$/.test(input.sourceId)) {
      throw ApiError.badRequest('El token de Culqi no es valido');
    }
    const secretKey = env.CULQI_SECRET_KEY;
    if (!secretKey) throw ApiError.internal('Culqi no esta configurado');
    const body: Record<string, unknown> = {
      amount: cents(input.amount),
      currency_code: input.currency.toUpperCase(),
      // Las tarjetas de integración de Culqi (incluida la de desafío 3DS)
      // deben probarse con review@culqi.com. En live siempre viaja el correo
      // real del comprador.
      email: secretKey.startsWith('sk_test_')
        ? 'review@culqi.com'
        : input.customerEmail ?? 'cliente@ejemplo.com',
      source_id: input.sourceId,
      capture: true,
      description: input.description.slice(0, 80),
      metadata: {
        payment_id: String(input.paymentId),
        order_number: input.orderNumber.slice(0, 36),
        idempotency_key: safeIdempotencySuffix(input.idempotencyKey),
      },
    };
    if (input.deviceFingerprintId) {
      body.antifraud_details = { device_finger_print_id: input.deviceFingerprintId };
    }
    if (input.authentication3DS) body.authentication_3DS = input.authentication3DS;

    const response = await this.requestWithStatus<CulqiCharge>('/v2/charges', 'POST', body);
    // Culqi responde HTTP 200 cuando el motor antifraude requiere que el
    // navegador complete Culqi3DS. El segundo POST, con authentication_3DS,
    // devuelve HTTP 201 y el identificador chr_ del cargo.
    if (response.status === 200) {
      return {
        requires3DS: true,
        safeResponse: {
          status: 'requires_3ds',
          deviceFingerprintId: input.deviceFingerprintId ?? null,
        },
      };
    }
    const payload = response.payload;
    if (!payload?.id) throw ApiError.unprocessable('Culqi no devolvio el identificador del cargo');
    const method = payload.source?.type ?? payload.source?.object;
    return {
      outcome: {
        kind: 'PAID',
        eventId: `culqi-charge:${payload.id}`,
        eventType: 'charge.creation.succeeded',
        providerReference: payload.id,
        paymentId: input.paymentId,
        method,
        amount: typeof payload.amount === 'number' ? payload.amount / 100 : input.amount,
        currency: payload.currency_code ?? input.currency.toUpperCase(),
      },
      safeResponse: {
        id: payload.id,
        status: 'succeeded',
        amount: payload.amount,
        currency: payload.currency_code,
        method,
      },
    };
  }

  async parseWebhook(rawBody: Buffer, signature: string | undefined, _context?: WebhookContext): Promise<WebhookOutcome> {
    validateCulqiWebhookAuth(signature);
    let event: CulqiEvent;
    try {
      event = JSON.parse(rawBody.toString('utf8')) as CulqiEvent;
    } catch {
      throw ApiError.badRequest('El webhook de Culqi no contiene JSON valido');
    }
    if (!event.id || !event.type) throw ApiError.badRequest('El webhook de Culqi esta incompleto');
    const data = typeof event.data === 'string'
      ? (() => { try { return JSON.parse(event.data as string) as Record<string, unknown>; } catch { return {}; } })()
      : (event.data && typeof event.data === 'object' ? event.data as Record<string, unknown> : {});
    const resourceId = typeof data.id === 'string' ? data.id : undefined;
    if (!resourceId) return { kind: 'IGNORED', eventId: event.id, eventType: event.type };

    if (event.type === 'charge.creation.succeeded' || event.type === 'charge.succeeded') {
      const outcome = await this.lookupCheckout(resourceId);
      return { ...outcome, eventId: event.id, eventType: event.type };
    }
    if (event.type === 'charge.creation.failed' || event.type === 'charge.failed') {
      const charge = await this.request<CulqiCharge>(`/v2/charges/${encodeURIComponent(resourceId)}`);
      return {
        kind: 'FAILED',
        eventId: event.id,
        eventType: event.type,
        providerReference: resourceId,
        paymentId: paymentIdFrom(charge.metadata),
        reason: charge.outcome?.merchant_message ?? charge.outcome?.user_message ?? event.type,
      };
    }
    if (event.type === 'order.status.changed' && resourceId.startsWith('ord_')) {
      const outcome = await this.lookupCheckout(resourceId);
      return { ...outcome, eventId: event.id, eventType: event.type };
    }
    return { kind: 'IGNORED', eventId: event.id, eventType: event.type };
  }

  async lookupCheckout(providerReference: string): Promise<WebhookOutcome> {
    if (providerReference.startsWith('chr_')) {
      const charge = await this.request<CulqiCharge>(`/v2/charges/${encodeURIComponent(providerReference)}`);
      return {
        kind: 'PAID',
        eventId: `reconcile:${providerReference}`,
        eventType: 'charge.creation.succeeded',
        providerReference,
        paymentId: paymentIdFrom(charge.metadata),
        method: charge.source?.type ?? charge.source?.object,
        amount: typeof charge.amount === 'number' ? charge.amount / 100 : undefined,
        currency: charge.currency_code,
      };
    }
    return {
      kind: 'IGNORED',
      eventId: `reconcile:${providerReference}`,
      eventType: 'checkout.pending',
    };
  }

  async refund(input: RefundInput): Promise<RefundResult> {
    if (!input.providerReference.startsWith('chr_')) {
      throw ApiError.unprocessable('El pago de Culqi aun no tiene un cargo reembolsable');
    }
    const result = await this.request<{ id?: string; status?: string }>('/v2/refunds', 'POST', {
      amount: cents(input.amount),
      charge_id: input.providerReference,
      reason: 'solicitud_comprador',
    });
    if (!result.id) throw ApiError.unprocessable('Culqi no devolvio el identificador del reembolso');
    return { providerReference: result.id, succeeded: result.status === 'Completa' || result.status === 'completed' };
  }
}
