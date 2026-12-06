import assert from 'node:assert/strict';
import { afterEach, beforeEach, mock, test } from 'node:test';
import type { Transaction } from 'sequelize';
import { Product, ProductVariant, CakeProductProfile, ProductCustomizationGroup, CustomizationGroup, CustomizationOption, BuilderRelease, BranchOptionAvailability, OptionIncompatibility, InventoryItem, sequelize } from '../database/models';
import { cakeOptionDefaultsService } from '../modules/admin/cakeOptionDefaults.service';
import { catalogOptionsService, productChoicesSchema } from '../modules/admin/catalogOptions.service';

let target: Product;
let source: Product;
let release: BuilderRelease;
let options: CustomizationOption[];
const variants = [8, 14].map((servingSize, index) => ProductVariant.build({ id: 81 + index, productId: 52, name: `${servingSize} porciones`, sku: `TARGET-${index}`, servingSize, servingUnit: 'porciones', basePrice: 80, isActive: true }));
afterEach(() => mock.restoreAll());
beforeEach(() => {
  target = Product.build({ id: 52, categoryId: 1, name: 'Torta de ejemplo', slug: 'ejemplo', family: 'CAKE', preparationMode: 'MADE_TO_ORDER', type: 'FIXED', status: 'DRAFT', version: 1 });
  source = Product.build({ id: 14, categoryId: 1, name: 'Crea tu torta', slug: 'torta-a-tu-gusto', family: 'CAKE', preparationMode: 'MADE_TO_ORDER', type: 'CUSTOMIZABLE', catalogOptionsManaged: false, status: 'ACTIVE', version: 1 });
  options = [101, 102, 201, 301].map(id => CustomizationOption.build({ id, groupId: Math.floor(id / 100), name: `Opción ${id}`, priceDelta: 99, chargeAlways: true, inventoryItemId: 10, consumptionQuantity: id === 301 ? 1 : 450, productionMinutesJson: { FILLING: 10 }, allergens: ['milk'], status: 'ACTIVE', maxPerItem: 1 }));
  release = BuilderRelease.build({ id: 7, productId: 14, version: 3, snapshotJson: { groups: [
    { id: 1, name: 'Sabores', variantId: null, minSelection: 1, maxSelection: 1, freeQuantity: 1, sortOrder: 1, options: [{ id: 101, name: 'Vainilla', priceDelta: 0, chargeAlways: false, cakeScaleWithServings: true, maxPerItem: 1 }, { id: 102, name: 'Chocolate', priceDelta: 15, chargeAlways: true, cakeScaleWithServings: true, maxPerItem: 1 }] },
    { id: 2, name: 'Relleno', variantId: 11, minSelection: 1, maxSelection: 1, freeQuantity: 1, sortOrder: 2, options: [{ id: 201, name: 'Manjar', priceDelta: 0, chargeAlways: false, maxPerItem: 1 }] },
    { id: 3, name: 'Adicionales', variantId: null, minSelection: 0, maxSelection: 3, freeQuantity: 0, sortOrder: 3, options: [{ id: 301, name: 'Vela', priceDelta: 4, chargeAlways: true, cakeScaleWithServings: false, maxPerItem: 3, branchAvailability: [{ branchId: 1, isAvailable: false, priceOverride: 6, availableFrom: null, availableUntil: null }], incompatibleWith: [201] }] },
  ] } });
  mock.method(Product, 'findOne', async () => source);
  mock.method(Product, 'findByPk', async () => target);
  mock.method(BuilderRelease, 'findOne', async () => release);
  mock.method(ProductCustomizationGroup, 'findAll', async () => []);
  mock.method(CustomizationOption, 'findAll', async (input: { where: { groupId?: number } }) => input.where.groupId ? [] : options);
  mock.method(ProductVariant, 'findAll', async (input: { where: { productId: number } }) => input.where.productId === 52 ? variants : [ProductVariant.build({ id: 11, productId: 14, sku: 'SOURCE', name: 'Pequeña', servingSize: 8, servingUnit: 'porciones', basePrice: 100, isActive: true, isDefault: true })]);
  mock.method(BranchOptionAvailability, 'findAll', async () => []);
  mock.method(OptionIncompatibility, 'findAll', async () => []);
});

test('ambas categorías reciben solo rellenos y adicionales opcionales con sus precios publicados', async () => {
  for (const categoryId of [1, 2]) {
    target.categoryId = categoryId;
    const proposal = await cakeOptionDefaultsService.read(target);
    assert(proposal); assert.equal(proposal.source.productId, 14);
    assert.deepEqual(proposal.groups.map(group => [group.variantId, group.name, group.minSelection]), [[81, 'Relleno', 0], [81, 'Adicionales', 0], [82, 'Relleno', 0], [82, 'Adicionales', 0]]);
    assert.equal(proposal.groups[1].options[0].priceDelta, 4);
    assert.equal(proposal.groups[0].options[0].chargeAlways, false);
    assert.equal(proposal.optionMetadata.find(option => option.sourceOptionId === 201)?.metadata.productionMinutesJson.FILLING, 10);
    assert.equal(proposal.optionMetadata.find(option => option.sourceOptionId === 201)?.consumptionQuantity, 450);
    assert.ok(proposal.optionMetadata.every(option => ![101, 102].includes(option.sourceOptionId)));
    assert.equal((release.snapshotJson.groups as Array<{ minSelection: number }>)[1].minSelection, 1);
    assert.deepEqual(proposal.customerDetailsJson, { notes: true, inscription: true, occasion: true, finish: true });
  }
});

test('las restricciones actuales de sucursal se mantienen aunque la publicación anterior permitiera la opción', async () => {
  mock.method(BranchOptionAvailability, 'findAll', async () => [BranchOptionAvailability.build({ optionId: 201, branchId: 2, isAvailable: false })]);
  const proposal = await cakeOptionDefaultsService.read(target); assert(proposal);
  assert.equal(proposal.optionMetadata.find(option => option.sourceOptionId === 201)?.branchAvailability[0].isAvailable, false);
  assert.equal(proposal.optionMetadata.find(option => option.sourceOptionId === 301)?.branchAvailability[0].priceOverride, 6);
});

test('no hereda tortas para otras familias ni para stock preparado; rechaza una plantilla incompleta', async () => {
  target.family = 'DESSERT'; assert.equal(await cakeOptionDefaultsService.read(target), null);
  target.family = 'CAKE'; target.preparationMode = 'READY_STOCK'; assert.equal(await cakeOptionDefaultsService.read(target), null);
  target.preparationMode = 'MADE_TO_ORDER'; options = options.filter(option => option.id !== 201);
  assert.equal(await cakeOptionDefaultsService.read(target), null);
});

test('guardar copia reglas, esfuerzo, sucursales e incompatibilidades sin modificar Crea tu torta', async () => {
  const proposal = await cakeOptionDefaultsService.read(target); assert(proposal);
  mock.method(sequelize, 'transaction', async (run: (tx: Transaction) => Promise<unknown>) => run({ LOCK: { UPDATE: 'UPDATE' } } as Transaction));
  mock.method(ProductCustomizationGroup, 'findAll', async () => []);
  mock.method(ProductCustomizationGroup, 'create', async () => ({} as ProductCustomizationGroup));
  let groupId = 500;
  const groupWrites = mock.method(CustomizationGroup, 'create', async (values: Record<string, unknown>) => ({ ...values, id: ++groupId }) as CustomizationGroup);
  let optionId = 1000;
  const optionWrites = mock.method(CustomizationOption, 'create', async (values: Record<string, unknown>) => ({ ...values, id: ++optionId }) as CustomizationOption);
  const branchWrites = mock.method(BranchOptionAvailability, 'bulkCreate', async () => []);
  const incompatibleWrites = mock.method(OptionIncompatibility, 'create', async () => ({} as OptionIncompatibility));
  mock.method(InventoryItem, 'findAll', async () => [InventoryItem.build({ id: 10, code: 'TEST', name: 'Manjar', unit: 'g', itemType: 'INGREDIENT' })]);
  mock.method(CakeProductProfile, 'update', async () => [1]);
  mock.method(target, 'update', async (values: Record<string, unknown>) => { Object.assign(target, values); return target; });
  mock.method(catalogOptionsService, 'read', async () => ({ groups: [], legacyManaged: false, inventoryItems: [], customerDetailsJson: target.customerDetailsJson }));
  await catalogOptionsService.save(52, productChoicesSchema.parse({ expectedVersion: 1, groups: proposal.groups, templateSource: proposal.source, customerDetailsJson: proposal.customerDetailsJson }));
  assert.equal(groupWrites.mock.calls[0].arguments[0]!.freeQuantity, 1);
  assert.ok(groupWrites.mock.calls.every(call => call.arguments[0]!.minSelection === 0));
  const writes = optionWrites.mock.calls.map(call => call.arguments[0]!);
  assert.equal(writes[0].chargeAlways, false);
  assert.equal('allergens' in writes[0], false);
  assert.deepEqual(writes[0].productionMinutesJson, { FILLING: 10 });
  assert.equal(writes[0].consumptionQuantity, 450);
  assert.equal(writes.find(row => row.name === 'Vela')?.cakeScaleWithServings, false);
  assert.equal(branchWrites.mock.callCount(), 2);
  assert.equal(incompatibleWrites.mock.callCount(), 2);
  assert.equal(target.catalogOptionsManaged, true); assert.equal(source.type, 'CUSTOMIZABLE'); assert.equal(source.catalogOptionsManaged, false);
});

test('la procedencia se valida al guardar y los cambios del configurador invalidan propuestas anteriores', async () => {
  const proposal = await cakeOptionDefaultsService.read(target); assert(proposal);
  mock.method(sequelize, 'transaction', async (run: (tx: Transaction) => Promise<unknown>) => run({ LOCK: { UPDATE: 'UPDATE' } } as Transaction));
  mock.method(ProductCustomizationGroup, 'findAll', async () => []);
  const writes = mock.method(CustomizationGroup, 'create', async () => { throw new Error('No debe guardar'); });
  const wrong = productChoicesSchema.parse({ expectedVersion: 1, groups: proposal.groups, templateSource: { ...proposal.source, revision: '0'.repeat(64) } });
  await assert.rejects(catalogOptionsService.save(52, wrong), /cambiaron/);
  const forged = productChoicesSchema.parse({ expectedVersion: 1, groups: [{ ...proposal.groups[0], options: [proposal.groups[1].options[0]] }], templateSource: proposal.source });
  await assert.rejects(catalogOptionsService.save(52, forged), /no pertenece/);
  assert.equal(writes.mock.callCount(), 0);
});
