import { api } from '@services/api/client';
import { ENDPOINTS } from '@services/api/endpoints';
import type { ApiSuccess } from '@/types/api';
import type { CheckoutInput, OrderQuote, OrderWithPayment, PlacedOrder } from '../types';
import { announceOrderChanged } from '@features/orders/orderChanged';

const guestTokenKey = (orderNumber: string) => `dulceflow:guest-order-token:${orderNumber}`;
export const saveGuestOrderToken = (orderNumber: string, token?: string | null) => {
  if (!token) return;
  sessionStorage.setItem(guestTokenKey(orderNumber), token);
};
export const getGuestOrderToken = (orderNumber: string): string | null =>
  sessionStorage.getItem(guestTokenKey(orderNumber));
export const withGuestOrderToken = (url: string | null, orderNumber: string): string | null => {
  if (!url) return null;
  const token = getGuestOrderToken(orderNumber);
  if (!token) return url;
  const next = new URL(url, window.location.origin);
  // Nunca envíes el token de acceso a una pasarela externa. Stripe/Mercado Pago
  // ya reciben el token únicamente en su URL de retorno firmada por el backend.
  if (next.origin !== window.location.origin) return url;
  next.searchParams.set('token', token);
  return next.toString();
};
export const guestOrderConfig = (orderNumber: string) => {
  const token = getGuestOrderToken(orderNumber);
  return token ? { headers: { 'X-Guest-Order-Token': token } } : undefined;
};

export const checkoutApi = {
  async availability(input: CheckoutInput): Promise<{ branchId: number; slots: import('@features/geo/types').DeliverySlot[]; reasons: Array<{ code: string; message: string }>; leadHours: number }> {
    const { data } = await api.post('/checkout/availability', { ...input, serviceMode: 'ASAP', deliverySlotId: undefined, couponCode: undefined, useWallet: false });
    return data.data;
  },
  /** RN-007: el total que se muestra siempre viene del backend. */
  async quote(input: CheckoutInput): Promise<OrderQuote> {
    const { data } = await api.post<ApiSuccess<OrderQuote>>(ENDPOINTS.checkout.quote, input);
    return data.data;
  },

  /**
   * Crea el pedido y devuelve la URL de pago.
   * `idempotencyKey` se genera UNA vez por intento: si el cliente hace doble clic
   * o recarga, el backend devuelve el mismo pedido en lugar de crear otro (RN-015).
   */
  async place(input: CheckoutInput, idempotencyKey: string): Promise<PlacedOrder> {
    const { data } = await api.post<ApiSuccess<PlacedOrder>>(ENDPOINTS.checkout.place, {
      ...input,
      idempotencyKey,
    });
    announceOrderChanged();
    saveGuestOrderToken(data.data.orderNumber, data.data.guestAccessToken);
    return data.data;
  },

  async getOrder(orderNumber: string): Promise<OrderWithPayment> {
    const { data } = await api.get<ApiSuccess<OrderWithPayment>>(
      ENDPOINTS.orders.detail(orderNumber),
      guestOrderConfig(orderNumber),
    );
    announceOrderChanged(data.data.order);
    return data.data;
  },

  async reconcileOrder(orderNumber: string): Promise<OrderWithPayment> {
    const { data } = await api.post<ApiSuccess<OrderWithPayment>>(
      `/orders/${encodeURIComponent(orderNumber)}/payment/reconcile`,
      undefined,
      guestOrderConfig(orderNumber),
    );
    announceOrderChanged(data.data.order);
    return data.data;
  },

  async retryPayment(orderNumber: string): Promise<{ checkoutUrl: string | null }> {
    const { data } = await api.post<ApiSuccess<{ checkoutUrl: string | null }>>(
      `/orders/${encodeURIComponent(orderNumber)}/payment/retry`, { client: 'WEB' },
      guestOrderConfig(orderNumber),
    );
    return data.data;
  },

  /**
   * Cancela un pedido que nunca llego a pagarse. Devuelve el stock reservado, el
   * cupon y el saldo (RN-018); sin esto, abandonar la pasarela dejaba todo eso
   * retenido hasta que alguien lo mirara a mano.
   */
  async cancelOrder(orderNumber: string, reason: string): Promise<void> {
    await api.post(ENDPOINTS.orders.cancel(orderNumber), { reason }, guestOrderConfig(orderNumber));
    announceOrderChanged();
  },

  /** Solo desarrollo: la pagina del simulador "paga" o "rechaza". */
  async simulatePayment(providerReference: string, outcome: 'pay' | 'fail'): Promise<void> {
    await api.post(ENDPOINTS.payments.simulate, { providerReference, outcome });
  },

  async chargeCulqi(
    orderNumber: string,
    paymentId: number,
    sourceId: string,
    options: {
      deviceFingerprintId?: string;
      authentication3DS?: {
        eci: string;
        xid: string;
        cavv: string;
        protocolVersion: string;
        directoryServerTransactionId?: string;
      };
    } = {},
  ): Promise<{ orderNumber?: string; requires3DS?: boolean }> {
    const { data } = await api.post<ApiSuccess<{ orderNumber?: string; requires3DS?: boolean }>>(
      ENDPOINTS.payments.culqiCharge(paymentId), { sourceId, ...options },
      guestOrderConfig(orderNumber),
    );
    return data.data;
  },
};
