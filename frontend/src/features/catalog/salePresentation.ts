import type { ProductProfile, Presentation } from './productProfiles';

export const SALE_FORMATS = { UNIT: 'Por unidad', BOX: 'Caja', PACK: 'Pack', TRAY: 'Bandeja', BAG: 'Bolsa' } as const;
export type SaleFormat = keyof typeof SALE_FORMATS;
export const SALE_PACKAGES = {
  BOX: { name: 'caja', article: 'la', inventoryUnit: 'cajas', controlUnit: 'caja' },
  PACK: { name: 'pack', article: 'el', inventoryUnit: 'paquetes', controlUnit: 'pack' },
  TRAY: { name: 'bandeja', article: 'la', inventoryUnit: 'bandejas', controlUnit: 'bandeja' },
  BAG: { name: 'bolsa', article: 'la', inventoryUnit: 'bolsas', controlUnit: 'bolsa' },
} as const;
export const isGroupedSaleFormat = (format: string | null | undefined): format is keyof typeof SALE_PACKAGES =>
  Boolean(format && Object.prototype.hasOwnProperty.call(SALE_PACKAGES, format));

/** Las sugerencias ordenan el formulario; cualquier producto puede usar otro formato. */
export const suggestedSaleFormats = (profile: ProductProfile, kind?: Presentation['kind']): SaleFormat[] => {
  if (kind === 'TRAY') return ['UNIT'];
  if (profile === 'CAKE') return kind === 'MINI' ? ['UNIT', 'BOX', 'PACK', 'TRAY'] : kind === 'SLICE' ? ['UNIT', 'BOX', 'PACK'] : ['UNIT'];
  if (profile === 'DESSERT') return kind === 'WHOLE' ? ['UNIT'] : ['UNIT', 'PACK', 'BOX', 'TRAY'];
  if (profile === 'NOUGAT') return ['UNIT', 'BOX', 'BAG'];
  if (profile === 'KEKE') return kind === 'MINI' ? ['UNIT', 'BOX', 'PACK', 'TRAY', 'BAG'] : ['UNIT', 'BAG', 'BOX', 'PACK'];
  if (profile === 'BITES') return ['BOX', 'TRAY', 'PACK', 'UNIT'];
  return ['UNIT', 'BOX', 'PACK'];
};

interface SaleContent {
  presentationJson?: import('./productProfiles').Presentation | null;
  saleFormat?: SaleFormat | null;
  servingSize: number | null;
  servingUnit: string | null;
}

const count = (value: number) => value.toLocaleString('es-PE', { maximumFractionDigits: 2 });

export const contentUnitLabel = (unit: string | null, quantity: number) => {
  if (unit === 'unidades') return quantity === 1 ? 'unidad' : 'unidades';
  if (unit === 'porciones') return quantity === 1 ? 'porción' : 'porciones';
  if (unit === 'cajas') return quantity === 1 ? 'caja' : 'cajas';
  return unit || 'unidades';
};

export const saleContentLabel = (variant: SaleContent) => {
  const presentation = variant.presentationJson;
  if (presentation) {
    const kind = { WHOLE: 'Entero', HALF: 'Medio', SLICE: 'Porción individual', INDIVIDUAL: 'Individual', MINI: 'Mini', CUP: 'Vaso', TRAY: 'Bandeja', WEIGHT: 'Presentación' }[presentation.kind];
    const packageName = isGroupedSaleFormat(variant.saleFormat) ? SALE_FORMATS[variant.saleFormat] : null;
    const singular = presentation.unitsPerSale === 1;
    const pieces = presentation.kind === 'CUP' ? singular ? 'vaso' : 'vasos'
      : presentation.kind === 'SLICE' ? singular ? 'porción individual' : 'porciones individuales'
      : presentation.kind === 'MINI' ? singular ? 'mini' : 'minis' : singular ? 'unidad' : 'unidades';
    const main = packageName ? `${packageName} de ${count(presentation.unitsPerSale)} ${pieces}` : kind;
    return [main, presentation.servings ? `${packageName ? 'cada pieza ' : ''}rinde ${presentation.servings} porciones` : '', presentation.netQuantity && presentation.netUnit ? `${count(presentation.netQuantity)} ${presentation.netUnit}${packageName ? ' por pieza' : ''}` : '', presentation.diameterCm ? `Ø ${count(presentation.diameterCm)} cm` : '', presentation.flavor].filter(Boolean).join(' · ');
  }
  const quantity = Number(variant.servingSize);
  if (!(quantity > 0)) return '';
  const content = `${count(quantity)} ${contentUnitLabel(variant.servingUnit, quantity)}`;
  return isGroupedSaleFormat(variant.saleFormat) ? `${SALE_FORMATS[variant.saleFormat]} de ${content}` : content;
};

/** El envase completo es distinto de la cantidad de piezas que contiene. */
export const salePackageUnit = (format: SaleFormat | null | undefined) => isGroupedSaleFormat(format) ? SALE_PACKAGES[format].inventoryUnit : null;
