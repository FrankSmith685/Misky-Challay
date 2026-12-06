import assert from 'node:assert/strict';
import { afterEach, beforeEach, mock, test } from 'node:test';
import type { Transaction } from 'sequelize';
import { BranchInventory, BusinessSetting, CakeProductProfile, Category, InventoryItem, Product, ProductDietaryTag, ProductVariant, Recipe, RecipeItem, sequelize } from '@database/models';
import { readyStockConnectionService } from '../modules/admin/readyStockConnection.service';
import { catalogAdminService } from '../modules/admin/catalogAdmin.service';
import type { SaleFormat } from '../modules/catalog/saleFormats';

afterEach(() => mock.restoreAll());
beforeEach(() => {
  mock.method(Category, 'findByPk', async () => ({ family: 'DESSERT', productProfile: 'DESSERT', isActive: true }) as Category);
  mock.method(sequelize, 'transaction', async (callback: (tx: Transaction) => Promise<unknown>) => callback({ LOCK: { UPDATE: 'UPDATE' } } as Transaction));
  mock.method(CakeProductProfile, 'update', async () => [1]);
});

const input = { expectedVariantVersion: 3, yieldQuantity: 1, items: [{ inventoryItemId: 10, quantity: 10, wastePercent: 0 }] };
function presentation() {
  const variant = { id: 2, productId: 1, version: 3, name: 'Caja', servingSize: 10, servingUnit: 'unidades', saleFormat: null as SaleFormat | null, basePrice: 20, isActive: true,
    save: mock.fn(async () => undefined), update: mock.fn(async (patch: object) => Object.assign(variant, patch)) };
  const product = { id: 1, version: 4, family: 'TURRON', preparationMode: 'READY_STOCK', status: 'ACTIVE', update: mock.fn(async (patch: object) => Object.assign(product, patch)) };
  mock.method(ProductVariant, 'findByPk', async () => variant as unknown as ProductVariant);
  mock.method(Product, 'findByPk', async () => product as unknown as Product);
  mock.method(CakeProductProfile, 'findOne', async () => null);
  return { variant, product };
}

for (const patch of [{ servingSize: 20 }, { servingUnit: 'cajas' }, { saleFormat: 'BOX' as const }]) {
  test(`cambiar ${Object.keys(patch)[0]} retira el preparado y conserva su conexión pendiente de revisión`, async () => {
    const { variant, product } = presentation();
    const recipes = mock.method(Recipe, 'update', async () => [1]);
    const removed = mock.method(RecipeItem, 'destroy', async () => { throw new Error('No se deben borrar equivalencias para revisarlas'); });
    await catalogAdminService.updateVariant(2, { ...patch, expectedVersion: 3 });
    assert.equal(product.status, 'INACTIVE');
    assert.equal(product.version, 5);
    assert.equal(variant.version, 4);
    assert.deepEqual(recipes.mock.calls[0].arguments[0], { isActive: false });
    assert.equal(removed.mock.callCount(), 0);
    assert.equal(variant.basePrice, 20);
  });
}

test('cambiar solo el precio conserva la equivalencia y el estado publicado', async () => {
  const { variant, product } = presentation();
  const recipes = mock.method(Recipe, 'update', async () => [1]);
  await catalogAdminService.updateVariant(2, { basePrice: 25, expectedVersion: 3 });
  assert.equal(variant.basePrice, 25);
  assert.equal(product.status, 'ACTIVE');
  assert.equal(recipes.mock.callCount(), 0);
});

test('publicar comprueba la versión al guardar y no sobrescribe un cambio simultáneo', async () => {
  const { product } = presentation();
  product.preparationMode = 'MADE_TO_ORDER';
  mock.method(ProductVariant, 'count', async () => 1);
  mock.method(CakeProductProfile, 'findByPk', async () => null);
  const update = mock.method(Product, 'update', async () => [0]);
  await assert.rejects(catalogAdminService.changeStatus(1, 'ACTIVE', 4), /durante la revisión/);
  assert.deepEqual(update.mock.calls[0].arguments[1]?.where, { id: 1, version: 4 });
  assert.equal(product.version, 4);
});

test('publicar un preparado requiere una conexión válida y permite existencias agotadas', async () => {
  const { product } = presentation(); product.status = 'INACTIVE';
  mock.method(ProductVariant, 'count', async () => 1);
  mock.method(ProductVariant, 'findAll', async () => [{ id: 2, name: 'Caja' }] as ProductVariant[]);
  mock.method(CakeProductProfile, 'findByPk', async () => ({ isActive: true, saleMode: 'STANDARD' }) as CakeProductProfile);
  mock.method(Recipe, 'findOne', async () => ({ id: 30, yieldQuantity: 1 }) as Recipe);
  mock.method(RecipeItem, 'count', async () => 1);
  mock.method(RecipeItem, 'findAll', async () => [{ inventoryItemId: 10, quantity: 10, wastePercent: 0 }] as RecipeItem[]);
  mock.method(InventoryItem, 'count', async () => 1);
  const stocks = mock.method(BranchInventory, 'findAll', async () => []);
  mock.method(Product, 'update', async () => [1]);
  await catalogAdminService.changeStatus(1, 'ACTIVE', 4);
  assert.equal(product.status, 'ACTIVE');
  assert.equal(stocks.mock.callCount(), 0);
});

test('el contenido de una presentación inactiva no retira las otras de la venta', async () => {
  const { variant, product } = presentation(); variant.isActive = false;
  const recipes = mock.method(Recipe, 'update', async () => [1]);
  await catalogAdminService.updateVariant(2, { servingSize: 20, expectedVersion: 3 });
  assert.equal(product.status, 'ACTIVE');
  assert.equal(recipes.mock.callCount(), 1);
});

test('una conexión obsoleta se rechaza antes de escribir', async () => {
  presentation();
  const recipes = mock.method(Recipe, 'findOrCreate', async () => { throw new Error('No debe escribir'); });
  await assert.rejects(readyStockConnectionService.save(2, { ...input, expectedVariantVersion: 2 }), /presentación cambió/);
  assert.equal(recipes.mock.callCount(), 0);
});

test('guardar conecta el artículo y avanza la versión sin cambiar precio ni existencias', async () => {
  const { variant, product } = presentation();
  const recipe = { id: 30, update: mock.fn(async () => undefined) };
  mock.method(Recipe, 'findOrCreate', async () => [recipe, false] as unknown as [Recipe, boolean]);
  mock.method(InventoryItem, 'count', async () => 1);
  mock.method(RecipeItem, 'destroy', async () => 1);
  const lines = mock.method(RecipeItem, 'bulkCreate', async () => []);
  mock.method(ProductDietaryTag, 'destroy', async () => 0);
  mock.method(CakeProductProfile, 'findByPk', async () => null);
  const stock = mock.method(BranchInventory, 'update', async () => { throw new Error('No debe tocar stock'); });
  const item = mock.method(InventoryItem, 'update', async () => { throw new Error('No debe tocar costo'); });
  await readyStockConnectionService.save(2, input);
  assert.equal(variant.version, 4);
  assert.equal(variant.basePrice, 20);
  assert.equal(product.version, 5);
  assert.deepEqual(lines.mock.calls[0].arguments[0], [{ ...input.items[0], recipeId: 30 }]);
  assert.equal(stock.mock.callCount(), 0);
  assert.equal(item.mock.callCount(), 0);
});

test('no permite ingredientes, duplicados ni consumos que redondean a cero', async () => {
  presentation();
  mock.method(InventoryItem, 'count', async () => 0);
  await assert.rejects(readyStockConnectionService.save(2, input), /Producto terminado/);
  await assert.rejects(readyStockConnectionService.save(2, { ...input, items: [...input.items, ...input.items] }), /sin repetir/);
  await assert.rejects(readyStockConnectionService.save(2, { ...input, yieldQuantity: 1000, items: [{ inventoryItemId: 10, quantity: 0.01, wastePercent: 0 }] }), /al menos 0.01/);
});

test('consulta costo promedio y disponible de la sucursal; usa referencia o costo desconocido cuando corresponde', async () => {
  presentation();
  mock.method(ProductVariant, 'findAll', async () => [{ id: 2, version: 3 }] as ProductVariant[]);
  const item = (id: number, unitCost: number) => ({ id, unitCost, toJSON: () => ({ id, unitCost, name: `Artículo ${id}`, unit: 'und', itemType: 'FINISHED_PRODUCT' }) });
  mock.method(InventoryItem, 'findAll', async () => [item(10, 20), item(11, 5), item(12, 0)] as InventoryItem[]);
  const stocks = mock.method(BranchInventory, 'findAll', async () => [BranchInventory.build({ branchId: 1, inventoryItemId: 10, onHand: 20, reserved: 3, averageUnitCost: 10 })]);
  mock.method(Recipe, 'findAll', async () => []);
  mock.method(BusinessSetting, 'findByPk', async () => ({ platformCommissionRate: 0.15 }) as BusinessSetting);
  const result = await readyStockConnectionService.read(1, 1);
  assert.deepEqual(stocks.mock.calls[0].arguments[0]?.where, { branchId: 1 });
  assert.equal(result.inventoryItems[0].available, 17);
  assert.equal(result.inventoryItems[0].valuationCost, 10);
  assert.equal(result.inventoryItems[0].costSource, 'AVERAGE');
  assert.equal(result.inventoryItems[1].valuationCost, 5);
  assert.equal(result.inventoryItems[1].enabledInBranch, false);
  assert.equal(result.inventoryItems[2].valuationCost, null);
  assert.equal(result.commissionRate, 0.15);
});

function inventoryConnection(unit = 'und') {
  const data = presentation();
  const recipe = { id: 30, update: mock.fn(async () => undefined) };
  const recipes = mock.method(Recipe, 'findOrCreate', async () => [recipe, false] as unknown as [Recipe, boolean]);
  mock.method(InventoryItem, 'count', async () => 1);
  mock.method(InventoryItem, 'findByPk', async () => ({ id: 10, unit }) as InventoryItem);
  mock.method(RecipeItem, 'destroy', async () => 1);
  const lines = mock.method(RecipeItem, 'bulkCreate', async () => []);
  mock.method(ProductDietaryTag, 'destroy', async () => 0);
  mock.method(CakeProductProfile, 'findByPk', async () => null);
  return { ...data, recipes, lines };
}

for (const example of [
  { content: 5, presentationUnit: 'unidades', inventoryUnit: 'und', quantity: 5 },
  { content: 2, presentationUnit: 'cajas', inventoryUnit: 'caja', quantity: 2 },
  { content: 0.5, presentationUnit: 'kg', inventoryUnit: 'kg', quantity: 0.5 },
  { content: 12, presentationUnit: 'porciones', inventoryUnit: 'und', quantity: 1 },
]) {
  test(`el descuento automático valida el contenido de ${example.content} ${example.presentationUnit}`, async () => {
    const { variant, lines } = inventoryConnection(example.inventoryUnit);
    variant.servingSize = example.content; variant.servingUnit = example.presentationUnit;
    await readyStockConnectionService.save(2, { ...input, mode: 'CONTENT', items: [{ inventoryItemId: 10, quantity: example.quantity, wastePercent: 0 }] });
    assert.equal(lines.mock.calls[0].arguments[0]?.[0].quantity, example.quantity);
    assert.equal(variant.version, 4);
  });
}

test('no permite descontar una caja de un artículo contado por unidades ni cantidades incompatibles', async () => {
  const { recipes } = inventoryConnection();
  await assert.rejects(readyStockConnectionService.save(2, { ...input, mode: 'PACKAGE', items: [{ inventoryItemId: 10, quantity: 1, wastePercent: 0 }] }), /cajas o paquetes/);
  await assert.rejects(readyStockConnectionService.save(2, { ...input, mode: 'CONTENT', items: [{ inventoryItemId: 10, quantity: 1, wastePercent: 0 }] }), /contenido y la unidad/);
  await assert.rejects(readyStockConnectionService.save(2, { ...input, mode: 'CONTENT', yieldQuantity: 2 }), /equivalencia manual/);
  await assert.rejects(readyStockConnectionService.save(2, { ...input, mode: 'CONTENT', items: [{ inventoryItemId: 10, quantity: 10, wastePercent: 5 }] }), /equivalencia manual/);
  assert.equal(recipes.mock.callCount(), 0);
});

test('una caja completa se acepta solo cuando el artículo se controla como caja', async () => {
  const { lines } = inventoryConnection('caja');
  await assert.rejects(readyStockConnectionService.save(2, { ...input, mode: 'CONTENT' }), /contenido y la unidad/);
  await readyStockConnectionService.save(2, { ...input, mode: 'PACKAGE', items: [{ inventoryItemId: 10, quantity: 1, wastePercent: 0 }] });
  assert.equal(lines.mock.calls[0].arguments[0]?.[0].quantity, 1);
});

test('las equivalencias manuales conservan cantidades distintas sin forzar una conversión', async () => {
  const { lines } = inventoryConnection('kg');
  await assert.rejects(readyStockConnectionService.save(2, { ...input, mode: 'CONTENT' }), /contenido y la unidad/);
  await readyStockConnectionService.save(2, { ...input, mode: 'MANUAL', items: [{ inventoryItemId: 10, quantity: 0.5, wastePercent: 0 }] });
  assert.equal(lines.mock.calls[0].arguments[0]?.[0].quantity, 0.5);
});

for (const format of ['BOX', 'PACK', 'TRAY', 'BAG'] as const) {
  test(`${format}: un formato necesita contenido y no puede usar cajas como medida interior`, async () => {
    const { variant } = presentation();
    const writes = mock.method(Recipe, 'update', async () => [1]);
    await assert.rejects(catalogAdminService.updateVariant(2, { saleFormat: format, servingSize: null }), /cuánto contiene/);
    await assert.rejects(catalogAdminService.updateVariant(2, { saleFormat: format, servingUnit: 'cajas' }), /formato de venta/);
    await assert.rejects(catalogAdminService.addVariant(1, { name: 'Caja vacía', saleFormat: format, basePrice: 100 }), /cuánto contiene/);
    await assert.rejects(catalogAdminService.createProduct({ name: 'Turrón', categoryId: 2, type: 'FIXED', variantName: 'Caja', basePrice: 100, saleFormat: format, servingSize: 1, servingUnit: 'cajas' }), /formato de venta/);
    assert.equal(writes.mock.callCount(), 0);
    assert.equal(variant.version, 3);
  });
}

for (const example of [
  { format: 'BOX' as const, unit: 'und', mode: 'CONTENT' as const, quantity: 5 },
  { format: 'BOX' as const, unit: 'caja', mode: 'PACKAGE' as const, quantity: 1 },
  { format: 'PACK' as const, unit: 'pack', mode: 'PACKAGE' as const, quantity: 1 },
  { format: 'TRAY' as const, unit: 'und', mode: 'CONTENT' as const, quantity: 5 },
  { format: 'TRAY' as const, unit: 'bandeja', mode: 'PACKAGE' as const, quantity: 1 },
  { format: 'BAG' as const, unit: 'und', mode: 'CONTENT' as const, quantity: 5 },
  { format: 'BAG' as const, unit: 'bolsas', mode: 'PACKAGE' as const, quantity: 1 },
]) {
  test(`${example.format} de 5 unidades descuenta ${example.quantity} ${example.unit} sin alterar su contenido`, async () => {
    const { variant, lines } = inventoryConnection(example.unit);
    variant.saleFormat = example.format; variant.servingSize = 5; variant.basePrice = 100;
    await readyStockConnectionService.save(2, { ...input, mode: example.mode, items: [{ inventoryItemId: 10, quantity: example.quantity, wastePercent: 0 }] });
    assert.equal(lines.mock.calls[0].arguments[0]?.[0].quantity, example.quantity);
    assert.equal(variant.servingSize, 5);
    assert.equal(variant.basePrice, 100);
  });
}

test('el descuento de un envase completo exige que el formato coincida; otra conversión es manual', async () => {
  const { variant, recipes } = inventoryConnection('pack');
  variant.saleFormat = 'BOX';
  await assert.rejects(readyStockConnectionService.save(2, { ...input, mode: 'PACKAGE', items: [{ inventoryItemId: 10, quantity: 1, wastePercent: 0 }] }), /cajas o paquetes/);
  variant.saleFormat = 'UNIT';
  await assert.rejects(readyStockConnectionService.save(2, { ...input, mode: 'PACKAGE', items: [{ inventoryItemId: 10, quantity: 1, wastePercent: 0 }] }), /cajas o paquetes/);
  variant.saleFormat = 'TRAY';
  await assert.rejects(readyStockConnectionService.save(2, { ...input, mode: 'PACKAGE', items: [{ inventoryItemId: 10, quantity: 1, wastePercent: 0 }] }), /según el formato/);
  variant.saleFormat = 'BAG';
  await assert.rejects(readyStockConnectionService.save(2, { ...input, mode: 'PACKAGE', items: [{ inventoryItemId: 10, quantity: 1, wastePercent: 0 }] }), /según el formato/);
  assert.equal(recipes.mock.callCount(), 0);
});

test('cambiar solo el formato valida también la presentación guardada antes de escribir', async () => {
  const { variant } = presentation();
  Object.assign(variant, { saleFormat: 'BOX', presentationJson: { kind: 'INDIVIDUAL', unitsPerSale: 10, flavor: '' } });
  const writes = mock.method(Recipe, 'update', async () => [1]);
  await assert.rejects(catalogAdminService.updateVariant(2, { saleFormat: 'UNIT' }), /Por unidad vende una pieza/);
  assert.equal(variant.version, 3);
  assert.equal(variant.saleFormat, 'BOX');
  assert.equal(writes.mock.callCount(), 0);
});

test('crear un producto y agregar otra presentación guarda el formato separado del contenido y del precio', async () => {
  mock.method(Category, 'findOne', async () => ({ id: 2, family: 'NOUGAT' }) as Category);
  mock.method(Product, 'findOne', async () => null);
  mock.method(Product, 'create', async () => ({ id: 901, preparationMode: 'READY_STOCK' }) as Product);
  mock.method(CakeProductProfile, 'create', async () => ({}) as CakeProductProfile);
  const writes: Array<Record<string, unknown>> = [];
  mock.method(ProductVariant, 'create', async (attributes: Record<string, unknown>) => { writes.push(attributes); return attributes as unknown as ProductVariant; });
  await catalogAdminService.createProduct({ name: 'Turrón de Doña Pepa', categoryId: 2, type: 'FIXED', family: 'NOUGAT', preparationMode: 'READY_STOCK', variantName: 'Caja de turrones', saleFormat: 'BOX', servingSize: 5, servingUnit: 'unidades', basePrice: 100 });
  mock.method(Product, 'findByPk', async () => ({ id: 901, slug: 'turron', family: 'NOUGAT', status: 'DRAFT' }) as Product);
  mock.method(ProductVariant, 'count', async () => 1);
  await catalogAdminService.addVariant(901, { name: 'Pack de tres', saleFormat: 'PACK', servingSize: 3, servingUnit: 'unidades', basePrice: 60 });
  assert.deepEqual(writes.map(({ saleFormat, servingSize, servingUnit, basePrice }) => ({ saleFormat, servingSize, servingUnit, basePrice })), [
    { saleFormat: 'BOX', servingSize: 5, servingUnit: 'unidades', basePrice: 100 },
    { saleFormat: 'PACK', servingSize: 3, servingUnit: 'unidades', basePrice: 60 },
  ]);
});
