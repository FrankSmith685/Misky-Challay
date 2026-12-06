import assert from 'node:assert/strict';
import { afterEach, mock, test } from 'node:test';
import { sequelize } from '../database/connection';
import { MessagingSetting } from '../database/models/messaging.model';
import { encryptSetting } from '../shared/security/settingsEncryption';
import {
  COMMUNICATION_EVENTS,
  messagingConfigService,
  messagingUpdateSchema,
  type MessagingConfig,
} from '../modules/communications/communications.config';
import {
  DEFAULT_WHATSAPP_TEMPLATES,
  defaultWhatsappTemplate,
} from '../modules/communications/communications.defaults';
import {
  metaTemplateService,
  templateCreateSchema,
} from '../modules/communications/communications.templates';

afterEach(() => mock.restoreAll());
const configuration = (): MessagingConfig => ({
  enabled: true,
  testMode: true,
  botEnabled: true,
  supportPhone: '973546079',
  phoneNumberId: '123',
  businessAccountId: '900',
  graphVersion: 'v27.0',
  language: 'es',
  paymentReminders: { enabled: false, delayMinutes: 5, activatedAt: null },
  welcome: 'Bienvenido',
  deliveryInfo: 'Entregas disponibles',
  humanReply: 'Te atenderemos',
  closedReply: 'Volvemos pronto',
  openingTime: '09:00',
  closingTime: '19:00',
  workingDays: [1, 2, 3, 4, 5],
  events: Object.fromEntries(
    COMMUNICATION_EVENTS.map((event) => [
      event,
      { email: true, whatsapp: true, template: '', emailText: '' },
    ]),
  ),
});
function database(config = configuration()) {
  const row = MessagingSetting.build({
    config,
    secrets: {
      accessToken: encryptSetting('fake-token'),
      appSecret: encryptSetting('fake-secret'),
      verifyToken: encryptSetting('fake-verify'),
    },
  });
  mock.method(MessagingSetting, 'findByPk', async () => row);
  mock.method(MessagingSetting, 'findOrCreate', async () => [row, false]);
  mock.method(sequelize, 'transaction', async (callback: unknown) =>
    (callback as (transaction: unknown) => Promise<unknown>)({ LOCK: { UPDATE: 'UPDATE' } }),
  );
  const update = mock.method(row, 'update', async (values: Record<string, unknown>) => {
    row.set(values);
    return row;
  });
  return { row, update };
}
function provider(status = 'PENDING', existing = false, failPost = false) {
  const rows = existing
    ? COMMUNICATION_EVENTS.map((event, index) => ({
        id: String(1000 + index),
        ...defaultWhatsappTemplate(event),
        language: 'es',
        status,
        components: [{ type: 'BODY', text: defaultWhatsappTemplate(event).body }],
      }))
    : [];
  const posts: Array<{ name: string; components: unknown }> = [];
  const fetch = mock.method(
    globalThis,
    'fetch',
    async (input: string | URL | Request, init?: RequestInit) => {
      const url = new URL(String(input));
      if (init?.method === 'POST') {
        const value = JSON.parse(String(init.body));
        posts.push(value);
        if (failPost) throw new Error('Private network details');
        rows.push({
          id: String(2000 + posts.length),
          ...defaultWhatsappTemplate('PAYMENT_PENDING'),
          name: value.name,
          language: 'es',
          status,
          components: value.components,
        });
        return Response.json({ id: String(2000 + posts.length), status, category: 'UTILITY' });
      }
      if (url.pathname.endsWith('/phone_numbers'))
        return Response.json({ data: [{ id: '123', display_phone_number: '+51 973 546 079' }] });
      if (url.pathname.endsWith('/message_templates')) return Response.json({ data: rows });
      return Response.json({ id: '900', name: 'Misky Challay' });
    },
  );
  return { rows, posts, fetch };
}

test('los 19 eventos tienen una plantilla predeterminada válida de utilidad con las variables del emisor', () => {
  assert.deepEqual(Object.keys(DEFAULT_WHATSAPP_TEMPLATES), [...COMMUNICATION_EVENTS]);
  assert.equal(
    new Set(COMMUNICATION_EVENTS.map((event) => defaultWhatsappTemplate(event).name)).size,
    19,
  );
  for (const event of COMMUNICATION_EVENTS)
    assert.equal(templateCreateSchema.safeParse(defaultWhatsappTemplate(event)).success, true);
});
test('instala nombres sin tocar canales, textos personalizados, credenciales ni modo de prueba', async () => {
  const config = configuration();
  config.events.ORDER_READY = {
    email: false,
    whatsapp: false,
    template: 'personalizada_lista',
    emailText: 'Mi texto',
  };
  const { row } = database(config);
  const beforeSecrets = { ...row.secrets };
  const result = await messagingConfigService.installDefaultTemplates(99);
  assert.equal(result.config.events.PAYMENT_PENDING!.template, 'pedido_pendiente_pago');
  assert.deepEqual(result.config.events.ORDER_READY, config.events.ORDER_READY);
  assert.equal(Object.keys(result.config.templateChecks!.templates).length, 19);
  assert.equal(result.templatesReady, false);
  assert.equal(result.config.testMode, true);
  assert.deepEqual(row.secrets, beforeSecrets);
});
test('crea las predeterminadas faltantes y al repetir solo consulta, sin duplicar solicitudes', async () => {
  database();
  const meta = provider();
  const first = await metaTemplateService.prepareDefaults({ createMissing: true });
  assert.equal(first.summary.created, 19);
  assert.equal(first.summary.pending, 19);
  assert.equal(first.settings.config.testMode, true);
  assert.equal(first.settings.readyToSend, false);
  assert.equal(first.settings.config.events.PAYMENT_PENDING!.template, 'pedido_pendiente_pago');
  await metaTemplateService.prepareDefaults({ createMissing: true });
  assert.equal(meta.posts.length, 19);
});
test('actualizar aprobación conecta las aprobadas y no crea plantillas ni activa envíos', async () => {
  database();
  const meta = provider('APPROVED', true);
  const result = await metaTemplateService.prepareDefaults({ createMissing: false });
  assert.equal(result.summary.approved, 19);
  assert.equal(meta.posts.length, 0);
  assert.equal(result.settings.templatesReady, true);
  assert.equal(result.settings.config.testMode, true);
});
test('la preparación conserva una plantilla personalizada inexistente y explica el requisito', async () => {
  const config = configuration();
  config.events.PAYMENT_PENDING!.template = 'plantilla_de_mi_negocio';
  database(config);
  const meta = provider();
  const result = await metaTemplateService.prepareDefaults({ createMissing: true });
  assert.equal(meta.posts.length, 18);
  assert.equal(result.settings.config.events.PAYMENT_PENDING!.template, 'plantilla_de_mi_negocio');
  assert.match(result.items[0].error!, /personalizada/);
  assert.equal(result.settings.templatesReady, false);
});
test('una respuesta perdida detiene las creaciones y conserva resultados explícitos de lo que falta', async () => {
  database();
  const meta = provider('PENDING', false, true);
  const result = await metaTemplateService.prepareDefaults({ createMissing: true });
  assert.equal(meta.posts.length, 1);
  assert.equal(result.summary.created, 0);
  assert.equal(result.items[0].status, 'ERROR');
  assert.equal(result.items[1].status, 'MISSING');
  assert.equal(result.settings.config.testMode, true);
  assert.equal(result.settings.readyToSend, false);
});
test('impide sobrescribir una conexión cambiada durante la preparación', async () => {
  const { row, update } = database();
  const source = structuredClone(configuration());
  row.config = { ...source, phoneNumberId: '456' };
  await assert.rejects(
    messagingConfigService.applyTemplateSetup(source, {
      businessAccountId: '900',
      language: 'es',
      checkedAt: new Date().toISOString(),
      templates: {},
    }),
    /conexión cambió/,
  );
  assert.equal(update.mock.callCount(), 0);
});
test('activar envíos consulta la aprobación real; no confía en estados enviados por el navegador', async () => {
  const config = configuration();
  for (const event of COMMUNICATION_EVENTS)
    config.events[event]!.template = defaultWhatsappTemplate(event).name;
  database(config);
  provider('PENDING', true);
  await assert.rejects(
    messagingConfigService.update(
      messagingUpdateSchema.parse({ config: { ...config, testMode: false } }),
      99,
    ),
    /Meta todavía no tiene plantillas aprobadas/,
  );
  assert.equal((await messagingConfigService.runtime()).config.testMode, true);
});
test('un formulario no puede reemplazar la comprobación guardada por aprobaciones inventadas', async () => {
  database();
  provider();
  await messagingConfigService.installDefaultTemplates();
  const config = (await messagingConfigService.runtime()).config;
  const forged = structuredClone(config);
  for (const entry of Object.values(forged.templateChecks!.templates)) {
    entry.status = 'APPROVED';
    entry.compatible = true;
  }
  await messagingConfigService.update(messagingUpdateSchema.parse({ config: forged }), 99);
  assert.equal((await messagingConfigService.admin()).templatesReady, false);
});

test('permite activar solo después de sincronizar y volver a comprobar las aprobaciones de Meta', async () => {
  database();
  const meta = provider('APPROVED', true);
  const prepared = await metaTemplateService.prepareDefaults({ createMissing: false });
  const result = await messagingConfigService.update(
    messagingUpdateSchema.parse({ config: { ...prepared.settings.config, testMode: false } }),
    99,
  );
  assert.equal(result.config.testMode, false);
  assert.equal(result.readyToSend, true);
  assert.equal(Object.keys(result.config.templateChecks!.templates).length, 19);
  assert.equal(meta.posts.length, 0);
});
