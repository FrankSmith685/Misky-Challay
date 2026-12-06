import assert from 'node:assert/strict';
import { afterEach, beforeEach, mock, test } from 'node:test';
import type { Transaction } from 'sequelize';
import { BranchInventory, CakeDesignQuote, CustomizationOption, InventoryItem, OrderItem, Product, ProductCustomizationGroup, ProductVariant, Recipe, sequelize } from '@database/models';
import { assortmentFor, assertPreparedSelections } from '../modules/catalog/productChoices';
import { catalogOptionsService, productChoicesSchema } from '../modules/admin/catalogOptions.service';
import { calculateRequirements } from '../modules/operations/inventory.service';

afterEach(() => mock.restoreAll());
beforeEach(() => mock.method(sequelize, 'transaction', async (callback: (tx: Transaction) => Promise<unknown>) => callback({ LOCK: { UPDATE: 'UPDATE' } } as Transaction)));
const options = [{ id: 71, inventoryItemId: 10, consumptionQuantity: 1, maxPerItem: 6 }, { id: 72, inventoryItemId: 20, consumptionQuantity: 1, maxPerItem: 6 }];
const group = { minSelection: 6, maxSelection: 6, options };
const variant = { id: 21, productId: 2, saleFormat: 'BOX', servingSize: 6, servingUnit: 'unidades', presentationJson: null };
const items = [{ id: 10, name: 'Alfajor', unit: 'und', itemType: 'FINISHED_PRODUCT' }, { id: 20, name: 'Brownie', unit: 'und', itemType: 'FINISHED_PRODUCT' }];
const config = () => ({ expectedVersion: 1, groups: [{ variantId: 21, name: 'Elige seis', purpose: 'ASSORTMENT' as const, minSelection: 6, maxSelection: 6, options: options.map((option, index) => ({ ...option, id: undefined, name: items[index].name, priceDelta: 0 })) }] });

test('un surtido admite repetir variedades y usa las piezas disponibles después de las reservas', async () => {
  mock.method(ProductCustomizationGroup, 'findAll', async () => [{ get: () => group, minSelectionOverride: null, maxSelectionOverride: null }] as unknown as ProductCustomizationGroup[]);
  mock.method(ProductVariant, 'findOne', async () => variant as ProductVariant);
  mock.method(InventoryItem, 'findAll', async () => items as InventoryItem[]);
  const stocks = [BranchInventory.build({ branchId: 1, inventoryItemId: 10, onHand: 5, reserved: 1 }), BranchInventory.build({ branchId: 1, inventoryItemId: 20, onHand: 3, reserved: 1 })];
  mock.method(BranchInventory, 'findAll', async () => stocks);
  assert.deepEqual(await assortmentFor(2, 21, 1), { totalUnits: 6, ready: true, available: true });
  stocks[1].reserved = 2;
  assert.deepEqual(await assortmentFor(2, 21, 1), { totalUnits: 6, ready: true, available: false });
  await assertPreparedSelections(2, 21, [{ optionId: 71, quantity: 4 }, { optionId: 72, quantity: 2 }]);
  await assert.rejects(assertPreparedSelections(2, 21, [{ optionId: 71, quantity: 5 }]), /exactamente 6/);
  await assert.rejects(assertPreparedSelections(2, 21, [{ optionId: 71, quantity: 3 }, { optionId: 71, quantity: 3 }]), /composición/);
});

test('cambiar las piezas de la caja obliga a revisar su surtido antes de publicarlo', async () => {
  mock.method(ProductCustomizationGroup, 'findAll', async () => [{ get: () => group, minSelectionOverride: null, maxSelectionOverride: null }] as unknown as ProductCustomizationGroup[]);
  mock.method(ProductVariant, 'findOne', async () => ({ ...variant, presentationJson: { kind: 'INDIVIDUAL', unitsPerSale: 12, flavor: '' } }) as ProductVariant);
  mock.method(InventoryItem, 'findAll', async () => items as InventoryItem[]);
  assert.equal((await assortmentFor(2, 21))?.ready, false);
});

for (const format of ['TRAY', 'BAG']) test(`${format}: el surtido exige todas sus piezas y descuenta cada variedad`, async () => {
  mock.method(ProductCustomizationGroup, 'findAll', async () => [{ get: () => group, minSelectionOverride: null, maxSelectionOverride: null }] as unknown as ProductCustomizationGroup[]);
  mock.method(ProductVariant, 'findOne', async () => ({ ...variant, saleFormat: format }) as ProductVariant);
  mock.method(InventoryItem, 'findAll', async () => items as InventoryItem[]);
  assert.deepEqual(await assortmentFor(2, 21), { totalUnits: 6, ready: true, available: true });
  await assertPreparedSelections(2, 21, [{ optionId: 71, quantity: 4 }, { optionId: 72, quantity: 2 }]);
  await assert.rejects(assertPreparedSelections(2, 21, [{ optionId: 71, quantity: 5 }]), /exactamente 6/);
});

test('el editor rechaza cajas incompletas, ingredientes y dos variedades del mismo stock', async () => {
  mock.method(Product, 'findByPk', async () => ({ id: 2, version: 1, preparationMode: 'READY_STOCK' }) as Product);
  mock.method(ProductCustomizationGroup, 'findAll', async () => []);
  mock.method(ProductVariant, 'findAll', async () => [variant] as ProductVariant[]);
  mock.method(InventoryItem, 'findAll', async () => items as InventoryItem[]);
  const writes = mock.method(Recipe, 'update', async () => [0]);
  const incomplete = config(); incomplete.groups[0].minSelection = 5;
  await assert.rejects(catalogOptionsService.save(2, incomplete), /exactamente/);
  mock.method(InventoryItem, 'findAll', async () => [{ ...items[0], itemType: 'INGREDIENT' }, items[1]] as InventoryItem[]);
  await assert.rejects(catalogOptionsService.save(2, config()), /pieza de un producto terminado/);
  mock.method(InventoryItem, 'findAll', async () => [items[0]] as InventoryItem[]);
  const duplicate = config(); duplicate.groups[0].options[1].inventoryItemId = 10;
  await assert.rejects(catalogOptionsService.save(2, duplicate), /terminado distinto/);
  assert.equal(writes.mock.callCount(), 0);
});

test('dos cajas consumen ocho alfajores y cuatro brownies sin una segunda receta fija', async () => {
  mock.method(OrderItem, 'findAll', async () => [{ productId: 2, variantId: 21, quantity: 2, get: () => [{ optionId: 71, quantity: 4 }, { optionId: 72, quantity: 2 }] }] as unknown as OrderItem[]);
  mock.method(CakeDesignQuote, 'findAll', async () => []);
  mock.method(Recipe, 'findOne', async () => null);
  mock.method(CustomizationOption, 'findAll', async () => options as CustomizationOption[]);
  assert.deepEqual([...await calculateRequirements(1)], [[10, 8], [20, 4]]);
});

test('los surtidos grandes admiten cien piezas y mantienen cantidades enteras', () => {
  const input = config(); input.groups[0].minSelection = 100; input.groups[0].maxSelection = 100; input.groups[0].options[0].maxPerItem = 100;
  assert.ok(productChoicesSchema.safeParse(input).success);
  input.groups[0].options[0].maxPerItem = 2.5;
  assert.equal(productChoicesSchema.safeParse(input).success, false);
});
