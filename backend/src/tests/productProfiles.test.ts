import assert from 'node:assert/strict';
import { test } from 'node:test';
import { presentationContent, presentationSchema, validatePresentation, profileFor } from '../modules/catalog/productProfiles';
import { productionPlan } from '../modules/operations/stockProductionRules';

test('una torta entera rinde porciones y una fatia representa una pieza vendible', () => {
  const cake = presentationSchema.parse({ kind: 'WHOLE', unitsPerSale: 1, servings: 12 });
  validatePresentation('CAKE', cake);
  assert.deepEqual(presentationContent('CAKE', cake), { servingSize: 12, servingUnit: 'porciones' });
  const slice = presentationSchema.parse({ kind: 'SLICE', unitsPerSale: 1 });
  validatePresentation('SLICE', slice);
  assert.deepEqual(presentationContent('SLICE', slice), { servingSize: 1, servingUnit: 'unidades' });
});

test('una caja conserva el número de piezas y el volumen individual por separado', () => {
  const box = presentationSchema.parse({ kind: 'CUP', unitsPerSale: 6, netQuantity: 100, netUnit: 'ml' });
  assert.equal(box.netQuantity, 100);
  assert.equal(box.unitsPerSale, 6);
  assert.deepEqual(presentationContent('DESSERT', box, 'BOX'), { servingSize: 6, servingUnit: 'unidades' });
  const minis = presentationSchema.parse({ kind: 'MINI', unitsPerSale: 4, servings: 2 });
  assert.deepEqual(presentationContent('CAKE', minis, 'BOX'), { servingSize: 4, servingUnit: 'unidades' });
});

test('cajas, packs, bandejas y bolsas conservan piezas, medidas y rendimiento separados', () => {
  for (const format of ['BOX', 'PACK', 'TRAY', 'BAG']) {
    const cups = presentationSchema.parse({ kind: 'CUP', unitsPerSale: 6, netQuantity: 150, netUnit: 'ml' });
    validatePresentation('DESSERT', cups, format);
    assert.deepEqual(presentationContent('DESSERT', cups, format), { servingSize: 6, servingUnit: 'unidades' });
    const minis = presentationSchema.parse({ kind: 'MINI', unitsPerSale: 24, servings: 2 });
    validatePresentation('CAKE', minis, format);
    assert.deepEqual(presentationContent('CAKE', minis, format), { servingSize: 24, servingUnit: 'unidades' });
    assert.equal(minis.servings, 2);
  }
});

test('por unidad vende una pieza y los vasos usan volumen en lugar de peso', () => {
  assert.throws(() => validatePresentation('DESSERT', presentationSchema.parse({ kind: 'CUP', unitsPerSale: 6 }), 'UNIT'), /Por unidad/);
  assert.equal(presentationSchema.safeParse({ kind: 'CUP', netQuantity: 150, netUnit: 'g' }).success, false);
  assert.equal(presentationSchema.safeParse({ kind: 'WEIGHT', netQuantity: 150, netUnit: 'ml' }).success, false);
  const cake = presentationSchema.parse({ kind: 'WHOLE', servings: 12 });
  validatePresentation('CAKE', cake, 'UNIT');
  assert.deepEqual(presentationContent('CAKE', cake, 'UNIT'), { servingSize: 12, servingUnit: 'porciones' });
});

test('producir bolsas y bandejas exige envases completos y redondea piezas con merma', () => {
  for (const unit of ['bolsa', 'bolsas', 'bandeja', 'bandejas']) {
    assert.throws(() => productionPlan({ yieldQuantity: 1.5, itemsJson: [] }, 1, unit, new Map()), /sin decimales/);
    const plan = productionPlan({ yieldQuantity: 1, itemsJson: [{ inventoryItemId: 1, quantity: 1, wastePercent: 10 }] }, 1, 'und', new Map([[1, unit]]));
    assert.equal(plan.items[0].quantity, 2);
  }
});

test('los tipos tienen presentaciones propias y validan porciones, peso y piezas', () => {
  assert.equal(profileFor({ productProfile: 'KEKE', family: 'CAKE' }), 'KEKE');
  assert.throws(() => validatePresentation('SLICE', presentationSchema.parse({ kind: 'WHOLE' })), /no corresponde/);
  assert.throws(() => validatePresentation('CAKE', presentationSchema.parse({ kind: 'WHOLE' })), /porciones/);
  assert.equal(presentationSchema.safeParse({ kind: 'WEIGHT', netQuantity: 250 }).success, false);
  assert.equal(presentationSchema.safeParse({ kind: 'CUP', unitsPerSale: 2.5 }).success, false);
  assert.deepEqual(presentationContent('NOUGAT', presentationSchema.parse({ kind: 'WEIGHT', netQuantity: 500, netUnit: 'g' })), { servingSize: 500, servingUnit: 'g' });
});

test('producir dos recetas multiplica las entradas y el resultado sin volver a consumir al vender', () => {
  const plan = productionPlan({ yieldQuantity: 10, itemsJson: [{ inventoryItemId: 1, quantity: 500, wastePercent: 10 }, { inventoryItemId: 2, quantity: 1, wastePercent: 0 }] }, 2, 'und', new Map([[1, 'g'], [2, 'und']]));
  assert.equal(plan.outputQuantity, 20);
  assert.deepEqual(plan.items.map(line => line.quantity), [1100, 2]);
});

test('cortar un keke entero genera diez fatias y respeta las piezas físicas con merma', () => {
  const plan = productionPlan({ yieldQuantity: 10, itemsJson: [{ inventoryItemId: 1, quantity: 1, wastePercent: 0 }] }, 1, 'und', new Map([[1, 'und']]));
  assert.equal(plan.outputQuantity, 10);
  assert.equal(plan.items[0].quantity, 1);
  assert.equal(productionPlan({ yieldQuantity: 6, itemsJson: [{ inventoryItemId: 1, quantity: 6, wastePercent: 10 }] }, 1, 'und', new Map([[1, 'und']])).items[0].quantity, 7);
  assert.equal(productionPlan({ yieldQuantity: 100, itemsJson: [{ inventoryItemId: 1, quantity: 100, wastePercent: 10 }] }, 1, 'und', new Map([[1, 'und']])).items[0].quantity, 110);
  assert.throws(() => productionPlan({ yieldQuantity: 1.5, itemsJson: [] }, 1, 'und', new Map()), /sin decimales/);
  assert.throws(() => productionPlan({ yieldQuantity: 1, itemsJson: [] }, 0, 'und', new Map()), /recetas completas/);
});
