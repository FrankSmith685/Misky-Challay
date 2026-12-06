import { CakeProductProfile, Product, ProductVariant, Recipe } from '@database/models';
import { ApiError } from '@shared/errors/ApiError';
import { standardMaxServings } from './cakeSizeGuides';

/** Same serving rule is used by pricing, inventory and production. */
export const resolveCakeCustomServings = async (productId: number, variantId: number, requestedServings?: number | null) => {
  if (requestedServings == null) return { scale: 1, extraPrice: 0, requestedServings: null };
  const profile = await CakeProductProfile.findByPk(productId);
  const rule = profile?.customServingsJson;
  const variant = await ProductVariant.findByPk(variantId);
  const product = await Product.findByPk(productId);
  const base = Number(variant?.servingSize);
  const standardMax = Number.isSafeInteger(base) ? standardMaxServings(rule?.sizeGuides, variantId, base) : 0;
  if (!profile?.isActive || profile.saleMode === 'ADVANCED' || !rule?.enabled
    || product?.family !== 'CAKE' || product.preparationMode !== 'MADE_TO_ORDER'
    || !variant?.isActive || variant.productId !== productId || rule.baseVariantId !== variantId
    || variant.saleFormat && variant.saleFormat !== 'UNIT'
    || variant.servingUnit !== 'porciones' || !Number.isSafeInteger(base) || base < 1
    || !Number.isSafeInteger(requestedServings) || requestedServings <= standardMax
    || requestedServings < rule.minServings
    || (rule.sizeGuides?.length && rule.minServings !== standardMax + 1)
    || !Number.isFinite(rule.pricePerExtraServing) || rule.pricePerExtraServing <= 0) {
    throw ApiError.unprocessable('Estas porciones no tienen precio automatico. Solicita una cotizacion a medida.');
  }
  if (requestedServings > rule.maxServings) {
    throw ApiError.unprocessable(`El límite es de ${rule.maxServings} porciones para esta presentación.`);
  }
  if (!await Recipe.count({ where: { variantId, isActive: true } })) throw ApiError.unprocessable('La receta base ya no esta disponible para estas porciones');
  return {
    scale: requestedServings / base,
    extraPrice: Math.round((requestedServings - base) * rule.pricePerExtraServing * 100) / 100,
    requestedServings,
  };
};
