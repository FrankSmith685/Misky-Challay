import { DATA_CHANGED, openAuthenticatedStream } from '@services/realtime';
import { api } from '@services/api/client';
import type { ApiSuccess } from '@/types/api';

export const EVENT_LABELS: Record<string, string> = {
  PAYMENT_PENDING: 'Pedido pendiente de pago',
  PAYMENT_REMINDER: 'Recordatorio de pago pendiente',
  PAYMENT_FAILED: 'Intento de pago no completado',
  PAYMENT_EXPIRED: 'Plazo de pago vencido',
  PAYMENT_REPORTED: 'Pago reportado',
  PAYMENT_OBSERVED: 'Corrección solicitada',
  PAYMENT_APPROVED: 'Pago verificado',
  PAYMENT_REJECTED: 'Reporte rechazado',
  PAYMENT_REFUNDED: 'Devolución registrada',
  EXPERIENCE_REVIEW_READY: 'Experiencia QR lista para revisión',
  EXPERIENCE_PUBLISHED: 'Experiencia QR publicada',
  ORDER_CONFIRMED: 'Pedido confirmado',
  ORDER_RECEIVED: 'Pedido recibido · contacto inicial',
  ORDER_PREPARING: 'En preparación',
  ORDER_READY: 'Listo para entregar',
  ORDER_OUT_FOR_DELIVERY: 'En reparto',
  ORDER_DELIVERED: 'Entregado · agradecimiento',
  ORDER_CANCELLED: 'Cancelado',
  DESIGN_QUOTED: 'Diseño cotizado',
  CONVERSATION: 'Conversación de WhatsApp',
  TEST: 'Prueba técnica',
};
export const ORDER_TEMPLATE_SUGGESTIONS: Record<string, string> = {
  ORDER_RECEIVED: 'Hola, somos Misky Challay. Recibimos tu pedido {{1}}. El pago está pendiente de confirmación. Escríbenos para coordinar el diseño, las referencias y la entrega o el recojo. Detalle: {{2}}',
  ORDER_CONFIRMED: 'Hola, somos Misky Challay. Tu pedido {{1}} está confirmado. Coordinemos contigo el diseño, las referencias y la entrega o el recojo. Puedes responder a este mensaje. Detalle: {{2}}',
  ORDER_DELIVERED: 'Tu pedido {{1}} fue entregado. Gracias por confiar en Misky Challay. Esperamos que disfrutes tu celebración. Si necesitas ayuda, contáctanos. Detalle: {{2}}',
};
export const DELIVERY_LABELS: Record<string, string> = {
  QUEUED: 'En cola',
  PROCESSING: 'Enviando',
  ACCEPTED: 'Aceptado por el proveedor',
  DELIVERED: 'Entregado',
  READ: 'Leído',
  FAILED: 'Falló',
  BLOCKED: 'Requiere configuración',
  UNKNOWN: 'Resultado por comprobar',
  SIMULATED: 'Simulado · sin envío real',
  SKIPPED: 'Omitido',
  RECEIVED: 'Recibido',
};
export interface MessagingConfig {
  enabled: boolean;
  testMode: boolean;
  supportPhone: string;
  botEnabled: boolean;
  paymentReminders: {
    enabled: boolean;
    delayMinutes: number;
    activatedAt: string | null;
  };
  phoneNumberId: string;
  businessAccountId?: string;
  templateChecks?: {
    businessAccountId: string;
    language: string;
    checkedAt: string;
    templates: Record<string, { name: string; status: string; compatible: boolean }>;
  };
  graphVersion: string;
  language: string;
  welcome: string;
  deliveryInfo: string;
  humanReply: string;
  closedReply: string;
  openingTime: string;
  closingTime: string;
  workingDays: number[];
  events: Record<
    string,
    { email: boolean; whatsapp: boolean; template: string; emailText?: string }
  >;
}
export interface MessagingSettings {
  config: MessagingConfig;
  accessTokenConfigured: boolean;
  appSecretConfigured: boolean;
  verifyToken: string;
  connectionReady: boolean;
  webhookReady: boolean;
  templatesReady: boolean;
  missingWhatsappTemplates: string[];
  readyToSend: boolean;
  smtpConfigured?: boolean;
  whatsappUpdatesEnabled?: boolean;
  emailNotificationsEnabled?: boolean;
  webhookPath?: string;
}
export interface Conversation {
  id: number;
  phone: string;
  name: string | null;
  isTest: boolean;
  mode: 'BOT' | 'HUMAN';
  assignedTo: number | null;
  optedOutAt: string | null;
  lastInboundAt: string | null;
  lastMessage: string;
  unread: number;
  customer?: {
    id: number;
    name: string;
    email: string | null;
  } | null;
  orders?: Array<{
    orderNumber: string;
    status: string;
    grandTotal: number;
    currency: string;
    branchName: string | null;
    placedAt: string;
  }>;
}
export interface ChatMessage {
  id: number;
  direction: 'IN' | 'OUT';
  body: string;
  state: string;
  actorId: number | null;
  createdAt: string;
}
export interface ConversationDetail {
  conversation: Conversation;
  customer?: Conversation['customer'];
  orders?: Conversation['orders'];
  messages: ChatMessage[];
  hasMore: boolean;
}
export interface Delivery {
  id: number;
  channel: 'EMAIL' | 'WHATSAPP';
  recipient: string;
  subject: string;
  event: string;
  state: string;
  simulation: boolean;
  attempts: number;
  error: string | null;
  createdAt: string;
  providerMessageId: string | null;
  orderId: number | null;
  orderNumber: string | null;
  userId: number | null;
}
export interface Paged<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}
export interface DeliverySummary {
  total: number;
  states: Record<string, number>;
}
export interface DeliveryPage extends Paged<Delivery> {
  summary: DeliverySummary;
}
export interface MetaTemplate {
  id: string;
  name: string;
  language: string;
  status: string;
  category: string;
  body: string;
  compatible: boolean;
}
export interface TemplateAccount {
  id: string;
  name: string;
  phone: string;
  verifiedName: string;
}
export interface TemplatePage {
  account: TemplateAccount;
  items: MetaTemplate[];
  next: string | null;
}
export interface TemplateDraft {
  businessAccountId: string;
  name: string;
  category: 'UTILITY' | 'MARKETING';
  body: string;
  exampleReference: string;
  exampleUrl: string;
}
export interface DefaultTemplateResult {
  account: TemplateAccount;
  items: Array<MetaTemplate & { event: string; created: boolean; error?: string }>;
  settings: MessagingSettings;
  summary: { total: number; created: number; approved: number; pending: number; attention: number };
}
const base = '/communications';
/** El sondeo continúa si el proxy corta la conexión de eventos. */
export const subscribeCommunications = (onChange: () => void): (() => void) => {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const connect = async () => {
    try {
      const response = await openAuthenticatedStream(`${base}/events`, controller.signal);
      if (!response.ok || !response.body) return;
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      while (!controller.signal.aborted) {
        const result = await reader.read();
        if (result.done) break;
        buffer = `${buffer}${decoder.decode(result.value, { stream: true })}`.slice(-65536);
        const blocks = buffer.split('\n\n');
        buffer = blocks.pop() ?? '';
        if (blocks.some((block) => block.includes('event: change'))) onChange();
      }
    } catch {
      /* Se conserva la actualización periódica. */
    } finally {
      if (!controller.signal.aborted) timer = setTimeout(() => void connect(), 5000);
    }
  };
  const onActivity = (event: Event) => { if ((event as CustomEvent<string[]>).detail?.some((topic) => ['communications', 'resync'].includes(topic))) onChange(); };
  window.addEventListener(DATA_CHANGED, onActivity);
  void connect();
  return () => {
    window.removeEventListener(DATA_CHANGED, onActivity);
    controller.abort();
    if (timer) clearTimeout(timer);
  };
};
export const communicationsApi = {
  async installDefaultTemplates() {
    return (await api.post<ApiSuccess<MessagingSettings>>(`${base}/templates/defaults/install`)).data.data;
  },
  async syncDefaultTemplates(businessAccountId: string, createMissing = false) {
    return (await api.post<ApiSuccess<DefaultTemplateResult>>(`${base}/templates/defaults/sync`, { businessAccountId, createMissing }, { timeout: 360_000 })).data.data;
  },
  async templates(businessAccountId: string, after?: string, signal?: AbortSignal) {
    return (
      await api.get<ApiSuccess<TemplatePage>>(`${base}/templates`, {
        params: { businessAccountId, after },
        signal,
        timeout: 90_000,
      })
    ).data.data;
  },
  async createTemplate(input: TemplateDraft) {
    return (
      await api.post<ApiSuccess<{ account: TemplateAccount; template: MetaTemplate }>>(
        `${base}/templates`, input, { timeout: 90_000 },
      )
    ).data.data;
  },
  async checkConnection(input?: {
    phoneNumberId: string;
    graphVersion: string;
    supportPhone: string;
    accessToken?: string;
  }) {
    return (
      await api.post<
        ApiSuccess<{ displayPhone: string; verifiedName: string; matchesSupportPhone: boolean | null }>
      >(`${base}/connection/check`, input)
    ).data.data;
  },
  async settings(signal?: AbortSignal) {
    return (await api.get<ApiSuccess<MessagingSettings>>(`${base}/settings`, { signal })).data.data;
  },
  async save(
    config: MessagingConfig,
    secrets: {
      accessToken: string;
      appSecret: string;
      clearAccessToken: boolean;
      clearAppSecret: boolean;
      rotateVerifyToken: boolean;
    },
  ) {
    return (
      await api.put<ApiSuccess<MessagingSettings>>(`${base}/settings`, {
        config,
        clearAccessToken: secrets.clearAccessToken,
        clearAppSecret: secrets.clearAppSecret,
        rotateVerifyToken: secrets.rotateVerifyToken,
        // An empty editor means keep the saved credential; deletion is explicit.
        ...(secrets.accessToken.trim() ? { accessToken: secrets.accessToken.trim() } : {}),
        ...(secrets.appSecret.trim() ? { appSecret: secrets.appSecret.trim() } : {}),
      })
    ).data.data;
  },
  async conversations(
    search = '',
    page = 1,
    filters: { mode?: string; unread?: string; assigned?: string; isTest?: string } = {},
  ) {
    return (
      await api.get<ApiSuccess<Paged<Conversation>>>(`${base}/conversations`, {
        params: { search, page, ...filters },
      })
    ).data.data;
  },
  async conversation(id: number, before?: number) {
    return (
      await api.get<ApiSuccess<ConversationDetail>>(`${base}/conversations/${id}`, {
        params: { before },
      })
    ).data.data;
  },
  async mode(id: number, mode: 'BOT' | 'HUMAN') {
    await api.post(`${base}/conversations/${id}/mode`, { mode });
  },
  async reply(id: number, text: string, key: string) {
    await api.post(`${base}/conversations/${id}/reply`, { text, key });
  },
  async deliveries(page = 1, state = '', channel = '', event = '', from?: string, to?: string) {
    return (
      await api.get<ApiSuccess<DeliveryPage>>(`${base}/deliveries`, {
        params: {
          page,
          state: state || undefined,
          channel: channel || undefined,
          event: event || undefined,
          from: from || undefined,
          to: to || undefined,
        },
      })
    ).data.data;
  },
  async retry(id: number, acknowledgeUnknown: boolean) {
    await api.post(`${base}/deliveries/${id}/retry`, { acknowledgeUnknown });
  },
  async simulate(phone: string, text: string) {
    return (
      await api.post<ApiSuccess<{ conversationId: number }>>(`${base}/test/incoming`, {
        phone,
        text,
      })
    ).data.data;
  },
  async test(channel: 'EMAIL' | 'WHATSAPP', recipient: string) {
    return (
      await api.post<ApiSuccess<{ simulation: boolean; deliveryId: number }>>(
        `${base}/test/delivery`,
        { channel, recipient },
      )
    ).data.data;
  },
};
