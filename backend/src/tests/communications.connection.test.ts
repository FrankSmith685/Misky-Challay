import assert from 'node:assert/strict';
import { afterEach, mock, test } from 'node:test';
import { messagingConfigService, messagingUpdateSchema, type MessagingConfig } from '../modules/communications/communications.config';
import { metaConnectionInputSchema, metaConnectionService } from '../modules/communications/communications.connection';
import { MessagingSetting } from '../database/models/messaging.model';
import { encryptSetting } from '../shared/security/settingsEncryption';

afterEach(() => mock.restoreAll());

const configuration = (): MessagingConfig => ({
  enabled: true, testMode: true, botEnabled: true,
  phoneNumberId: '123456', graphVersion: 'v27.0', supportPhone: '999888777', language: 'es',
  paymentReminders: { enabled: false, delayMinutes: 5, activatedAt: null },
  welcome: 'Bienvenido', deliveryInfo: 'Delivery disponible', humanReply: 'Te atenderemos', closedReply: 'Volvemos pronto',
  openingTime: '09:00', closingTime: '19:00', workingDays: [1, 2, 3, 4, 5], events: {},
});

function prepare() {
  const saved = {
    config: configuration(),
    accessToken: 'stored-test-token', appSecret: '', verifyToken: '', updatedAt: null,
  };
  mock.method(messagingConfigService, 'runtime', async () => saved);
  const update = mock.method(messagingConfigService, 'update', async () => { throw new Error('La verificación no guarda datos'); });
  const fetch = mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify({
    display_phone_number: '+51 999 888 777', verified_name: 'Negocio de prueba',
  })));
  return { saved, update, fetch };
}

test('verifica con el token guardado sin devolverlo ni modificar la configuración', async () => {
  const { saved, update, fetch } = prepare();
  const before = structuredClone(saved);
  const result = await metaConnectionService.check({ accessToken: '' });
  assert.deepEqual(result, { displayPhone: '+51 999 888 777', verifiedName: 'Negocio de prueba', matchesSupportPhone: true });
  const [url, options] = fetch.mock.calls[0].arguments as unknown as [string, RequestInit];
  assert.equal(url, 'https://graph.facebook.com/v27.0/123456?fields=display_phone_number,verified_name');
  assert.deepEqual(options.headers, { Authorization: 'Bearer stored-test-token' });
  assert.equal(update.mock.callCount(), 0);
  assert.deepEqual(saved, before);
  assert.ok(!JSON.stringify(result).includes('stored-test-token'));
});

test('verifica credenciales del borrador sin requerir app secret ni guardar valores', async () => {
  const { saved, update, fetch } = prepare();
  const result = await metaConnectionService.check({
    phoneNumberId: '987654', graphVersion: 'v26.0', supportPhone: '912345678', accessToken: 'draft-token',
  });
  const [url, options] = fetch.mock.calls[0].arguments as unknown as [string, RequestInit];
  assert.match(url, /\/v26\.0\/987654\?/);
  assert.deepEqual(options.headers, { Authorization: 'Bearer draft-token' });
  assert.equal(result.matchesSupportPhone, false);
  assert.equal(saved.accessToken, 'stored-test-token');
  assert.equal(update.mock.callCount(), 0);
});

test('permite verificar Meta sin configurar todavía el WhatsApp público de atención', async () => {
  const { saved, fetch } = prepare();
  saved.config.supportPhone = '';
  assert.equal(metaConnectionInputSchema.safeParse({ supportPhone: '' }).success, true);
  const result = await metaConnectionService.check({ supportPhone: '' });
  assert.equal(result.matchesSupportPhone, null);
  assert.equal(result.displayPhone, '+51 999 888 777');
  assert.equal(fetch.mock.callCount(), 1);
});

test('una instalación nueva no inventa un número de atención ni publica uno de ejemplo', async () => {
  mock.method(MessagingSetting, 'findByPk', async () => null);
  const runtime = await messagingConfigService.runtime();
  assert.equal(runtime.config.supportPhone, '');
  assert.deepEqual(await messagingConfigService.public(), { supportPhone: '' });
  const withoutContact: Partial<MessagingConfig> = { ...configuration() };
  delete withoutContact.supportPhone;
  assert.equal(messagingUpdateSchema.parse({ config: withoutContact }).config.supportPhone, '');
  assert.equal(messagingUpdateSchema.safeParse({ config: { ...configuration(), supportPhone: '123' } }).success, false);
});

test('conserva un número real de atención guardado aunque cambien los valores iniciales', async () => {
  const row = MessagingSetting.build({ config: configuration(), secrets: {} });
  mock.method(MessagingSetting, 'findByPk', async () => row);
  assert.equal((await messagingConfigService.runtime()).config.supportPhone, '999888777');
  assert.equal((await messagingConfigService.public()).supportPhone, '999888777');
});

test('detiene identificadores y versiones inválidos antes de acceder a la red', async () => {
  const { fetch } = prepare();
  await assert.rejects(metaConnectionService.check({ phoneNumberId: '123/otro' }), /solo dígitos/);
  await assert.rejects(metaConnectionService.check({ graphVersion: '27' }), /formato v27.0/);
  await assert.rejects(metaConnectionService.check({ phoneNumberId: '' }), /identificador/);
  assert.equal(fetch.mock.callCount(), 0);
  assert.equal(metaConnectionInputSchema.safeParse({ supportPhone: '123' }).success, false);
  assert.equal(metaConnectionInputSchema.safeParse({ accessToken: 'a'.repeat(4001) }).success, false);
});

test('informa un token vencido sin exponer el mensaje del proveedor ni borrar las credenciales', async () => {
  const { saved, update } = prepare();
  mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify({
    error: { code: 190, error_subcode: 463, message: 'Contenido privado: stored-test-token' },
  }), { status: 401 }));
  await assert.rejects(metaConnectionService.check(), (error: Error) => {
    assert.match(error.message, /access token venció/);
    assert.ok(!error.message.includes('stored-test-token'));
    return true;
  });
  assert.equal(saved.accessToken, 'stored-test-token');
  assert.equal(update.mock.callCount(), 0);
});

test('explica la falta de permisos de Meta y rechaza conexiones sin token', async () => {
  const { saved, fetch } = prepare();
  saved.accessToken = '';
  await assert.rejects(metaConnectionService.check(), /Agrega un access token/);
  assert.equal(fetch.mock.callCount(), 0);
  saved.accessToken = 'stored-test-token';
  mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify({ error: { code: 200 } }), { status: 403 }));
  await assert.rejects(metaConnectionService.check(), /permisos y los activos asignados/);
});

test('una interrupción de red permite reintentar sin incluir detalles internos ni guardar datos', async () => {
  const { update } = prepare();
  mock.method(globalThis, 'fetch', async () => { throw new Error('Detalles internos de red'); });
  await assert.rejects(metaConnectionService.check(), (error: Error) => {
    assert.match(error.message, /Conservamos tus datos; vuelve a verificar/);
    assert.ok(!error.message.includes('Detalles internos'));
    return true;
  });
  assert.equal(update.mock.callCount(), 0);
});

test('guardar editores vacíos u omitidos conserva las credenciales cifradas y solo una eliminación explícita las borra', async () => {
  const originalSecrets = {
    accessToken: encryptSetting('stored-test-token'),
    appSecret: encryptSetting('stored-test-secret'),
    verifyToken: encryptSetting('verification-test-token'),
  };
  const row = MessagingSetting.build({ config: configuration(), secrets: { ...originalSecrets } });
  mock.method(MessagingSetting, 'findOrCreate', async () => [row, false]);
  mock.method(MessagingSetting, 'findByPk', async () => row);
  mock.method(row, 'update', async (values: Record<string, unknown>) => { row.set(values); return row; });

  for (const credentials of [{}, { accessToken: '', appSecret: '' }]) {
    const result = await messagingConfigService.update(messagingUpdateSchema.parse({ config: configuration(), ...credentials }), 999);
    assert.deepEqual(row.secrets, originalSecrets);
    assert.equal(result.accessTokenConfigured, true);
    assert.equal(result.appSecretConfigured, true);
    assert.equal('accessToken' in result, false);
    assert.equal('appSecret' in result, false);
  }
  const result = await messagingConfigService.update(messagingUpdateSchema.parse({ config: configuration(), clearAccessToken: true }), 999);
  assert.equal(result.accessTokenConfigured, false);
  assert.equal(row.secrets?.appSecret, originalSecrets.appSecret);
});
