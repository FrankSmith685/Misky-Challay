export interface SettingsBlock {
  id: string;
  title: string;
}

export const settingsBlocks = {
  business: {
    provider: { id: 'negocio-identificacion', title: 'Identificación del proveedor' },
    contact: { id: 'negocio-contacto', title: 'Canales oficiales' },
    social: { id: 'negocio-redes', title: 'Redes sociales' },
    operation: { id: 'negocio-politica', title: 'Política operativa' },
  },
  payments: {
    accounts: { id: 'pagos-cuentas', title: 'Cuentas de Yape y Plin' },
    instructions: { id: 'pagos-instrucciones', title: 'Instrucciones y plazos' },
  },
  receipts: {
    documents: { id: 'tickets-documentos', title: 'Modo de documentos' },
    printing: { id: 'tickets-impresion', title: 'Impresión' },
  },
  communication: {
    events: { id: 'correo-eventos', title: 'Canales y eventos' },
    availability: { id: 'correo-disponibilidad', title: 'Plantilla de disponibilidad' },
    smtp: { id: 'servidor-smtp', title: 'Servidor SMTP' },
    sender: { id: 'correo-remitente', title: 'Remitente' },
    test: { id: 'correo-prueba', title: 'Correo de prueba' },
  },
  history: {
    versions: { id: 'historial-versiones', title: 'Versiones de datos del negocio' },
    notifications: { id: 'historial-notificaciones', title: 'Últimas notificaciones' },
  },
} satisfies Record<string, Record<string, SettingsBlock>>;

export const settingsIndex = {
  business: Object.values(settingsBlocks.business),
  payments: Object.values(settingsBlocks.payments),
  receipts: Object.values(settingsBlocks.receipts),
  communication: Object.values(settingsBlocks.communication),
  history: Object.values(settingsBlocks.history),
};
