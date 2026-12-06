import assert from 'node:assert/strict';
import { afterEach, mock, test } from 'node:test';
import type { Transaction } from 'sequelize';
import { Branch, CakeDesignRequest, CakeProductProfile, Category, Product, ProductVariant, sequelize } from '@database/models';
import { catalogAdminService } from '../modules/admin/catalogAdmin.service';
import { cakeDesignService } from '../modules/cakes/cakeDesign.service';
import type { CakeCustomServings, CakeDesignBrief } from '@database/models/cakeProduction.model';

afterEach(() => mock.restoreAll());
const sizes = [{ name: 'Pequeña', servings: 8, basePrice: 105 }, { name: 'Mediana', servings: 14, basePrice: 145 }, { name: 'Grande', servings: 26, basePrice: 205 }];
const input = { name: 'Mi torta de prueba', categoryId: 1, type: 'FIXED' as const, preparationMode: 'MADE_TO_ORDER' as const, variantName: 'Pequeña', basePrice: 105, cakePresentations: sizes };
const transaction = {} as Transaction;

function createMocks(productProfile = 'CAKE') {
  mock.method(sequelize, 'transaction', async (run: (transaction: Transaction) => Promise<unknown>) => run(transaction));
  mock.method(Category, 'findOne', async () => ({ id: 1, family: productProfile === 'KEKE' ? 'DESSERT' : productProfile, productProfile, isActive: true }) as Category);
  mock.method(Product, 'findOne', async () => null);
  const productWrites = mock.method(Product, 'create', async (data: object) => ({ ...data, id: 53 }) as Product);
  let nextId = 81;
  const variants = mock.method(ProductVariant, 'create', async (data: object) => ({ ...data, id: nextId++ }) as ProductVariant);
  const profiles = mock.method(CakeProductProfile, 'create', async (data: object) => data as CakeProductProfile);
  return { productWrites, variants, profiles };
}

for (const name of ['Tortas', 'Tortas 24 horas']) test(`${name}: crea tres tamaños reales y una regla de cotización en la misma transacción`, async () => {
  const { productWrites, variants, profiles } = createMocks();
  await catalogAdminService.createProduct(input);
  assert.equal(productWrites.mock.calls[0].arguments[0] && (productWrites.mock.calls[0].arguments[0] as Product).status, 'DRAFT');
  assert.deepEqual(variants.mock.calls.map(call => call.arguments[0]), sizes.map((row, index) => ({
    productId: 53, name: row.name, basePrice: row.basePrice, servingSize: row.servings, servingUnit: 'porciones', saleFormat: 'UNIT',
    presentationJson: { kind: 'WHOLE', unitsPerSale: 1, servings: row.servings, flavor: '' },
    sku: `MI-TORTA-DE-PRUEBA-53${index ? `-${index + 1}` : ''}`, isDefault: index === 0,
  })));
  assert.ok(variants.mock.calls.every(call => (call.arguments[1] as { transaction: Transaction }).transaction === transaction));
  assert.equal((profiles.mock.calls[0].arguments[0] as CakeProductProfile).saleMode, 'STANDARD');
  assert.deepEqual((profiles.mock.calls[0].arguments[0] as CakeProductProfile).customServingsJson, { enabled: false, quoteEnabled: true, baseVariantId: 83, minServings: 27, maxServings: 60, pricePerExtraServing: 0 });
});

test('rechaza tamaños sin precio, duplicados o de otra categoría antes de escribir', async () => {
  const { productWrites } = createMocks();
  for (const cakePresentations of [[{ ...sizes[0], basePrice: 0 }], [sizes[0], sizes[0]], [{ ...sizes[0], servings: 501 }], []]) {
    await assert.rejects(catalogAdminService.createProduct({ ...input, cakePresentations }));
  }
  assert.equal(productWrites.mock.callCount(), 0);
  mock.restoreAll();
  const other = createMocks('KEKE');
  await assert.rejects(catalogAdminService.createProduct(input), /categorías de tortas/);
  assert.equal(other.productWrites.mock.callCount(), 0);
});

test('los tamaños de una torta preparada no generan solicitudes a medida', async () => {
  const { profiles } = createMocks();
  await catalogAdminService.createProduct({ ...input, preparationMode: 'READY_STOCK' });
  assert.equal((profiles.mock.calls[0].arguments[0] as CakeProductProfile).customServingsJson, undefined);
  await assert.rejects(catalogAdminService.createProduct({ ...input, preparationMode: 'READY_STOCK', cakeQuoteEnabled: true }), /por encargo/);
});

function designMocks({ enabled = false, quoteEnabled = true, family = 'CAKE', preparationMode = 'MADE_TO_ORDER', saleMode = 'STANDARD' } = {}) {
  mock.method(CakeProductProfile, 'findByPk', async () => ({ isActive: true, saleMode, minLeadHours: 24, customServingsJson: { enabled, quoteEnabled } as CakeCustomServings }) as CakeProductProfile);
  mock.method(Product, 'findByPk', async () => ({ id: 53, family, preparationMode, status: 'ACTIVE', catalogOptionsManaged: true }) as Product);
  mock.method(ProductVariant, 'findByPk', async () => ({ id: 83, productId: 53, isActive: true }) as ProductVariant);
  mock.method(Branch, 'findOne', async () => ({ id: 1 }) as Branch);
  mock.method(sequelize, 'transaction', async (run: (transaction: Transaction) => Promise<unknown>) => run(transaction));
  return mock.method(CakeDesignRequest, 'create', async (data: object) => ({ ...data, get(key: unknown) { return key === 'references' ? [] : { ...data, id: 1 }; } }) as CakeDesignRequest);
}
const designInput = { productId: 53, variantId: 83, userId: 1, branchId: 1, desiredAt: new Date(Date.now() + 72 * 3600_000), requestKind: 'FREEFORM' as const, selections: [], description: 'Una torta floral para celebrar', brief: { servings: 40, occasion: 'Cumpleaños', flavor: 'Vainilla', filling: 'Manjar' } as CakeDesignBrief };

for (const saleMode of ['STANDARD', 'SEMI_CUSTOM']) test(`${saleMode}: la cotización conserva producto, variante, fecha y datos a medida`, async () => {
  const writes = designMocks({ saleMode });
  await cakeDesignService.submit(designInput);
  assert.deepEqual(writes.mock.calls[0].arguments[0], { userId: 1, branchId: 1, productId: 53, variantId: 83, desiredAt: designInput.desiredAt, selectionsJson: [], description: designInput.description,
    briefJson: { occasion: 'Cumpleaños', theme: '', style: '', colors: [], servings: 40, message: '', budget: '', notes: '', flavor: 'Vainilla', filling: 'Manjar', selectedOptions: [] },
    requestKind: 'FREEFORM', themeSnapshotJson: null, referenceMime: null, referenceBytes: null, whatsappOptInAt: null });
});

test('no cotiza productos preparados, otras categorías, tarjetas deshabilitadas o precio automático', async () => {
  for (const config of [{ quoteEnabled: false }, { enabled: true }, { family: 'NOUGAT' }, { preparationMode: 'READY_STOCK' }, { saleMode: 'ADVANCED' }]) {
    mock.restoreAll();
    const writes = designMocks(config);
    await assert.rejects(cakeDesignService.submit(designInput), /no acepta esta solicitud/);
    assert.equal(writes.mock.callCount(), 0);
  }
});

test('Crea tu torta conserva su solicitud libre aunque use porciones automáticas', async () => {
  const writes = designMocks({ saleMode: 'SEMI_CUSTOM', enabled: true });
  mock.method(Product, 'findByPk', async () => ({ id: 53, family: 'CAKE', preparationMode: 'MADE_TO_ORDER', status: 'ACTIVE', catalogOptionsManaged: false }) as Product);
  await cakeDesignService.submit(designInput);
  assert.equal(writes.mock.callCount(), 1);
});
