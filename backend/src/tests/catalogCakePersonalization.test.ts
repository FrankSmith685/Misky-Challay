import assert from 'node:assert/strict';
import { after, afterEach, before, beforeEach, mock, test } from 'node:test';
import type { Server } from 'node:http';
import type { Transaction } from 'sequelize';
import express from 'express';
import { AuditLog, BranchInventory, BuilderPreset, BuilderRelease, CakeProductProfile, Category, CustomizationGroup, CustomizationOption, InventoryItem, OptionIncompatibility, Product, ProductCustomizationGroup, ProductVariant, Recipe, User, sequelize } from '../database/models';
import cakeRoutes from '../modules/cakes/cakes.routes';
import { resolveCakeCustomServings } from '../modules/cakes/cakeCustomServings';
import { cakeProductionService } from '../modules/cakes/cakeProduction.service';
import { customizationService } from '../modules/customization/customization.service';
import { inventoryService } from '../modules/operations/inventory.service';
import { catalogOptionsService, productChoicesSchema } from '../modules/admin/catalogOptions.service';
import { catalogAdminService } from '../modules/admin/catalogAdmin.service';
import { errorHandler } from '../middlewares/error.middleware';
import { revokeSessionCache } from '../middlewares/auth.middleware';
import { signAccessToken } from '../shared/utils/jwt';

let server: Server;
let origin: string;
let product: Product;
let profile: CakeProductProfile;
let variants: ProductVariant[];
const rule = { enabled: true, baseVariantId: 83, minServings: 27, maxServings: 60, pricePerExtraServing: 5, sizeGuides: [] };
const headers = () => ({ 'content-type': 'application/json', authorization: `Bearer ${signAccessToken({ sub: 9015, email: 'cake@example.test', roles: [], permissions: ['catalog.product.write', 'catalog.customization.write'], isSuperAdmin: false, branchIds: [1], tv: 0 })}` });
const saveRule = (body: Record<string, unknown> = rule) => fetch(`${origin}/products/52/custom-servings`, { method: 'PUT', headers: headers(), body: JSON.stringify(body) });

before(async () => {
  const app = express(); app.use(express.json()); app.use('/cakes', cakeRoutes); app.use(errorHandler);
  await new Promise<void>(resolve => { server = app.listen(0, '127.0.0.1', resolve); });
  const address = server.address(); assert(address && typeof address !== 'string');
  origin = `http://127.0.0.1:${address.port}/cakes`;
});
after(async () => { await new Promise<void>(resolve => server.close(() => resolve())); });
afterEach(() => { mock.restoreAll(); revokeSessionCache(9015); });
beforeEach(() => {
  product = Product.build({ id: 52, name: 'Torta de catálogo', slug: 'torta-catalogo', categoryId: 1, family: 'CAKE', productProfile: 'CAKE', preparationMode: 'MADE_TO_ORDER', type: 'FIXED', status: 'ACTIVE', version: 1 });
  variants = [8, 14, 26].map((servingSize, index) => ProductVariant.build({ id: 81 + index, productId: 52, name: `${servingSize} porciones`, sku: `CAT-${index}`, servingSize, servingUnit: 'porciones', saleFormat: 'UNIT', basePrice: [70, 105, 155][index], isActive: true, isDefault: index === 0 }));
  product.variants = variants;
  profile = CakeProductProfile.build({ productId: 52, saleMode: 'STANDARD', minLeadHours: 24, isActive: true, baseEffortJson: { BAKING: 26 }, stationOffsetsJson: {}, customServingsJson: { ...rule } });
  mock.method(User, 'findByPk', async () => User.build({ id: 9015, status: 'ACTIVE', tokenVersion: 0 }));
  mock.method(Product, 'findByPk', async () => product);
  mock.method(ProductVariant, 'findByPk', async (id: number) => variants.find(variant => variant.id === id) ?? null);
  mock.method(ProductVariant, 'findAll', async () => variants);
  mock.method(CakeProductProfile, 'findByPk', async () => profile);
  mock.method(CakeProductProfile, 'findOne', async () => profile);
  mock.method(profile, 'save', async () => profile);
  mock.method(Recipe, 'count', async () => 1);
  mock.method(BuilderRelease, 'findOne', async () => null);
  mock.method(sequelize, 'query', async () => [{ locked: 1 }]);
  mock.method(AuditLog, 'findOne', async () => null);
  mock.method(AuditLog, 'create', async () => AuditLog.build());
});

for (const categoryId of [1, 2]) test(`categoría de tortas ${categoryId}: habilita Personalizable sin convertirla en Crea tu torta`, async () => {
  product.categoryId = categoryId;
  const response = await saveRule();
  assert.equal(response.status, 200);
  assert.deepEqual(profile.customServingsJson, { ...rule, quoteEnabled: false });
  assert.equal(profile.saleMode, 'STANDARD');
  assert.equal(product.type, 'FIXED');
});

test('rechaza porciones libres para postres, productos terminados y diseños por cotización', async () => {
  for (const invalid of ['DESSERT', 'READY_STOCK', 'ADVANCED']) {
    product.family = invalid === 'DESSERT' ? 'DESSERT' : 'CAKE';
    product.preparationMode = invalid === 'READY_STOCK' ? 'READY_STOCK' : 'MADE_TO_ORDER';
    profile.saleMode = invalid === 'ADVANCED' ? 'ADVANCED' : 'STANDARD';
    assert.equal((await saveRule()).status, 422);
    await assert.rejects(resolveCakeCustomServings(52, 83, 30));
  }
});

test('la cuarta tarjeta admite cotización sin receta automática y se puede ocultar', async () => {
  const recipeReads = mock.method(Recipe, 'count', async () => 0);
  assert.equal((await saveRule({ ...rule, enabled: false, quoteEnabled: true, pricePerExtraServing: 0 })).status, 200);
  assert.equal(profile.customServingsJson.quoteEnabled, true);
  assert.equal(profile.customServingsJson.enabled, false);
  assert.equal(recipeReads.mock.callCount(), 0);
  assert.equal((await saveRule({ ...rule, enabled: false, quoteEnabled: false, pricePerExtraServing: 0 })).status, 200);
  assert.equal(profile.customServingsJson.quoteEnabled, false);
  assert.equal((await saveRule({ ...rule, quoteEnabled: true })).status, 422);
});

test('exige receta base, precio positivo, unidades y la presentación mayor', async () => {
  for (const body of [{ ...rule, pricePerExtraServing: 0 }, { ...rule, baseVariantId: 81, minServings: 9 }, { ...rule, minServings: 28 }, { ...rule, maxServings: 26 }]) assert.equal((await saveRule(body)).status, 422);
  variants[2].saleFormat = 'BOX';
  assert.equal((await saveRule()).status, 422);
  variants[2].saleFormat = 'UNIT';
  mock.method(Recipe, 'count', async () => 0);
  assert.equal((await saveRule()).status, 422);
  assert.equal((await saveRule({ ...rule, enabled: false })).status, 200);
});

test('una torta estándar cotiza otras porciones con el mismo cálculo de receta y precio', async () => {
  assert.deepEqual(await resolveCakeCustomServings(52, 83, 30), { scale: 30 / 26, extraPrice: 20, requestedServings: 30 });
  const quote = await customizationService.quote({ productId: 52, variantId: 83, requestedServings: 30, quantity: 2, selections: [] });
  assert.equal(quote.requestedServings, 30);
  assert.equal(quote.basePrice, 175);
  assert.equal(quote.unitPrice, 175);
  assert.equal(quote.lineTotal, 350);
  await assert.rejects(resolveCakeCustomServings(52, 83, 61), /límite/);
  await assert.rejects(resolveCakeCustomServings(52, 83, 30.5));
});

test('una torta con rellenos y adicionales opcionales se compra sin elegir y cobra solo los extras elegidos', async () => {
  product.type = 'CUSTOMIZABLE'; product.catalogOptionsManaged = true; profile.saleMode = 'SEMI_CUSTOM';
  const groups = ['Relleno', 'Adicionales'].map((name, index) => {
    const group = CustomizationGroup.build({ id: index + 1, code: `CAT-O-52-${index}`, name, selectionType: 'SINGLE', minSelection: 0, maxSelection: 1, freeQuantity: 1, sortOrder: index, isActive: true });
    group.options = [CustomizationOption.build({ id: 101 + index, groupId: group.id, name: index ? 'Vela' : 'Manjar', priceDelta: index ? 4 : 0, chargeAlways: true, inventoryItemId: null, consumptionQuantity: 0, status: 'ACTIVE', maxPerItem: 1, sortOrder: 0 })];
    return group;
  });
  mock.method(ProductCustomizationGroup, 'findAll', async () => groups.map(group => ({ variantId: 81, minSelectionOverride: null, maxSelectionOverride: null, freeQuantityOverride: null, sortOrder: group.sortOrder, get: () => group })) as unknown as ProductCustomizationGroup[]);
  mock.method(OptionIncompatibility, 'findAll', async () => []);
  const empty = await customizationService.quote({ productId: 52, variantId: 81, quantity: 1, selections: [] });
  assert.equal(empty.unitPrice, 70); assert.deepEqual(empty.selections, []);
  const withExtra = await customizationService.quote({ productId: 52, variantId: 81, quantity: 1, selections: [{ optionId: 102, quantity: 1 }] });
  assert.equal(withExtra.unitPrice, 74); assert.equal(withExtra.extrasTotal, 4);
  assert.deepEqual(withExtra.selections.map(option => option.optionName), ['Vela']);
});

test('la configuración de porciones de una torta fija no carga sabores ni presets del constructor', async () => {
  const presets = mock.method(BuilderPreset, 'findAll', async () => { throw new Error('No debe consultar presets'); });
  const groups = mock.method(ProductCustomizationGroup, 'findAll', async () => { throw new Error('No debe consultar grupos'); });
  const config = await customizationService.getConfig(52);
  assert.deepEqual(config.groups, []);
  assert.deepEqual(config.presets, []);
  assert.equal(config.variants.length, 3);
  assert.deepEqual(config.customServings, rule);
  assert.equal(presets.mock.callCount(), 0); assert.equal(groups.mock.callCount(), 0);
  profile.customServingsJson = { ...rule, enabled: false };
  await assert.rejects(customizationService.getConfig(52), /no es personalizable/);
});

test('cambiar una torta con porciones libres a producto preparado exige desactivar esa opción', async () => {
  product.status = 'INACTIVE';
  mock.method(sequelize, 'transaction', async (run: (transaction: Transaction) => Promise<unknown>) => run({ LOCK: { UPDATE: 'UPDATE' } } as Transaction));
  mock.method(Category, 'findByPk', async () => ({ id: 1, family: 'CAKE', productProfile: 'CAKE', isActive: true }) as Category);
  await assert.rejects(catalogAdminService.updateProduct(52, { preparationMode: 'READY_STOCK' }), /Desactiva las porciones/);
  assert.equal(product.preparationMode, 'MADE_TO_ORDER');
});

test('las porciones escalan ingredientes, rellenos y tiempos; los adicionales por unidad se conservan', async () => {
  const option = { id: 102, inventoryItemId: 20, consumptionQuantity: 13, cakeScaleWithServings: true, productionMinutesJson: { BAKING: 13 } };
  const extra = { id: 103, inventoryItemId: 30, consumptionQuantity: 1, cakeScaleWithServings: false, productionMinutesJson: {} };
  mock.method(CustomizationOption, 'findAll', async () => [option, extra] as unknown as CustomizationOption[]);
  mock.method(inventoryService, 'expireLots', async () => undefined);
  mock.method(Product, 'findAll', async () => [product]);
  mock.method(Recipe, 'findOne', async () => ({ yieldQuantity: 1, get: () => [{ inventoryItemId: 10, quantity: 26, wastePercent: 0 }] }) as unknown as Recipe);
  const needed: number[] = [];
  mock.method(BranchInventory, 'findOne', async ({ where }: { where: { inventoryItemId: number } }) => {
    needed.push(where.inventoryItemId);
    return { available: ({ 10: 60, 20: 30, 30: 2 } as Record<number, number>)[where.inventoryItemId] } as BranchInventory;
  });
  const line = { productId: 52, variantId: 83, quantity: 2, requestedServings: 30, selections: [{ optionId: 102, quantity: 1 }, { optionId: 103, quantity: 1 }] };
  await inventoryService.assertCartAvailability(1, [line]);
  assert.deepEqual(needed, [10, 20, 30]);
  const work = await cakeProductionService.estimateItem(line, new Date('2031-01-23T17:00:00Z'));
  assert.deepEqual(work, [{ station: 'BAKING', workDate: '2031-01-23', minutes: 90 }]);
  mock.method(BranchInventory, 'findOne', async ({ where }: { where: { inventoryItemId: number } }) => ({ available: where.inventoryItemId === 20 ? 29 : 100 } as BranchInventory));
  await assert.rejects(inventoryService.assertCartAvailability(1, [line]), /No hay stock suficiente para «Torta de catálogo»/);
});

test('el editor guarda rellenos escalables y adicionales fijos sin asignar el configurador general', async () => {
  mock.method(sequelize, 'transaction', async (run: (transaction: Transaction) => Promise<unknown>) => run({ LOCK: { UPDATE: 'UPDATE' } } as Transaction));
  mock.method(product, 'update', async (patch: Record<string, unknown>) => { Object.assign(product, patch); return product; });
  mock.method(ProductCustomizationGroup, 'findAll', async () => []);
  mock.method(ProductCustomizationGroup, 'create', async () => ({}) as ProductCustomizationGroup);
  mock.method(CustomizationGroup, 'create', async (values: Record<string, unknown>) => ({ ...values, id: 14 }) as CustomizationGroup);
  mock.method(CustomizationOption, 'findAll', async () => []);
  mock.method(InventoryItem, 'findAll', async () => []);
  mock.method(CakeProductProfile, 'update', async () => [1]);
  const writes: boolean[] = [];
  mock.method(CustomizationOption, 'create', async (values: Record<string, unknown>) => { writes.push(values.cakeScaleWithServings as boolean); return { ...values, id: 102 } as CustomizationOption; });
  const input = productChoicesSchema.parse({ expectedVersion: 1, groups: [true, false].map((scale, index) => ({ variantId: 83, name: index ? 'Adicionales' : 'Relleno', purpose: 'OPTION', minSelection: index ? 0 : 1, maxSelection: 1, options: [{ name: index ? 'Vela' : 'Manjar', priceDelta: 5, maxPerItem: 1, inventoryItemId: null, consumptionQuantity: 0, cakeScaleWithServings: scale }] })) });
  await catalogOptionsService.save(52, input);
  assert.deepEqual(writes, [true, false]);
  assert.equal(product.catalogOptionsManaged, true);
});
