import assert from 'node:assert/strict';
import { afterEach, beforeEach, mock, test } from 'node:test';
import { createHash } from 'node:crypto';
import type { Transaction } from 'sequelize';
import { Branch, BranchInventory, CustomizationOption, InventoryItem, InventoryLot, InventoryMovement, PurchaseOrderItem, RecipeItem, sequelize } from '@database/models';
import { StockProductionBatch, StockProductionRecipe } from '@database/models/stockProduction.model';
import { inventoryService } from '../modules/operations/inventory.service';
import { procurementService } from '../modules/operations/procurement.service';

const input = { branchId: 1, outputInventoryItemId: 20, expectedRecipeVersion: 2, batchCount: 1, actorId: 1, idempotencyKey: '5626cb18-b405-4fb5-a97b-537713edaa30', reason: 'Corte para vitrina' };
afterEach(() => mock.restoreAll());
beforeEach(() => {
  mock.method(sequelize, 'transaction', async (callback: (tx: Transaction) => Promise<unknown>) => callback({ LOCK: { UPDATE: 'UPDATE' } } as Transaction));
  mock.method(Branch, 'findByPk', async () => ({ id: 1 }) as Branch);
  mock.method(inventoryService, 'expireLots', async () => undefined);
  mock.method(StockProductionBatch, 'findOne', async () => null);
});

test('un reintento idéntico devuelve el lote original sin consumir otra vez', async () => {
  const requestHash = createHash('sha256').update(JSON.stringify({ outputInventoryItemId: 20, expectedRecipeVersion: 2, batchCount: 1, reason: input.reason, expiresAt: null })).digest('hex');
  mock.method(StockProductionBatch, 'findOne', async () => ({ id: 55, requestHash }) as StockProductionBatch);
  const read = mock.method(StockProductionRecipe, 'findOne', async () => { throw Error('No debe releer una receta ya ejecutada'); });
  const result = await inventoryService.produceStock(input);
  assert.equal(result.id, 55);
  assert.equal(read.mock.callCount(), 0);
  await assert.rejects(inventoryService.produceStock({ ...input, batchCount: 2 }), /otros datos/);
});

test('no ejecuta una producción sobre una receta modificada', async () => {
  mock.method(StockProductionRecipe, 'findOne', async () => ({ version: 3 }) as StockProductionRecipe);
  const write = mock.method(InventoryMovement, 'create', async () => { throw Error('No debe registrar movimientos'); });
  await assert.rejects(inventoryService.produceStock(input), /Actualiza la receta/);
  assert.equal(write.mock.callCount(), 0);
});

test('comprueba todas las existencias disponibles y respeta lo reservado antes de escribir', async () => {
  mock.method(StockProductionRecipe, 'findOne', async () => ({ version: 2, yieldQuantity: 10, itemsJson: [{ inventoryItemId: 10, quantity: 1, wastePercent: 0 }] }) as StockProductionRecipe);
  mock.method(InventoryItem, 'findAll', async () => [{ id: 10, name: 'Keke entero', unit: 'und', itemType: 'FINISHED_PRODUCT' }, { id: 20, name: 'Tajada', unit: 'und', itemType: 'FINISHED_PRODUCT' }] as InventoryItem[]);
  mock.method(BranchInventory, 'findAll', async () => [{ inventoryItemId: 10, onHand: 1, reserved: 1, available: 0 }] as BranchInventory[]);
  const batches = mock.method(StockProductionBatch, 'create', async () => { throw Error('No debe crear el lote'); });
  const movements = mock.method(InventoryMovement, 'create', async () => { throw Error('No debe registrar movimientos'); });
  await assert.rejects(inventoryService.produceStock(input), /reservas se respetan/);
  assert.equal(batches.mock.callCount(), 0);
  assert.equal(movements.mock.callCount(), 0);
});

test('una receta de producción no puede consumir su propio resultado ni repetir entradas', async () => {
  await assert.rejects(inventoryService.saveProductionRecipe({ outputInventoryItemId: 20, yieldQuantity: 10, items: [{ inventoryItemId: 20, quantity: 1, wastePercent: 0 }] }), /distintos/);
  await assert.rejects(inventoryService.saveProductionRecipe({ outputInventoryItemId: 20, yieldQuantity: 10, items: [{ inventoryItemId: 10, quantity: 1, wastePercent: 0 }, { inventoryItemId: 10, quantity: 1, wastePercent: 0 }] }), /distintos/);
});

test('cortar un keke crea diez tajadas, conserva reservas y transfiere el costo en dos movimientos', async () => {
  const source = BranchInventory.build({ branchId: 1, inventoryItemId: 10, onHand: 3, reserved: 1, averageUnitCost: 20 });
  const result = BranchInventory.build({ branchId: 1, inventoryItemId: 20, onHand: 2, reserved: 0, averageUnitCost: 3 });
  for (const stock of [source, result]) mock.method(stock, 'save', async () => stock);
  const whole = InventoryItem.build({ id: 10, code: 'WHOLE', name: 'Keke entero', unit: 'und', itemType: 'FINISHED_PRODUCT', unitCost: 20, allergens: ['GLUTEN'] });
  const slice = InventoryItem.build({ id: 20, code: 'SLICE', name: 'Tajada', unit: 'und', itemType: 'FINISHED_PRODUCT', unitCost: 3, allergens: [] });
  mock.method(slice, 'save', async () => slice);
  const sourceLot = InventoryLot.build({ id: 30, branchId: 1, inventoryItemId: 10, lotCode: 'WHOLE-30', quantityReceived: 3, quantityAvailable: 3, unitCost: 20, receivedAt: new Date(), status: 'ACTIVE' });
  mock.method(sourceLot, 'save', async () => sourceLot);
  mock.method(StockProductionRecipe, 'findOne', async () => ({ version: 2, yieldQuantity: 10, itemsJson: [{ inventoryItemId: 10, quantity: 1, wastePercent: 0 }] }) as StockProductionRecipe);
  mock.method(InventoryItem, 'findAll', async () => [whole, slice]);
  mock.method(BranchInventory, 'findAll', async () => [source, result]);
  mock.method(BranchInventory, 'findOne', async (query: any) => query.where.inventoryItemId === 10 ? source : result);
  mock.method(InventoryLot, 'findAll', async () => [sourceLot]);
  const lot = mock.method(InventoryLot, 'create', async (values: any) => ({ ...values, id: 31 }) as InventoryLot);
  const movements = mock.method(InventoryMovement, 'create', async (values: any) => values);
  mock.method(CustomizationOption, 'findAll', async () => []);
  mock.method(RecipeItem, 'findAll', async () => []);
  const batch = StockProductionBatch.build({ id: 55, branchId: 1, outputInventoryItemId: 20, recipeVersion: 2, batchCount: 1, outputQuantity: 10, itemsJson: [], totalCost: 0, actorId: 1, idempotencyKey: input.idempotencyKey, requestHash: '' });
  mock.method(batch, 'update', async (values: any) => { Object.assign(batch, values); return batch; });
  mock.method(StockProductionBatch, 'create', async () => batch);

  await inventoryService.produceStock(input);

  assert.equal(source.onHand, 2);
  assert.equal(source.reserved, 1);
  assert.equal(sourceLot.quantityAvailable, 2);
  assert.equal(result.onHand, 12);
  assert.equal(result.averageUnitCost, 2.1667);
  assert.equal(batch.totalCost, 20);
  assert.deepEqual(slice.allergens, []);
  assert.equal(lot.mock.callCount(), 1);
  assert.equal(lot.mock.calls[0].arguments[0].quantityAvailable, 10);
  assert.equal(lot.mock.calls[0].arguments[0].unitCost, 2);
  assert.deepEqual(movements.mock.calls.map(call => [call.arguments[0].type, call.arguments[0].inventoryItemId, call.arguments[0].quantity, call.arguments[0].totalCost]), [['PRODUCTION_OUT', 10, 1, 20], ['PRODUCTION_IN', 20, 10, 20]]);
});

test('la producción aumenta el valor de las existencias sin contarse como una segunda compra', async () => {
  const receivedAt = new Date();
  mock.method(InventoryLot, 'findAll', async () => [
    { id: 30, inventoryItemId: 10, quantityReceived: 3, quantityAvailable: 2, unitCost: 20, receivedAt, status: 'ACTIVE' },
    { id: 31, inventoryItemId: 20, quantityReceived: 10, quantityAvailable: 8, unitCost: 2, receivedAt, status: 'ACTIVE' },
  ] as InventoryLot[]);
  mock.method(InventoryMovement, 'findAll', async (query: any) => query.where.type === 'PRODUCTION_IN'
    ? [{ lotId: 31 }] as InventoryMovement[]
    : [{ inventoryItemId: 20, totalCost: 4, get: () => ({ name: 'Tajada' }) }] as unknown as InventoryMovement[]);
  mock.method(PurchaseOrderItem, 'findAll', async () => []);
  const summary = await procurementService.costSummary(1);
  assert.equal(summary.purchasesTotal, 60);
  assert.equal(summary.stockValue, 56);
  assert.equal(summary.consumedCost, 4);
  assert.equal(summary.rows.find(row => row.inventoryItemId === 20)?.purchased, 0);
});
