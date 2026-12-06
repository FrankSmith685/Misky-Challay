import { Op } from 'sequelize';
import { BranchInventory, CakeProductProfile, InventoryItem, Product, ProductDietaryTag, ProductVariant, Recipe, RecipeItem, sequelize } from '@database/models';
import { ApiError } from '@shared/errors/ApiError';
import { getPlatformCommissionRate } from '@modules/cakes/cakeCommission.service';

import { assortmentFor } from '@modules/catalog/productChoices';
import { salePackageUnit } from '@modules/catalog/saleFormats';

export interface StockConnectionInput {
  expectedVariantVersion: number;
  mode?: 'CONTENT' | 'PACKAGE' | 'MANUAL';
  yieldQuantity: number;
  items: Array<{ inventoryItemId: number; quantity: number; wastePercent: number }>;
}

const inventoryUnit = (raw: string | null) => {
  const unit = raw?.trim().toLowerCase() ?? '';
  const aliases: Record<string, string> = {
    und: 'unidades', unidad: 'unidades', unidades: 'unidades', pza: 'unidades', pzas: 'unidades',
    caja: 'cajas', cajas: 'cajas', paquete: 'paquetes', paquetes: 'paquetes', pack: 'paquetes', packs: 'paquetes',
    bandeja: 'bandejas', bandejas: 'bandejas', bolsa: 'bolsas', bolsas: 'bolsas',
  };
  return aliases[unit] ?? unit;
};

export const readyStockConnectionService = {
  async read(productId: number, branchId: number) {
    const product = await Product.findByPk(productId);
    if (!product || product.preparationMode !== 'READY_STOCK') throw ApiError.notFound('Producto preparado no encontrado');
    const variants = await ProductVariant.findAll({ where: { productId }, attributes: ['id', 'version'] });
    const [items, stocks, recipes, commissionRate] = await Promise.all([
      InventoryItem.findAll({ where: { isActive: true, itemType: 'FINISHED_PRODUCT' }, attributes: ['id', 'code', 'name', 'unit', 'unitCost', 'imageUrl', 'itemType'], order: [['name', 'ASC']] }),
      BranchInventory.findAll({ where: { branchId } }),
      Recipe.findAll({ where: { variantId: { [Op.in]: variants.map(variant => variant.id) } }, include: [{ model: RecipeItem, as: 'items' }] }),
      getPlatformCommissionRate(),
    ]);
    const stockById = new Map(stocks.map(stock => [stock.inventoryItemId, stock]));
    return {
      branchId, commissionRate,
      inventoryItems: items.map(item => {
        const stock = stockById.get(item.id);
        const averageCost = Number(stock?.averageUnitCost ?? 0);
        const referenceCost = Number(item.unitCost);
        return { ...item.toJSON(), unitCost: referenceCost, enabledInBranch: Boolean(stock), available: stock ? Number(stock.available) : 0,
          valuationCost: averageCost > 0 ? averageCost : referenceCost > 0 ? referenceCost : null,
          costSource: averageCost > 0 ? 'AVERAGE' : referenceCost > 0 ? 'REFERENCE' : 'MISSING' };
      }),
      connections: await Promise.all(variants.map(async variant => {
        const recipe = recipes.find(row => row.variantId === variant.id);
        return { variantId: variant.id, version: variant.version, assortment: product.type === 'CUSTOMIZABLE' ? await assortmentFor(productId, variant.id, branchId) : null, recipe: recipe ? { isActive: recipe.isActive, yieldQuantity: Number(recipe.yieldQuantity),
          items: (recipe.items ?? []).map(line => ({ inventoryItemId: line.inventoryItemId, quantity: Number(line.quantity), wastePercent: Number(line.wastePercent) })) } : null };
      })),
    };
  },

  async save(variantId: number, input: StockConnectionInput) {
    if (input.mode !== undefined && !['CONTENT', 'PACKAGE', 'MANUAL'].includes(input.mode)) throw ApiError.unprocessable('Elige una forma válida de descontar el inventario.');
    if (!Number.isInteger(input.yieldQuantity) || input.yieldQuantity < 1 || input.yieldQuantity > 1000
      || input.items.length > 100 || input.items.some(line => !Number.isInteger(line.inventoryItemId) || line.inventoryItemId <= 0
        || !Number.isFinite(line.quantity) || line.quantity < 0.01 || line.quantity > 100000
        || Math.abs(line.quantity * 100 - Math.round(line.quantity * 100)) > 1e-6
        || !Number.isFinite(line.wastePercent) || line.wastePercent < 0 || line.wastePercent > 100)) {
      throw ApiError.unprocessable('Revisa las cantidades, el rendimiento y la merma de la conexión.');
    }
    return sequelize.transaction(async transaction => {
      const variant = await ProductVariant.findByPk(variantId, { transaction, lock: transaction.LOCK.UPDATE });
      if (!variant) throw ApiError.notFound('Presentación no encontrada');
      if (variant.version !== input.expectedVariantVersion) throw ApiError.conflict('La presentación cambió. Actualiza la ficha y revisa la equivalencia antes de guardar.');
      const product = await Product.findByPk(variant.productId, { transaction, lock: transaction.LOCK.UPDATE });
      if (!product || product.preparationMode !== 'READY_STOCK') throw ApiError.unprocessable('Esta conexión corresponde a un producto preparado.');
      if (product.type === 'CUSTOMIZABLE' && await assortmentFor(product.id, variant.id, undefined, transaction)) throw ApiError.unprocessable('Esta presentación usa un surtido a elección. Retira su grupo antes de guardar una composición fija');
      const ids = [...new Set(input.items.map(line => line.inventoryItemId))];
      if (!ids.length || ids.length !== input.items.length) throw ApiError.unprocessable('Selecciona productos terminados sin repetirlos.');
      if (input.items.some(line => Math.round(line.quantity * (1 + line.wastePercent / 100) / input.yieldQuantity * 100) <= 0)) {
        throw ApiError.unprocessable('Cada artículo debe descontar al menos 0.01 de su unidad por presentación. Revisa la equivalencia.');
      }
      const valid = await InventoryItem.count({ where: { id: { [Op.in]: ids }, isActive: true, itemType: 'FINISHED_PRODUCT' }, transaction });
      if (valid !== ids.length) throw ApiError.unprocessable('Selecciona artículos activos de tipo Producto terminado.');
      if (input.mode === 'CONTENT' || input.mode === 'PACKAGE') {
        if (input.items.length !== 1 || input.yieldQuantity !== 1 || input.items[0].wastePercent !== 0) throw ApiError.unprocessable('Las conexiones automáticas usan un artículo por venta y sin merma. Usa una equivalencia manual para otros casos.');
        const item = await InventoryItem.findByPk(ids[0], { transaction, lock: transaction.LOCK.UPDATE });
        if (!item) throw ApiError.unprocessable('Selecciona un producto terminado disponible.');
        const unit = inventoryUnit(item.unit);
        const byPortions = variant.servingUnit === 'porciones';
        const contentUnit = byPortions ? 'unidades' : inventoryUnit(variant.servingUnit || 'unidades');
        const contentQuantity = byPortions ? 1 : Number(variant.servingSize) > 0 ? Number(variant.servingSize) : 1;
        if (input.mode === 'CONTENT' && (unit !== contentUnit || Math.abs(input.items[0].quantity - contentQuantity) > 1e-6)) {
          throw ApiError.unprocessable('El descuento debe coincidir con el contenido y la unidad de la presentación. Usa una equivalencia manual para medidas distintas.');
        }
        const packageUnit = salePackageUnit(variant.saleFormat);
        const validPackage = variant.saleFormat ? unit === packageUnit : ['cajas', 'paquetes', 'bandejas', 'bolsas'].includes(unit);
        if (input.mode === 'PACKAGE' && (!validPackage || unit === contentUnit || input.items[0].quantity !== 1)) {
          throw ApiError.unprocessable('La presentación completa requiere un artículo controlado en cajas o paquetes, bandejas o bolsas, según el formato elegido. Los artículos en unidades se descuentan según su contenido.');
        }
      }
      const [recipe] = await Recipe.findOrCreate({ where: { variantId }, defaults: { productId: product.id, variantId, yieldQuantity: input.yieldQuantity, isActive: true }, transaction });
      await recipe.update({ yieldQuantity: input.yieldQuantity, isActive: true }, { transaction });
      await RecipeItem.destroy({ where: { recipeId: recipe.id }, transaction });
      await RecipeItem.bulkCreate(input.items.map(line => ({ ...line, recipeId: recipe.id })), { transaction });
      await variant.update({ version: variant.version + 1 }, { transaction });
      await CakeProductProfile.update({ isActive: true, minLeadHours: 0 }, { where: { productId: product.id }, transaction });
      await product.update({  version: product.version + 1 }, { transaction });
      await ProductDietaryTag.destroy({ where: { productId: product.id }, transaction });

      return { variantId, recipeId: recipe.id };
    });
  },
};
