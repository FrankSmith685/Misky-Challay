import assert from 'node:assert/strict';
import { after, afterEach, before, beforeEach, mock, test } from 'node:test';
import type { Server } from 'node:http';
import express from 'express';
import { CakeProductProfile, InventoryItem, Product, ProductVariant, Recipe, User } from '../database/models';
import cakeRoutes from '../modules/cakes/cakes.routes';
import { errorHandler } from '../middlewares/error.middleware';
import { revokeSessionCache } from '../middlewares/auth.middleware';
import { signAccessToken } from '../shared/utils/jwt';

let server: Server;
let origin: string;
let profileQueries: Array<Record<string, unknown>>;
const token = () => signAccessToken({ sub: 9009, email: 'recipe@example.test', roles: [], permissions: ['catalog.customization.write'], isSuperAdmin: false, branchIds: [1], tv: 0 });
const read = (query = '') => fetch(`${origin}/recipes${query}`, { headers: { authorization: `Bearer ${token()}` } });

before(async () => {
  const app = express(); app.use('/cakes', cakeRoutes); app.use(errorHandler);
  await new Promise<void>(resolve => { server = app.listen(0, '127.0.0.1', resolve); });
  const address = server.address(); assert(address && typeof address !== 'string');
  origin = `http://127.0.0.1:${address.port}/cakes`;
});
after(async () => { await new Promise<void>(resolve => server.close(() => resolve())); });
afterEach(() => { mock.restoreAll(); revokeSessionCache(9009); });
beforeEach(() => {
  profileQueries = [];
  mock.method(User, 'findByPk', async () => User.build({ id: 9009, status: 'ACTIVE', tokenVersion: 0 }));
  mock.method(CakeProductProfile, 'findAll', async (options: { where: Record<string, unknown> }) => {
    profileQueries.push(options.where);
    return options.where.productId === 2 ? [CakeProductProfile.build({ productId: 2, isActive: false, saleMode: 'STANDARD', minLeadHours: 24, baseEffortJson: {}, stationOffsetsJson: {} })] : [];
  });
  mock.method(Product, 'findAll', async () => [Product.build({ id: 2, categoryId: 4, name: 'Turrón de prueba', slug: 'turron-de-prueba', family: 'NOUGAT', preparationMode: 'MADE_TO_ORDER' })]);
  mock.method(ProductVariant, 'findAll', async () => [ProductVariant.build({ id: 21, productId: 2, version: 1, sku: 'TUR-21', name: '500 g', basePrice: 30, servingSize: 500, servingUnit: 'g', isActive: true })]);
  mock.method(Recipe, 'findAll', async () => []);
  mock.method(InventoryItem, 'findAll', async () => [InventoryItem.build({ id: 10, code: 'HAR-10', name: 'Harina', unit: 'kg', itemType: 'INGREDIENT', unitCost: 5 })]);
});

test('la ficha consulta las recetas de un producto aunque sus reglas estén inactivas', async () => {
  const response = await read('?productId=2');
  assert.equal(response.status, 200);
  assert.deepEqual(profileQueries, [{ productId: 2 }]);
  const payload = await response.json() as { data: { variants: Array<{ productId: number; preparationMode: string; recipe: unknown }>; inventoryItems: Array<{ unit: string }> } };
  assert.equal(payload.data.variants[0].productId, 2);
  assert.equal(payload.data.variants[0].preparationMode, 'MADE_TO_ORDER');
  assert.equal(payload.data.variants[0].recipe, null);
  assert.equal(payload.data.inventoryItems[0].unit, 'kg');
});

test('la consulta general conserva el filtro de perfiles activos', async () => {
  assert.equal((await read()).status, 200);
  assert.deepEqual(profileQueries, [{ isActive: true }]);
});

test('rechaza identificadores inválidos y consultas sin sesión antes de consultar recetas', async () => {
  for (const value of ['0', '-1', 'abc', '1.5']) assert.equal((await read(`?productId=${value}`)).status, 400);
  assert.equal((await fetch(`${origin}/recipes?productId=2`)).status, 401);
  assert.deepEqual(profileQueries, []);
});
