import assert from 'node:assert/strict';
import { after, afterEach, before, beforeEach, mock, test } from 'node:test';
import type { Server } from 'node:http';
import express from 'express';
import { AuditLog, CakeProductProfile, Product, User, sequelize } from '../database/models';
import { CAKE_STATIONS, type CakeStation } from '../database/models/cakeProduction.model';
import cakeRoutes from '../modules/cakes/cakes.routes';
import { errorHandler } from '../middlewares/error.middleware';
import { revokeSessionCache } from '../middlewares/auth.middleware';
import { signAccessToken } from '../shared/utils/jwt';

let server: Server;
let origin: string;
let stored: ReturnType<typeof input> & { productId: number; enabledStationsJson: CakeStation[] | null };
let writes: Array<Record<string, unknown>>;
const input = () => ({
  saleMode: 'STANDARD' as const, minLeadHours: 24, isActive: true,
  baseEffortJson: { DESIGN: 20, BAKING: 30, COOLING: 11, FILLING: 14, DECORATING: 111, QA: 123, DISPATCH: 33 },
  stationOffsetsJson: { BAKING: 1 },
});
const token = (permissions = ['catalog.customization.write']) => signAccessToken({
  sub: 9013, email: 'preparation@example.test', roles: [], permissions, isSuperAdmin: false, branchIds: [1], tv: 0,
});
const save = (body: Record<string, unknown>, accessToken: string | null = token()) => fetch(`${origin}/products/2/profile`, {
  method: 'PUT', headers: { 'content-type': 'application/json', ...(accessToken ? { authorization: `Bearer ${accessToken}` } : {}) },
  body: JSON.stringify(body),
});

before(async () => {
  const app = express();
  app.use(express.json()); app.use('/cakes', cakeRoutes); app.use(errorHandler);
  await new Promise<void>(resolve => { server = app.listen(0, '127.0.0.1', resolve); });
  const address = server.address(); assert(address && typeof address !== 'string');
  origin = `http://127.0.0.1:${address.port}/cakes`;
});
after(async () => { await new Promise<void>(resolve => server.close(() => resolve())); });
afterEach(() => { mock.restoreAll(); revokeSessionCache(9013); });
beforeEach(() => {
  stored = { productId: 2, ...input(), enabledStationsJson: null };
  writes = [];
  mock.method(User, 'findByPk', async () => User.build({ id: 9013, status: 'ACTIVE', tokenVersion: 0 }));
  const product = Product.build({ id: 2, categoryId: 1, name: 'Torta de prueba', slug: 'torta-de-prueba',
    family: 'CAKE', productProfile: 'CAKE', preparationMode: 'MADE_TO_ORDER', type: 'FIXED' });
  mock.method(product, 'save', async () => product);
  mock.method(Product, 'findByPk', async () => product);
  mock.method(CakeProductProfile, 'upsert', async (body: Record<string, unknown>) => {
    writes.push(body); Object.assign(stored, body);
    return [CakeProductProfile.build(stored), false];
  });
  mock.method(CakeProductProfile, 'findByPk', async () => CakeProductProfile.build(stored));
  mock.method(sequelize, 'query', async () => [{ locked: 1 }]);
  mock.method(AuditLog, 'findOne', async () => null);
  mock.method(AuditLog, 'create', async () => AuditLog.build());
});

test('guarda un perfil con etapas null y conserva todos los minutos y días', async () => {
  const response = await save({ ...input(), enabledStationsJson: null });
  assert.equal(response.status, 200);
  const { data } = await response.json() as { data: Record<string, unknown> };
  assert.deepEqual(data.baseEffortJson, input().baseEffortJson);
  assert.deepEqual(data.stationOffsetsJson, { BAKING: 1 });
  assert.equal(data.enabledStationsJson, null);
  assert.equal(writes.length, 1);
});

test('conserva la compatibilidad con perfiles que omiten la selección de etapas', async () => {
  assert.equal((await save(input())).status, 200);
  assert.equal(stored.enabledStationsJson, null);
  assert.deepEqual(stored.baseEffortJson, input().baseEffortJson);
});

test('guarda y devuelve la selección explícita de todas las etapas', async () => {
  const response = await save({ ...input(), enabledStationsJson: CAKE_STATIONS });
  assert.equal(response.status, 200);
  const { data } = await response.json() as { data: Record<string, unknown> };
  assert.deepEqual(data.enabledStationsJson, CAKE_STATIONS);
  assert.deepEqual(data.baseEffortJson, input().baseEffortJson);
});

test('guarda una selección reducida sin añadir etapas que el usuario retiró', async () => {
  const response = await save({ ...input(), enabledStationsJson: ['BAKING', 'QA'], baseEffortJson: { BAKING: 30, QA: 15 } });
  assert.equal(response.status, 200);
  assert.deepEqual(stored.enabledStationsJson, ['BAKING', 'QA']);
  assert.deepEqual(stored.stationOffsetsJson, { BAKING: 1 });
});

test('rechaza listas vacías, etapas desconocidas y valores distintos de lista o null', async () => {
  for (const enabledStationsJson of [[], ['UNKNOWN'], 'BAKING', {}, [...CAKE_STATIONS, 'BAKING']]) {
    assert.equal((await save({ ...input(), enabledStationsJson })).status, 400);
  }
  assert.equal(writes.length, 0);
});

test('rechaza minutos o días en etapas excluidas de una selección explícita', async () => {
  for (const extra of [{ baseEffortJson: { BAKING: 30, QA: 10 }, stationOffsetsJson: {} },
    { baseEffortJson: { BAKING: 30 }, stationOffsetsJson: { QA: 1 } }]) {
    const response = await save({ ...input(), ...extra, enabledStationsJson: ['BAKING'] });
    assert.equal(response.status, 422);
    assert.match((await response.json() as { message: string }).message, /etapas que no se utilizan/);
  }
  assert.equal(writes.length, 0);
});

test('aceptar etapas null mantiene la validación de tiempos y anticipación', async () => {
  for (const extra of [{ baseEffortJson: { BAKING: -1 } }, { baseEffortJson: { BAKING: 1441 } },
    { baseEffortJson: { BAKING: 1.5 } }, { stationOffsetsJson: { BAKING: 31 } }]) {
    assert.equal((await save({ ...input(), ...extra, enabledStationsJson: null })).status, 400);
  }
  assert.equal((await save({ ...input(), enabledStationsJson: null, minLeadHours: 12 })).status, 422);
  assert.equal(writes.length, 0);
});

test('un desplazamiento guardado para una etapa sin trabajo no aumenta el plazo del plan base', async () => {
  const response = await save({
    ...input(), minLeadHours: 24, baseEffortJson: { BAKING: 30 },
    stationOffsetsJson: { DESIGN: 2, BAKING: 1 },
  });
  assert.equal(response.status, 200);
  assert.equal(stored.minLeadHours, 24);
  assert.deepEqual(stored.stationOffsetsJson, { DESIGN: 2, BAKING: 1 });
});

test('guardar sigue exigiendo sesión y permiso de preparación', async () => {
  assert.equal((await save({ ...input(), enabledStationsJson: null }, null)).status, 401);
  assert.equal((await save({ ...input(), enabledStationsJson: null }, token([]))).status, 403);
  assert.equal(writes.length, 0);
});
