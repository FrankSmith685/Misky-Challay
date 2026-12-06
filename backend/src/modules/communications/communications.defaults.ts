import type { CommunicationEvent } from './communications.config';

/** Transactional messages for existing orders/requests; parameters match the dispatcher. */
export const DEFAULT_WHATSAPP_TEMPLATES: Record<
  CommunicationEvent,
  { name: string; body: string }
> = {
  PAYMENT_PENDING: {
    name: 'pedido_pendiente_pago',
    body: 'Tu pedido {{1}} está pendiente de pago.',
  },
  PAYMENT_REMINDER: {
    name: 'recordatorio_pago_pendiente',
    body: 'Te recordamos que el pago de tu pedido {{1}} sigue pendiente.',
  },
  PAYMENT_FAILED: {
    name: 'intento_pago_no_completado',
    body: 'No se completó el intento de pago de tu pedido {{1}}.',
  },
  PAYMENT_EXPIRED: {
    name: 'plazo_pago_vencido',
    body: 'El plazo de pago de tu pedido {{1}} ha vencido.',
  },
  PAYMENT_REPORTED: {
    name: 'pago_reportado',
    body: 'Recibimos el reporte de pago de tu pedido {{1}}. Está pendiente de revisión.',
  },
  PAYMENT_OBSERVED: {
    name: 'pago_observado',
    body: 'El reporte de pago de tu pedido {{1}} necesita una corrección. Revisa las observaciones.',
  },
  PAYMENT_APPROVED: { name: 'pago_verificado', body: 'Verificamos el pago de tu pedido {{1}}.' },
  PAYMENT_REJECTED: {
    name: 'pago_rechazado',
    body: 'El reporte de pago de tu pedido {{1}} fue rechazado. Revisa el motivo en el detalle.',
  },
  PAYMENT_REFUNDED: {
    name: 'pago_devuelto',
    body: 'Registramos una devolución para tu pedido {{1}}. Revisa su detalle.',
  },
  EXPERIENCE_REVIEW_READY: {
    name: 'experiencia_qr_lista_revision',
    body: 'La experiencia QR de tu pedido {{1}} está lista para tu revisión.',
  },
  EXPERIENCE_PUBLISHED: {
    name: 'experiencia_qr_publicada',
    body: 'La experiencia QR de tu pedido {{1}} está publicada.',
  },
  ORDER_RECEIVED: {
    name: 'pedido_recibido',
    body: 'Recibimos tu pedido {{1}}. El pago está pendiente de confirmación.',
  },
  ORDER_CONFIRMED: { name: 'pedido_confirmado', body: 'Tu pedido {{1}} está confirmado.' },
  ORDER_PREPARING: { name: 'pedido_en_preparacion', body: 'Tu pedido {{1}} está en preparación.' },
  ORDER_READY: { name: 'pedido_listo_entrega', body: 'Tu pedido {{1}} está listo para entregar.' },
  ORDER_OUT_FOR_DELIVERY: { name: 'pedido_en_reparto', body: 'Tu pedido {{1}} está en reparto.' },
  ORDER_DELIVERED: {
    name: 'pedido_entregado',
    body: 'Tu pedido {{1}} fue entregado.',
  },
  ORDER_CANCELLED: { name: 'pedido_cancelado', body: 'Tu pedido {{1}} fue cancelado.' },
  DESIGN_QUOTED: {
    name: 'diseno_cotizado',
    body: 'La cotización de tu solicitud de diseño {{1}} está disponible.',
  },
};

export function defaultWhatsappTemplate(event: CommunicationEvent) {
  const item = DEFAULT_WHATSAPP_TEMPLATES[event];
  return {
    name: item.name,
    body: `Hola, somos Misky Challay. ${item.body} Puedes revisar los detalles en {{2}}. Gracias por tu pedido.`,
    category: 'UTILITY' as const,
    exampleReference: event === 'DESIGN_QUOTED' ? 'SOL-0001' : 'PED-0001',
    exampleUrl: 'https://example.com/cuenta/pedidos/PED-0001',
  };
}
