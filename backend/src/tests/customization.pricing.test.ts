import assert from 'node:assert/strict';
import { afterEach, mock, test } from 'node:test';
import { BranchOptionAvailability, BuilderRelease, CakeProductProfile, CakeTheme, CustomizationGroup, OptionIncompatibility, Product, ProductCustomizationGroup, ProductVariant, Recipe } from '@database/models';
import { customizationService } from '../modules/customization/customization.service';

afterEach(() => mock.restoreAll());

function prepare({ fixed = false, branchPrice = 15 } = {}) {
  const variant = { id: 41, productId: 14, name: 'Mediana', basePrice: 145, servingSize: 14, servingUnit: 'porciones', isActive: true, isDefault: true, saleFormat: 'UNIT' };
  const product = { id: 14, name: 'Crea tu torta', slug: 'torta-a-tu-gusto', type: fixed ? 'FIXED' : 'CUSTOMIZABLE', family: 'CAKE', status: 'ACTIVE', preparationMode: 'MADE_TO_ORDER', variants: [variant] } as unknown as Product;
  const profile = { productId: 14, isActive: true, saleMode: 'SEMI_CUSTOM', minLeadHours: 48, customServingsJson: { enabled: true, baseVariantId: 41, minServings: 15, maxServings: 50, pricePerExtraServing: 8 } } as unknown as CakeProductProfile;
  mock.method(Product, 'findByPk', async () => product);
  mock.method(ProductVariant, 'findByPk', async () => variant as unknown as ProductVariant);
  mock.method(CakeProductProfile, 'findByPk', async () => profile);
  mock.method(Recipe, 'count', async () => 1);
  mock.method(BuilderRelease, 'findOne', async () => null);
  mock.method(OptionIncompatibility, 'findAll', async () => []);
  mock.method(BranchOptionAvailability, 'findAll', async () => [{ optionId: 42, priceOverride: branchPrice, isAvailable: true }] as BranchOptionAvailability[]);
  const option = (id: number, name: string, priceDelta: number, chargeAlways = false, scale = true) => ({
    id, name, priceDelta, chargeAlways, cakeScaleWithServings: scale, maxPerItem: 6, sortOrder: id, status: 'ACTIVE', inventoryItemId: null,
  });
  const groups = [
    { id: 5, name: 'Bizcocho', minSelection: 1, maxSelection: 1, freeQuantity: 1, options: [option(42, 'Naranja', 15, true)] },
    { id: 6, name: 'Relleno', minSelection: 1, maxSelection: 1, freeQuantity: 1, options: [option(49, 'Ganache de café', 0)] },
    { id: 13, name: 'Adicionales', minSelection: 0, maxSelection: 6, freeQuantity: 1, options: [option(31, 'Fruta', 6), option(32, 'Chocolate', 12), option(33, 'Topper', 5, true, false)] },
  ].map(group => ({ ...group, code: `TEST-${group.id}`, isActive: true, selectionType: 'MULTIPLE', sortOrder: group.id })) as unknown as CustomizationGroup[];
  mock.method(ProductCustomizationGroup, 'findAll', async () => groups.map(group => ({ variantId: null, get: () => group })) as unknown as ProductCustomizationGroup[]);
  return { variant, product, profile };
}
const base = { productId: 14, variantId: 41, quantity: 1, selections: [{ optionId: 42, quantity: 1 }, { optionId: 49, quantity: 1 }] };

test('la combinación de la foto cuesta 145 + 15 = 160 y mantiene el desglose al cotizar nuevamente', async () => {
  prepare();
  const first = await customizationService.quote(base);
  assert.equal(first.basePrice, 145);
  assert.equal(first.extrasTotal, 15);
  assert.equal(first.unitPrice, 160);
  assert.equal(first.lineTotal, 160);
  assert.equal(first.selections.find(line => line.optionId === 49)?.lineExtra, 0);
  assert.deepEqual(await customizationService.quote(base), first);
});
test('multiplica el precio completo por unidades, sin perder ni duplicar suplementos', async () => {
  prepare();
  const result = await customizationService.quote({ ...base, quantity: 2 });
  assert.equal(result.unitPrice, 160);
  assert.equal(result.extrasTotal, 15);
  assert.equal(result.lineTotal, 320);
});
test('aplica las unidades incluidas al extra más caro y cobra siempre los suplementos', async () => {
  prepare();
  const result = await customizationService.quote({ ...base, quantity: 2, selections: [...base.selections, { optionId: 31, quantity: 2 }, { optionId: 32, quantity: 1 }, { optionId: 33, quantity: 1 }] });
  assert.equal(result.extrasTotal, 32); // Naranja 15 + fruta 12 + topper 5; chocolate incluido.
  assert.equal(result.unitPrice, 177);
  assert.equal(result.lineTotal, 354);
});
test('escala solo los extras por porciones y redondea antes de multiplicar unidades', async () => {
  prepare();
  const result = await customizationService.quote({ ...base, requestedServings: 15, quantity: 2, selections: [...base.selections, { optionId: 33, quantity: 1 }] });
  assert.equal(result.basePrice, 153);
  assert.equal(result.extrasTotal, 21.07); // Naranja 15 * 15/14; topper sin escala.
  assert.equal(result.unitPrice, 174.07);
  assert.equal(result.lineTotal, 348.14);
});
test('el precio de sucursal prevalece al cotizar para esa sucursal', async () => {
  prepare({ branchPrice: 18 });
  assert.equal((await customizationService.quote({ ...base, branchId: 1 })).lineTotal, 163);
});
for (const fixed of [false, true]) test(`conserva el suplemento del diseño en una torta ${fixed ? 'fija' : 'personalizable'}`, async () => {
  prepare({ fixed });
  mock.method(CakeTheme, 'findByPk', async () => ({
    id: 8, productId: 14, name: 'Floral', slug: 'floral', theme: 'Flores', imageUrlsJson: [],
    isActive: true, saleMode: 'CONFIGURED', version: 1, minLeadHours: 48,
    variantRulesJson: [{ variantId: 41, priceDelta: 21, materials: [], effort: {}, excludedOptionIds: [], hiddenGroupIds: [] }],
  }) as unknown as CakeTheme);
  const result = await customizationService.quote({ ...base, selections: fixed ? [] : base.selections, quantity: 2, themeId: 8, themeVersion: 1 });
  assert.equal(result.extrasTotal, fixed ? 21 : 36);
  assert.equal(result.lineTotal, fixed ? 332 : 362);
  assert.equal(result.theme?.priceDelta, 21);
});
