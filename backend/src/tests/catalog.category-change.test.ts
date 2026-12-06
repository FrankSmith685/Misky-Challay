import assert from 'node:assert/strict';
import { afterEach, mock, test } from 'node:test';
import type { Transaction } from 'sequelize';
import { CakeProductProfile, Category, Product, ProductVariant, Recipe, sequelize } from '@database/models';
import { catalogAdminService } from '../modules/admin/catalogAdmin.service';
import { PROFILE_FAMILIES, PROFILE_KINDS, type Presentation, type ProductProfile } from '../modules/catalog/productProfiles';

afterEach(() => mock.restoreAll());
const categories = ['CAKE', 'CAKE', 'DESSERT', 'NOUGAT', 'KEKE', 'BITES', 'SLICE'] as const;
const presentation = (profile: ProductProfile): Presentation => ({ kind: PROFILE_KINDS[profile][0], unitsPerSale: 1,
  servings: profile === 'CAKE' ? 12 : null, netQuantity: profile === 'NOUGAT' ? 250 : null, netUnit: profile === 'NOUGAT' ? 'g' : null, flavor: '' });

function fixture(options: { active?: boolean; madeToOrder?: boolean; secondVariant?: boolean } = {}) {
  const transaction = { LOCK: { UPDATE: 'UPDATE' } } as Transaction;
  const writes: string[] = [];
  const locks: unknown[] = [];
  const product = { id: 12, categoryId: 99, name: 'Keke de naranja', family: 'DESSERT', productProfile: 'KEKE', preparationMode: options.madeToOrder ? 'MADE_TO_ORDER' : 'READY_STOCK', type: 'FIXED', status: options.active ? 'ACTIVE' : 'DRAFT', version: 3,
    save: async (opts: { transaction: Transaction }) => { assert.equal(opts.transaction, transaction); writes.push('product'); } } as unknown as Product;
  const variants = (options.secondVariant ? [7, 8] : [7]).map(id => {
    const variant = { id, productId: 12, name: 'Keke entero', basePrice: 30, saleFormat: 'UNIT', presentationJson: presentation('KEKE'), servingSize: 1, servingUnit: 'unidades', version: 2,
      update: async (values: object, opts: { transaction: Transaction }) => { assert.equal(opts.transaction, transaction); writes.push(`variant-${id}`); Object.assign(variant, values); } };
    return variant as unknown as ProductVariant;
  });
  mock.method(sequelize, 'transaction', async (run: (tx: Transaction) => Promise<unknown>) => run(transaction));
  mock.method(Product, 'findByPk', async (_id: number, opts: { transaction: Transaction; lock: unknown }) => { assert.equal(opts.transaction, transaction); locks.push(opts.lock); return product; });
  mock.method(Category, 'findOne', async (opts: { where: { id: number } }) => ({ id: opts.where.id, productProfile: categories[opts.where.id - 1], family: PROFILE_FAMILIES[categories[opts.where.id - 1]] }) as Category);
  mock.method(Category, 'findByPk', async () => ({ id: 99, productProfile: 'KEKE', family: 'DESSERT' }) as Category);
  mock.method(ProductVariant, 'findAll', async (opts: { transaction: Transaction; lock: unknown }) => { assert.equal(opts.transaction, transaction); locks.push(opts.lock); return variants; });
  mock.method(CakeProductProfile, 'findByPk', async () => ({ saleMode: 'STANDARD' }) as CakeProductProfile);
  mock.method(Recipe, 'update', async (_values: object, opts: { transaction: Transaction }) => { assert.equal(opts.transaction, transaction); writes.push('recipes'); return [variants.length]; });
  mock.method(CakeProductProfile, 'update', async () => { writes.push('rules'); return [1]; });
  const revision = (profile: ProductProfile) => variants.map(variant => ({ id: variant.id, expectedVersion: 2, name: variant.name, basePrice: Number(variant.basePrice), saleFormat: 'UNIT' as const, presentationJson: presentation(profile) }));
  return { product, variants, writes, locks, revision };
}

categories.forEach((profile, index) => test(`la categoría ${index + 1} aplica ${profile} y valida sus presentaciones conjuntamente`, async () => {
  const state = fixture();
  await catalogAdminService.updateProduct(12, { categoryId: index + 1, expectedVersion: 3, ...(profile !== 'KEKE' ? { presentations: state.revision(profile) } : {}) });
  assert.equal(state.product.productProfile, profile);
  assert.equal(state.product.family, PROFILE_FAMILIES[profile]);
  assert.equal(state.product.categoryId, index + 1);
  assert.equal(state.product.version, 4);
  assert.equal(state.variants[0].name, 'Keke entero');
  assert.equal(Number(state.variants[0].basePrice), 30);
  if (profile !== 'KEKE') {
    assert.equal(state.variants[0].version, 3);
    assert.equal(state.variants[0].servingSize, profile === 'CAKE' ? 12 : profile === 'NOUGAT' ? 250 : 1);
    assert.deepEqual(state.writes, ['variant-7', 'recipes', 'product']);
    assert.deepEqual(state.locks, ['UPDATE', 'UPDATE']);
  } else assert.deepEqual(state.writes, ['product']);
}));

test('cambiar solo la categoría tampoco permite convertir un producto publicado', async () => {
  const state = fixture({ active: true });
  await assert.rejects(catalogAdminService.updateProduct(12, { categoryId: 1, expectedVersion: 3, presentations: state.revision('CAKE') }), /Retira primero/);
  assert.deepEqual(state.writes, []);
  assert.equal(state.product.productProfile, 'KEKE');
});

test('una categoría nueva rechaza el tipo anterior enviado por otro cliente', async () => {
  const state = fixture();
  await assert.rejects(catalogAdminService.updateProduct(12, { categoryId: 1, productProfile: 'KEKE', expectedVersion: 3 }), /tipo debe corresponder/);
  assert.deepEqual(state.writes, []);
});

test('una segunda presentación incompatible impide guardar incluso la primera', async () => {
  const state = fixture({ secondVariant: true });
  const revisions = state.revision('CAKE');
  revisions[1].presentationJson.servings = null;
  await assert.rejects(catalogAdminService.updateProduct(12, { categoryId: 1, expectedVersion: 3, presentations: revisions }), /porciones/);
  assert.deepEqual(state.writes, []);
  assert.equal(state.variants[0].version, 2);
  assert.equal(state.product.categoryId, 99);
});

test('exige revisar todas las presentaciones y rechaza identificadores ajenos o repetidos', async () => {
  const state = fixture({ secondVariant: true });
  const revisions = state.revision('CAKE');
  for (const input of [undefined, revisions.slice(0, 1), [revisions[0], revisions[0]], [revisions[0], { ...revisions[1], id: 100 }]]) {
    await assert.rejects(catalogAdminService.updateProduct(12, { categoryId: 1, expectedVersion: 3, presentations: input }), /todas las presentaciones/);
  }
  assert.deepEqual(state.writes, []);
});

test('las versiones de producto y presentación evitan sobrescribir cambios de otra persona', async () => {
  const state = fixture();
  await assert.rejects(catalogAdminService.updateProduct(12, { categoryId: 1, expectedVersion: 2, presentations: state.revision('CAKE') }), /producto cambió/);
  const revisions = state.revision('CAKE'); revisions[0].expectedVersion = 1;
  await assert.rejects(catalogAdminService.updateProduct(12, { categoryId: 1, expectedVersion: 3, presentations: revisions }), /presentación cambió/);
  assert.deepEqual(state.writes, []);
});

test('al convertir un producto por encargo conserva sus datos y exige revisar reglas y recetas', async () => {
  const state = fixture({ madeToOrder: true });
  await catalogAdminService.updateProduct(12, { categoryId: 1, expectedVersion: 3, presentations: state.revision('CAKE') });
  assert.deepEqual(state.writes, ['variant-7', 'recipes', 'rules', 'product']);
  assert.equal(state.product.name, 'Keke de naranja');
});
