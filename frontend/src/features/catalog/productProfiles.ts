import type { ProductFamily } from './pastry';
import { isGroupedSaleFormat } from './salePresentation';

export const PRODUCT_PROFILES = { CAKE: 'Torta', DESSERT: 'Postre', NOUGAT: 'Turrón', KEKE: 'Keke', BITES: 'Bocaditos', SLICE: 'Fatia / tajada' } as const;
export type ProductProfile = keyof typeof PRODUCT_PROFILES;
export const PROFILE_FAMILIES: Record<ProductProfile, ProductFamily> = { CAKE: 'CAKE', DESSERT: 'DESSERT', NOUGAT: 'NOUGAT', KEKE: 'DESSERT', BITES: 'BITES', SLICE: 'DESSERT' };
export const PRESENTATION_KINDS = { WHOLE: 'Entero', HALF: 'Medio', SLICE: 'Porción individual', INDIVIDUAL: 'Individual', MINI: 'Mini', CUP: 'En vaso', TRAY: 'En bandeja', WEIGHT: 'Por peso' } as const;
export interface Presentation {
  kind: keyof typeof PRESENTATION_KINDS;
  unitsPerSale: number;
  servings?: number | null;
  netQuantity?: number | null;
  netUnit?: 'g' | 'kg' | 'ml' | 'l' | null;
  diameterCm?: number | null;
  flavor: string;
}
export const PROFILE_KINDS: Record<ProductProfile, Presentation['kind'][]> = {
  CAKE: ['WHOLE', 'HALF', 'SLICE', 'MINI'], DESSERT: ['INDIVIDUAL', 'CUP', 'TRAY', 'WHOLE', 'SLICE'],
  NOUGAT: ['WEIGHT', 'INDIVIDUAL'], KEKE: ['WHOLE', 'MINI', 'SLICE'], BITES: ['INDIVIDUAL', 'MINI', 'TRAY'], SLICE: ['SLICE'],
};
export const DEFAULT_STAGES: Record<ProductProfile, string[]> = {
  CAKE: ['DESIGN', 'BAKING', 'COOLING', 'FILLING', 'DECORATING', 'QA', 'DISPATCH'],
  DESSERT: ['COOLING', 'FILLING', 'DECORATING', 'QA', 'DISPATCH'], NOUGAT: ['BAKING', 'COOLING', 'FILLING', 'QA', 'DISPATCH'],
  KEKE: ['BAKING', 'COOLING', 'DECORATING', 'QA', 'DISPATCH'], BITES: ['BAKING', 'COOLING', 'FILLING', 'QA', 'DISPATCH'], SLICE: ['QA', 'DISPATCH'],
};
export const profileFor = (product: { productProfile?: ProductProfile | null; family?: string }): ProductProfile => product.productProfile ?? (product.family && product.family in PRODUCT_PROFILES ? product.family as ProductProfile : 'DESSERT');
export const initialPresentation = (profile: ProductProfile): Presentation => ({ kind: PROFILE_KINDS[profile][0], unitsPerSale: 1, servings: profile === 'CAKE' ? 8 : null, netQuantity: profile === 'NOUGAT' ? 250 : null, netUnit: profile === 'NOUGAT' ? 'g' : null, flavor: '' });
/** Adapta una ficha existente sin inventar su peso ni el rendimiento de una torta. */
export const presentationForProfileChange = (profile: ProductProfile, variant: {
  presentationJson?: Presentation | null; servingSize?: number | null; servingUnit?: string | null;
}): Presentation => {
  const previous = variant.presentationJson;
  const legacyWeight = ['g', 'kg', 'ml', 'l'].includes(variant.servingUnit ?? '');
  const kind = previous && PROFILE_KINDS[profile].includes(previous.kind) ? previous.kind : PROFILE_KINDS[profile][0];
  const weightUnit = previous?.netUnit ?? (legacyWeight ? variant.servingUnit as Presentation['netUnit'] : null);
  const weight = previous?.netQuantity ?? (legacyWeight ? variant.servingSize : null);
  const validWeight = kind !== 'WEIGHT' || ['g', 'kg'].includes(weightUnit ?? '');
  return {
    kind,
    unitsPerSale: previous?.unitsPerSale ?? (variant.servingUnit === 'unidades' && Number.isInteger(Number(variant.servingSize)) && Number(variant.servingSize) > 0 ? Number(variant.servingSize) : 1),
    servings: profile === 'CAKE' && ['WHOLE', 'HALF', 'MINI'].includes(kind)
      ? previous?.servings ?? (variant.servingUnit === 'porciones' ? variant.servingSize : null)
      : profile === 'KEKE' && kind === 'WHOLE' ? previous?.servings ?? null : null,
    netQuantity: validWeight ? weight ?? null : null,
    netUnit: validWeight ? weightUnit : null,
    diameterCm: profile === 'CAKE' && kind !== 'SLICE' ? previous?.diameterCm ?? null : null,
    flavor: previous?.flavor ?? '',
  };
};
export const presentationError = (profile: ProductProfile, value?: Presentation | null, format?: string | null): string | undefined => {
  if (!value) return;
  if (!PROFILE_KINDS[profile].includes(value.kind)) return 'Elige una presentación compatible con el tipo de producto.';
  if (!Number.isInteger(value.unitsPerSale) || value.unitsPerSale < 1 || value.unitsPerSale > 10000) return 'La cantidad de piezas debe ser un entero entre 1 y 10000.';
  if (format === 'UNIT' && value.unitsPerSale !== 1) return 'Por unidad vende una pieza. Para varias, elige caja, pack, bandeja o bolsa.';
  if (profile === 'CAKE' && ['WHOLE', 'HALF', 'MINI'].includes(value.kind) && (!Number.isInteger(value.servings) || Number(value.servings) < 1 || Number(value.servings) > 1000)) return 'Indica entre 1 y 1000 porciones, sin decimales.';
  if (value.diameterCm != null && (!Number.isFinite(value.diameterCm) || value.diameterCm < 1 || value.diameterCm > 200)) return 'El diámetro debe ser un número entre 1 y 200 cm. Los rangos de porciones se configuran aparte.';
  if (Boolean(value.netQuantity) !== Boolean(value.netUnit) || value.netQuantity != null && (!Number.isFinite(value.netQuantity) || value.netQuantity <= 0 || value.netQuantity > 100000)) return 'Completa el peso o volumen neto y su unidad, con una cantidad positiva.';
  if (value.kind === 'WEIGHT' && (!value.netQuantity || !['g', 'kg'].includes(value.netUnit ?? ''))) return 'Indica el peso en gramos o kilogramos.';
  if (value.kind === 'CUP' && value.netUnit && !['ml', 'l'].includes(value.netUnit)) return 'El volumen del vaso se expresa en mililitros o litros.';
};
export const presentationContent = (profile: ProductProfile, value: Presentation, format?: string | null) => isGroupedSaleFormat(format) ? { quantity: value.unitsPerSale, unit: 'unidades' }
  : profile === 'CAKE' && ['WHOLE', 'HALF', 'MINI'].includes(value.kind)
  ? { quantity: value.servings ?? '', unit: 'porciones' }
  : value.kind === 'WEIGHT' ? { quantity: value.netQuantity ?? '', unit: value.netUnit ?? 'g' }
    : { quantity: value.unitsPerSale, unit: 'unidades' };
