import assert from 'node:assert/strict';
import { afterEach, mock, test } from 'node:test';
import type { Transaction } from 'sequelize';
import { Product, ProductCustomizationGroup, sequelize } from '../database/models';
import { customerDetailsFor, customerDetailsSchema, customerOrderDetails, validateCustomerDetails } from '../modules/catalog/customerDetails';
import { catalogOptionsService, productChoicesSchema } from '../modules/admin/catalogOptions.service';

const none = { notes: false, inscription: false, occasion: false, finish: false };
afterEach(() => mock.restoreAll());

test('las categorías no heredan detalles de torta y las dos categorías de tortas se configuran por producto', () => {
  for (const family of ['DESSERT', 'NOUGAT', 'BITES']) {
    assert.deepEqual(customerDetailsFor({ family, preparationMode: 'MADE_TO_ORDER' }), none);
    assert.deepEqual(customerDetailsFor({ family, preparationMode: 'READY_STOCK' }), none);
  }
  assert.deepEqual(customerDetailsFor({ family: 'CAKE', preparationMode: 'MADE_TO_ORDER' }), { ...none, notes: true });
  assert.deepEqual(customerDetailsFor({ family: 'CAKE', preparationMode: 'READY_STOCK' }), none);
  assert.deepEqual(customerDetailsFor({ family: 'CAKE', preparationMode: 'MADE_TO_ORDER', customerDetailsJson: none }), none);
});

test('el configurador general conserva sus detalles y respeta una configuración explícita', () => {
  const design = { family: 'CAKE', type: 'CUSTOMIZABLE', preparationMode: 'MADE_TO_ORDER', catalogOptionsManaged: false };
  assert.deepEqual(customerDetailsFor(design), { notes: true, inscription: true, occasion: true, finish: true });
  assert.deepEqual(customerDetailsFor({ ...design, customerDetailsJson: none }), none);
  assert.deepEqual(customerDetailsFor({ ...design, catalogOptionsManaged: true }), { ...none, notes: true });
});

test('se validan los campos según categoría y modalidad; las indicaciones generales son optativas', () => {
  for (const context of [{ family: 'NOUGAT' }, { family: 'DESSERT' }, { family: 'BITES' }, { family: 'CAKE', preparationMode: 'READY_STOCK' }]) {
    assert.throws(() => validateCustomerDetails(context, { ...none, inscription: true }), /tortas por encargo/);
    assert.doesNotThrow(() => validateCustomerDetails(context, { ...none, notes: true }));
    assert.deepEqual(customerDetailsFor({ ...context, customerDetailsJson: { notes: true, inscription: true, occasion: true, finish: true } }), { ...none, notes: true });
  }
  assert.equal(customerDetailsSchema.safeParse({ notes: true }).success, false);
  assert.equal(customerDetailsSchema.safeParse({ ...none, arbitrary: true }).success, false);
});

test('el pedido conserva únicamente los detalles habilitados aunque el carrito contenga datos anteriores', () => {
  const input = { specialInstructions: 'Empacar aparte', designDetails: { inscription: 'Feliz día', occasion: 'Cumpleaños', finish: 'Dorado' } };
  assert.deepEqual(customerOrderDetails({ family: 'NOUGAT' }, input), { specialInstructions: undefined, designDetails: undefined });
  assert.deepEqual(customerOrderDetails({ family: 'CAKE', customerDetailsJson: { ...none, inscription: true } }, input), { specialInstructions: undefined, designDetails: { inscription: 'Feliz día', occasion: '', finish: '' } });
  assert.deepEqual(customerOrderDetails({ family: 'DESSERT', customerDetailsJson: { ...none, notes: true } }, input), { specialInstructions: 'Empacar aparte', designDetails: undefined });
});

test('guardar solo detalles mantiene la publicación, las opciones, las recetas y el tipo de producto', async () => {
  const product = Product.build({ id: 4, categoryId: 5, name: 'Keke', slug: 'keke', family: 'DESSERT', productProfile: 'KEKE', preparationMode: 'MADE_TO_ORDER', type: 'FIXED', status: 'ACTIVE', version: 8 });
  mock.method(sequelize, 'transaction', async (run: (transaction: Transaction) => Promise<unknown>) => run({ LOCK: { UPDATE: 'UPDATE' } } as Transaction));
  mock.method(Product, 'findByPk', async () => product);
  mock.method(product, 'update', async (patch: Record<string, unknown>) => { Object.assign(product, patch); return product; });
  const groupRead = mock.method(ProductCustomizationGroup, 'findAll', async () => { throw new Error('No debe modificar grupos'); });
  mock.method(catalogOptionsService, 'read', async () => ({ customerDetailsJson: product.customerDetailsJson, groups: [], inventoryItems: [], legacyManaged: false }));
  await catalogOptionsService.save(4, productChoicesSchema.parse({ expectedVersion: 8, customerDetailsJson: { ...none, notes: true } }));
  assert.equal(product.status, 'ACTIVE'); assert.equal(product.type, 'FIXED'); assert.equal(product.version, 9);
  assert.equal(product.customerDetailsJson?.notes, true); assert.equal(groupRead.mock.callCount(), 0);
  await assert.rejects(catalogOptionsService.save(4, { expectedVersion: 8, customerDetailsJson: none }), /cambió/);
  await assert.rejects(catalogOptionsService.save(4, { expectedVersion: 9, customerDetailsJson: { ...none, finish: true } }), /tortas por encargo/);
});
