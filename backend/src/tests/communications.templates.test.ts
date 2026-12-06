import assert from 'node:assert/strict';
import { afterEach, mock, test } from 'node:test';
import {
  messagingConfigService,
  messagingConfigSchema,
} from '../modules/communications/communications.config';
import {
  metaTemplateService,
  templateCreateSchema,
  templateListSchema,
} from '../modules/communications/communications.templates';

afterEach(() => mock.restoreAll());
const draft = () => ({
  businessAccountId: '900',
  name: 'pedido_pendiente_pago',
  category: 'UTILITY' as const,
  body: 'Tu pedido {{1}} está pendiente de pago. Revisa los detalles en {{2}}. Gracias.',
  exampleReference: 'PED-0001',
  exampleUrl: 'https://example.com/cuenta/pedidos/PED-0001',
});
const body = { type: 'BODY', text: draft().body };
const template = (patch: Record<string, unknown> = {}) => ({
  id: '501',
  name: 'pedido_pendiente_pago',
  status: 'APPROVED',
  category: 'UTILITY',
  language: 'es',
  components: [body],
  ...patch,
});
function prepare(items = [template()]) {
  const runtime = {
    config: {
      businessAccountId: '900',
      phoneNumberId: '123',
      graphVersion: 'v27.0',
      language: 'es',
    },
    accessToken: 'private-test-token',
    appSecret: 'private-secret',
    verifyToken: 'private-verify',
  };
  mock.method(messagingConfigService, 'runtime', async () => runtime);
  const update = mock.method(messagingConfigService, 'update', async () => {
    throw new Error('Must not change settings');
  });
  const calls: Array<{ url: URL; init?: RequestInit }> = [];
  const fetch = mock.method(
    globalThis,
    'fetch',
    async (input: string | URL | Request, init?: RequestInit) => {
      const url = new URL(String(input));
      calls.push({ url, init });
      if (url.pathname.endsWith('/phone_numbers'))
        return Response.json({
          data: [
            { id: '123', display_phone_number: '+51 973 546 079', verified_name: 'Misky Challay' },
          ],
        });
      if (url.pathname.endsWith('/900')) return Response.json({ id: '900', name: 'Misky Challay' });
      if (url.pathname.endsWith('/message_templates') && init?.method === 'POST')
        return Response.json({ id: '502', status: 'PENDING', category: 'UTILITY' });
      if (url.pathname.endsWith('/message_templates'))
        return Response.json({
          data: items,
          paging: {
            next: 'https://unexpected.example/private-test-token',
            cursors: { after: 'cursor+==/one' },
          },
        });
      throw new Error('Unexpected endpoint');
    },
  );
  return { runtime, update, calls, fetch };
}
test('crea una plantilla con ejemplos ordenados, token del servidor y cuenta del emisor; no modifica ajustes ni envía mensajes', async () => {
  const { calls, update } = prepare();
  const result = await metaTemplateService.create(draft());
  assert.equal(result.template.status, 'PENDING');
  assert.equal(result.account.phone, '+51 973 546 079');
  assert.equal(calls.length, 3);
  const request = calls.at(-1)!;
  assert.equal(request.url.pathname, '/v27.0/900/message_templates');
  assert.equal(
    (request.init!.headers as Record<string, string>).Authorization,
    'Bearer private-test-token',
  );
  assert.equal(request.url.searchParams.has('access_token'), false);
  assert.deepEqual(JSON.parse(String(request.init!.body)), {
    name: draft().name,
    category: 'UTILITY',
    language: 'es',
    parameter_format: 'POSITIONAL',
    components: [
      {
        type: 'BODY',
        text: draft().body,
        example: { body_text: [[draft().exampleReference, draft().exampleUrl]] },
      },
    ],
  });
  assert.equal(JSON.stringify(result).includes('private-'), false);
  assert.equal(update.mock.callCount(), 0);
});
test('lista los estados reales y solo considera compatibles el idioma y los componentes admitidos', async () => {
  prepare([
    template(),
    template({ id: '2', status: 'PENDING' }),
    template({ id: '3', language: 'en_US' }),
    template({ id: '4', components: [{ type: 'BODY', text: 'Hola {{name}}' }] }),
    template({ id: '5', components: [body, { type: 'HEADER', format: 'IMAGE' }] }),
    template({
      id: '6',
      components: [
        body,
        { type: 'BUTTONS', buttons: [{ type: 'URL', url: 'https://example.com/{{1}}' }] },
      ],
    }),
  ]);
  const result = await metaTemplateService.list();
  assert.deepEqual(
    result.items.map((item) => item.compatible),
    [true, true, false, false, false, false],
  );
  assert.equal(result.items[1].status, 'PENDING');
  assert.equal(result.next, 'cursor+==/one');
});
test('pagina usando cursores sin seguir URLs del proveedor ni filtrar credenciales', async () => {
  const { calls } = prepare();
  await metaTemplateService.list({ after: 'cursor+==/one' });
  assert.ok(calls.every(({ url }) => url.origin === 'https://graph.facebook.com'));
  assert.equal(calls.at(-1)!.url.searchParams.get('after'), 'cursor+==/one');
});
test('impide crear en una cuenta de prueba o ajena al emisor configurado', async () => {
  const { update } = prepare();
  const fetch = mock.method(globalThis, 'fetch', async () =>
    Response.json({ data: [{ id: 'otro-numero' }] }),
  );
  await assert.rejects(metaTemplateService.create(draft()), /no contiene el número emisor/);
  assert.equal(fetch.mock.callCount(), 1);
  assert.equal(update.mock.callCount(), 0);
});
test('busca el emisor en páginas sucesivas de números sin seguir enlaces remotos', async () => {
  prepare();
  const paths: URL[] = [];
  mock.method(globalThis, 'fetch', async (input: string | URL | Request) => {
    const url = new URL(String(input));
    paths.push(url);
    if (url.pathname.endsWith('phone_numbers'))
      return url.searchParams.has('after')
        ? Response.json({ data: [{ id: '123' }] })
        : Response.json({
            data: [{ id: '456' }],
            paging: { next: 'https://not-followed.example/', cursors: { after: 'next' } },
          });
    if (url.pathname.endsWith('message_templates')) return Response.json({ data: [] });
    return Response.json({ id: '900', name: 'Misky Challay' });
  });
  assert.equal((await metaTemplateService.list()).account.id, '900');
  assert.equal(paths[1].searchParams.get('after'), 'next');
  assert.ok(paths.every((url) => url.hostname === 'graph.facebook.com'));
});
test('rechaza nombres, cuentas, variables y ejemplos inválidos antes de acceder a Meta', async () => {
  const { fetch } = prepare();
  for (const patch of [
    { name: 'Nombre Inválido' },
    { body: 'Texto sin variables' },
    { body: 'Pedido {{2}} enlace {{1}}' },
    { body: '{{1}} {{2}} {{3}}' },
    { body: '{{1}} {{1}} {{2}}' },
    { exampleReference: '' },
    { exampleUrl: 'http://localhost' },
    { exampleUrl: 'no es una URL' },
    { businessAccountId: '../messages' },
  ]) {
    assert.equal(templateCreateSchema.safeParse({ ...draft(), ...patch }).success, false);
    await assert.rejects(metaTemplateService.create({ ...draft(), ...patch }));
  }
  assert.equal(templateListSchema.safeParse({ businessAccountId: '123/otra' }).success, false);
  assert.equal(fetch.mock.callCount(), 0);
});
test('exige conexión y WABA sin efectuar solicitudes ni borrar tokens', async () => {
  const { runtime, fetch, update } = prepare();
  runtime.config.businessAccountId = '';
  await assert.rejects(metaTemplateService.list(), /identificador de la cuenta/);
  runtime.config.businessAccountId = '900';
  runtime.accessToken = '';
  await assert.rejects(metaTemplateService.list(), /Guarda primero/);
  assert.equal(fetch.mock.callCount(), 0);
  assert.equal(update.mock.callCount(), 0);
  // Legacy configurations remain valid without adding this optional field.
  assert.equal(messagingConfigSchema.shape.businessAccountId.safeParse(undefined).success, true);
});
test('explica permisos y tokens vencidos sin revelar el error privado del proveedor', async () => {
  prepare();
  for (const code of [190, 200, 10, 80008, 100]) {
    mock.method(globalThis, 'fetch', async () =>
      Response.json(
        { error: { code, message: 'private-test-token private-secret' } },
        { status: 400 },
      ),
    );
    await assert.rejects(metaTemplateService.list(), (error: Error) => {
      assert.equal(error.message.includes('private-'), false);
      if (code === 190) assert.match(error.message, /venció o fue revocado/);
      if (code === 200 || code === 10) assert.match(error.message, /whatsapp_business_management/);
      return true;
    });
  }
});
test('una respuesta de creación perdida requiere consultar antes de reintentar; nunca se repite el POST', async () => {
  prepare();
  let posts = 0;
  mock.method(globalThis, 'fetch', async (input: string | URL | Request, init?: RequestInit) => {
    if (init?.method === 'POST') {
      posts += 1;
      throw new Error('private-test-token');
    }
    if (String(input).includes('/phone_numbers')) return Response.json({ data: [{ id: '123' }] });
    return Response.json({ id: '900', name: 'Misky Challay' });
  });
  await assert.rejects(
    metaTemplateService.create(draft()),
    /Actualiza la lista antes de volver a enviar/,
  );
  assert.equal(posts, 1);
});
