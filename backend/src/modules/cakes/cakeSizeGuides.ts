import type { CakeSizeGuide } from '@database/models/cakeProduction.model';
import { ApiError } from '@shared/errors/ApiError';

interface ActiveVariant { id: number; servingSize: number | null; servingUnit: string | null }

/** Returns the customer-facing range, falling back to the recipe reference. */
export const standardRangeForVariant = (
  guides: CakeSizeGuide[] | null | undefined,
  variantId: number,
  fallback: number,
) => guides?.find((guide) => guide.variantId === variantId) ?? {
  variantId,
  diameterCm: null,
  minServings: fallback,
  maxServings: fallback,
};

export const standardMaxServings = (
  guides: CakeSizeGuide[] | null | undefined,
  variantId: number,
  fallback: number,
) => standardRangeForVariant(guides, variantId, fallback).maxServings;

/** Keeps public ranges ordered and separate from recipe/pricing references. */
export const validateCakeSizeGuides = (
  guides: CakeSizeGuide[],
  variants: ActiveVariant[],
  baseVariantId: number,
  customEnabled: boolean,
  customMinServings: number,
) => {
  if (!guides.length) return;
  if (guides.length !== variants.length || new Set(guides.map((guide) => guide.variantId)).size !== guides.length) {
    throw ApiError.unprocessable('Configura un rango para cada presentacion activa');
  }
  const byId = new Map(variants.map((variant) => [variant.id, variant]));
  for (const guide of guides) {
    const variant = byId.get(guide.variantId);
    const referenceServings = Number(variant?.servingSize);
    if (!variant || variant.servingUnit !== 'porciones' || !Number.isSafeInteger(referenceServings) || referenceServings < 1) {
      throw ApiError.unprocessable('Cada rango debe corresponder a una presentacion activa de torta');
    }
    if (!Number.isSafeInteger(guide.minServings) || !Number.isSafeInteger(guide.maxServings)
      || guide.minServings < 1 || guide.maxServings > 500 || guide.minServings > guide.maxServings) {
      throw ApiError.unprocessable('El minimo no puede superar el maximo de porciones');
    }
    if (guide.diameterCm !== null && (!Number.isFinite(guide.diameterCm) || guide.diameterCm < 8 || guide.diameterCm > 80 || Math.round(guide.diameterCm * 2) !== guide.diameterCm * 2)) {
      throw ApiError.unprocessable('El diametro debe estar entre 8 y 80 cm, en pasos de 0.5');
    }
  }
  const ordered = [...guides].sort((a, b) => Number(byId.get(a.variantId)!.servingSize) - Number(byId.get(b.variantId)!.servingSize));
  for (let index = 1; index < ordered.length; index++) {
    if (ordered[index].minServings <= ordered[index - 1].maxServings || ordered[index].maxServings <= ordered[index - 1].maxServings) {
      throw ApiError.unprocessable('Los rangos de porciones deben crecer sin superponerse');
    }
  }
  const diameters = ordered.map((guide) => guide.diameterCm).filter((value): value is number => value !== null);
  if (diameters.length === ordered.length && diameters.some((diameter, index) => index > 0 && diameter <= diameters[index - 1])) {
    throw ApiError.unprocessable('Los diametros deben crecer con cada tamano');
  }
  const largest = ordered[ordered.length - 1];
  if (largest.variantId !== baseVariantId) throw ApiError.unprocessable('Usa la presentacion mayor como base para porciones adicionales');
  if (customEnabled && customMinServings !== largest.maxServings + 1) throw ApiError.unprocessable('Las porciones adicionales deben comenzar justo después del rango mayor');
};
