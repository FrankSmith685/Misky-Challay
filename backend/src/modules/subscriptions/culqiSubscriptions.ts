import { env } from '@config/env';
import { ApiError } from '@shared/errors/ApiError';

const API_ORIGIN = 'https://api.culqi.com';

export interface CulqiSubscriptionPlan {
  id?: string;
  amount?: number;
  currency?: string;
  interval_unit_time?: number;
  interval_count?: number;
}

export interface CulqiSubscriptionPeriodCharge {
  charge_id?: string;
  charger_status?: number | string;
  charge_day?: number | string;
  amount?: number;
  currency?: string;
  error?: string;
}

export interface CulqiSubscriptionPeriod {
  period?: number;
  status?: number | string;
  charges?: CulqiSubscriptionPeriodCharge | CulqiSubscriptionPeriodCharge[];
}

export interface CulqiSubscription {
  id?: string;
  status?: number | string;
  next_billing_date?: number | string;
  current_period?: number;
  active_card?: string;
  plan?: CulqiSubscriptionPlan;
  periods?: CulqiSubscriptionPeriod[] | CulqiSubscriptionPeriod;
  metadata?: Record<string, unknown>;
}

interface CulqiResponse<T> {
  id?: string;
  data?: T;
}

const cents = (amount: number): number => {
  if (!Number.isFinite(amount) || amount <= 0) throw ApiError.badRequest('El precio de la suscripción no es válido');
  return Math.round(amount * 100);
};

const request = async <T>(path: string, method = 'GET', body?: unknown): Promise<T> => {
  if (!env.CULQI_SECRET_KEY) throw new ApiError(503, 'Culqi no está configurado para suscripciones', 'SUBSCRIPTIONS_UNAVAILABLE');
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
    const timedOut = error instanceof DOMException && error.name === 'TimeoutError';
    throw new ApiError(503, timedOut ? 'Culqi no respondió a tiempo. Inténtalo de nuevo.' : 'No se pudo conectar con Culqi. Inténtalo de nuevo en unos segundos.', 'CULQI_UNAVAILABLE');
  }
  const payload = await response.json().catch(() => null) as (T & { code?: unknown; type?: unknown }) | null;
  if (!response.ok) {
    const code = typeof payload?.code === 'string' ? payload.code : typeof payload?.type === 'string' ? payload.type : 'provider_error';
    throw new ApiError(422, `Culqi no pudo procesar la suscripción (${code.slice(0, 80)})`, 'SUBSCRIPTION_PROVIDER_ERROR');
  }
  return payload as T;
};

const unwrapId = (response: CulqiResponse<unknown>): string => {
  if (response.id) return response.id;
  if (response.data && typeof response.data === 'object' && response.data !== null && 'id' in response.data && typeof response.data.id === 'string') return response.data.id;
  throw ApiError.unprocessable('Culqi no devolvió el identificador esperado');
};

const normalizePeriods = (periods: CulqiSubscription['periods']): CulqiSubscriptionPeriod[] => {
  if (Array.isArray(periods)) return periods;
  return periods ? [periods] : [];
};

const normalizeCharges = (charges: CulqiSubscriptionPeriod['charges']): CulqiSubscriptionPeriodCharge[] => {
  if (Array.isArray(charges)) return charges;
  return charges ? [charges] : [];
};

export const culqiSubscriptions = {
  enabled: () => Boolean(env.CULQI_PUBLIC_KEY && env.CULQI_SECRET_KEY),

  async createPlan(input: { code: string; name: string; description: string; monthlyPrice: number }): Promise<string> {
    const response = await request<CulqiResponse<unknown>>('/v2/recurrent/plans/create', 'POST', {
      name: input.name.slice(0, 50),
      short_name: input.code.toLowerCase().slice(0, 50),
      description: input.description.slice(0, 200),
      amount: cents(input.monthlyPrice),
      currency: 'PEN',
      interval_unit_time: 3,
      interval_count: 1,
      initial_cycles: { count: 0, has_initial_charge: false, amount: 0, interval_unit_time: 3 },
      metadata: { local_code: input.code },
    });
    return unwrapId(response);
  },

  getPlan: (id: string): Promise<CulqiSubscriptionPlan> => request<CulqiSubscriptionPlan>(`/v2/recurrent/plans/${encodeURIComponent(id)}`),

  async createCustomer(input: { email: string; firstName?: string | null; lastName?: string | null; phone?: string | null }): Promise<string> {
    const phone = input.phone?.replace(/\D/g, '').slice(-15);
    const response = await request<CulqiResponse<unknown>>('/v2/customers', 'POST', {
      first_name: (input.firstName?.trim() || 'Cliente').slice(0, 80),
      last_name: (input.lastName?.trim() || 'Misky Challay').slice(0, 80),
      email: input.email,
      address: 'Lima, Perú',
      address_city: 'Lima',
      country_code: 'PE',
      ...(phone ? { phone_number: phone } : {}),
    });
    return unwrapId(response);
  },

  async createCard(customerId: string, tokenId: string): Promise<string> {
    if (!/^tkn_(test|live)_[A-Za-z0-9_-]+$/.test(tokenId)) throw ApiError.badRequest('El token de Culqi no es válido');
    const response = await request<CulqiResponse<unknown>>('/v2/cards', 'POST', { customer_id: customerId, token_id: tokenId });
    return unwrapId(response);
  },

  create: (input: { cardId: string; planId: string; subscriptionId: number; userId: number }): Promise<CulqiSubscription> =>
    request<CulqiSubscription>('/v2/recurrent/subscriptions/create', 'POST', {
      card_id: input.cardId,
      plan_id: input.planId,
      tyc: true,
      metadata: { local_subscription_id: String(input.subscriptionId), local_user_id: String(input.userId) },
    }),

  get: (id: string): Promise<CulqiSubscription> => request<CulqiSubscription>(`/v2/recurrent/subscriptions/${encodeURIComponent(id)}`),

  cancel: (id: string): Promise<CulqiSubscription> => request<CulqiSubscription>(`/v2/recurrent/subscriptions/${encodeURIComponent(id)}`, 'DELETE'),

  getCharge: (id: string): Promise<{ id?: string; status?: string; amount?: number; currency_code?: string; date_created?: number | string }> =>
    request(`/v2/charges/${encodeURIComponent(id)}`),

  normalizePeriods,
  normalizeCharges,
};
