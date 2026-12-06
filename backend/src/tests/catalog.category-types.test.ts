import assert from 'node:assert/strict';
import { afterEach, beforeEach, mock, test } from 'node:test';
import type { Transaction } from 'sequelize';
import { CakeProductProfile, Category, Product, ProductVariant, sequelize } from '@database/models';
import { catalogAdminService } from '../modules/admin/catalogAdmin.service';
import { PRODUCT_PROFILES, PROFILE_FAMILIES, type ProductProfile } from '../modules/catalog/productProfiles';

afterEach(() => mock.restoreAll());
beforeEach(() => mock.method(sequelize, 'transaction', async (run: (transaction: Transaction) => Promise<unknown>) => run({ LOCK: { UPDATE: 'UPDATE' } } as Transaction)));
const categories: Array<[string, ProductProfile]> = [['Tortas', 'CAKE'], ['Tortas 24 horas', 'CAKE'], ['Postres', 'DESSERT'], ['Turrones', 'NOUGAT'], ['Kekes', 'KEKE'], ['Bocaditos', 'BITES'], ['Fatias', 'SLICE']];

for (const [name, productProfile] of categories) {
  test(`${name}: crear rechaza todos los tipos ajenos antes de escribir`, async () => {
    mock.method(Category, 'findOne', async () => ({ id: 1, name, productProfile, family: PROFILE_FAMILIES[productProfile], isActive: true }) as Category);
    const writes = mock.method(Product, 'create', async () => { throw new Error('No debe escribir'); });
    for (const other of PRODUCT_PROFILES.filter(profile => profile !== productProfile)) {
      await assert.rejects(catalogAdminService.createProduct({ name: 'Producto de prueba', categoryId: 1, type: 'FIXED', productProfile: other, family: PROFILE_FAMILIES[other], variantName: 'Principal', basePrice: 30 }), /tipo debe corresponder/);
    }
    assert.equal(writes.mock.callCount(), 0);
  });
  test(`${name}: crear deriva el tipo de la categoría y lo conserva en el borrador`, async () => {
    mock.method(Category, 'findOne', async () => ({ id: 1, name, productProfile, family: PROFILE_FAMILIES[productProfile], isActive: true }) as Category);
    mock.method(Product, 'findOne', async () => null);
    const writes = mock.method(Product, 'create', async (input: Record<string, unknown>) => ({ ...input, id: 91 }) as unknown as Product);
    mock.method(ProductVariant, 'create', async () => ({ id: 92 }) as ProductVariant);
    mock.method(CakeProductProfile, 'create', async () => ({}) as CakeProductProfile);
    await catalogAdminService.createProduct({ name: 'Producto de prueba', categoryId: 1, type: 'FIXED', variantName: 'Principal', basePrice: 30 });
    assert.equal(writes.mock.calls[0].arguments[0]!.productProfile, productProfile);
    assert.equal(writes.mock.calls[0].arguments[0]!.family, PROFILE_FAMILIES[productProfile]);
    assert.equal(writes.mock.calls[0].arguments[0]!.status, 'DRAFT');
  });
}

test('editar la misma categoría rechaza Keke y Fatia aunque compartan la familia Postres', async () => {
  const save = mock.fn(async () => undefined);
  const product = { id: 91, categoryId: 3, family: 'DESSERT', productProfile: 'DESSERT', status: 'DRAFT', version: 1, save };
  mock.method(Product, 'findByPk', async () => product as unknown as Product);
  const category = { id: 3, family: 'DESSERT', productProfile: 'DESSERT', isActive: true } as Category;
  mock.method(Category, 'findOne', async () => category);
  mock.method(Category, 'findByPk', async () => category);
  for (const wrong of ['KEKE', 'SLICE'] as const) for (const categoryId of [undefined, 3]) {
    await assert.rejects(catalogAdminService.updateProduct(91, { categoryId, productProfile: wrong, family: 'DESSERT', expectedVersion: 1 }), /tipo debe corresponder/);
  }
  assert.equal(save.mock.callCount(), 0);
  assert.equal(product.productProfile, 'DESSERT');
});

test('un producto anterior incompatible no se puede publicar ni duplicar', async () => {
  const product = { id: 91, categoryId: 1, family: 'DESSERT', productProfile: 'KEKE', status: 'DRAFT', version: 1 } as Product;
  mock.method(Product, 'findByPk', async () => product);
  mock.method(Category, 'findByPk', async () => ({ id: 1, family: 'CAKE', productProfile: 'CAKE', isActive: true }) as Category);
  mock.method(ProductVariant, 'count', async () => 1);
  const updates = mock.method(Product, 'update', async () => { throw new Error('No debe publicar'); });
  const copies = mock.method(Product, 'create', async () => { throw new Error('No debe duplicar'); });
  await assert.rejects(catalogAdminService.changeStatus(91, 'ACTIVE'), /tipo debe corresponder/);
  await assert.rejects(catalogAdminService.duplicateProduct(91), /tipo debe corresponder/);
  assert.equal(updates.mock.callCount(), 0);
  assert.equal(copies.mock.callCount(), 0);
});

test('editar otros datos tampoco guarda una combinación anterior incompatible', async () => {
  const save = mock.fn(async () => undefined);
  mock.method(Product, 'findByPk', async () => ({ id: 91, categoryId: 1, family: 'DESSERT', productProfile: 'KEKE', status: 'DRAFT', version: 1, save }) as unknown as Product);
  mock.method(Category, 'findByPk', async () => ({ id: 1, family: 'CAKE', productProfile: 'CAKE' }) as Category);
  await assert.rejects(catalogAdminService.updateProduct(91, { name: 'Solo otro nombre' }), /tipo debe corresponder/);
  assert.equal(save.mock.callCount(), 0);
});

test('crear categorías guarda el tipo exacto, incluidos Keke y Fatia que comparten familia', async () => {
  mock.method(Category, 'findOne', async () => null);
  const writes = mock.method(Category, 'create', async (input: Record<string, unknown>) => input as unknown as Category);
  for (const [name, productProfile] of categories) await catalogAdminService.createCategory({ name, productProfile, family: PROFILE_FAMILIES[productProfile] });
  assert.deepEqual(writes.mock.calls.map(call => call.arguments[0]!.productProfile), categories.map(([, profile]) => profile));
  await assert.rejects(catalogAdminService.createCategory({ name: 'Inválida', productProfile: 'KEKE', family: 'CAKE' }), /familia debe coincidir/);
});

test('el tipo de una categoría con productos no se cambia dejando combinaciones incompatibles', async () => {
  const save = mock.fn(async () => undefined);
  const category = { id: 1, name: 'Tortas', family: 'CAKE', productProfile: 'CAKE', version: 1, save };
  mock.method(Category, 'findByPk', async () => category as unknown as Category);
  mock.method(Product, 'findAll', async () => [{ productProfile: 'CAKE', family: 'CAKE' }] as Product[]);
  await assert.rejects(catalogAdminService.updateCategory(1, { productProfile: 'KEKE', family: 'DESSERT', expectedVersion: 1 }), /contiene productos de otro tipo/);
  assert.equal(save.mock.callCount(), 0);
  assert.equal(category.productProfile, 'CAKE');
});

test('enviar de nuevo la familia de Kekes conserva su tipo específico', async () => {
  const category = { id: 1, family: 'DESSERT', productProfile: 'KEKE', version: 1, save: async () => undefined };
  mock.method(Category, 'findByPk', async () => category as unknown as Category);
  await catalogAdminService.updateCategory(1, { family: 'DESSERT', expectedVersion: 1 });
  assert.equal(category.productProfile, 'KEKE');
});
