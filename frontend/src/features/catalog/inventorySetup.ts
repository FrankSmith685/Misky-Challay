import { ROUTES } from '@constants/routes';
import { salePackageUnit, type SaleFormat } from './salePresentation';

interface PresentationContent {
  name: string;
  servingSize: number | null;
  servingUnit: string | null;
  saleFormat?: SaleFormat | null;
}

const UNIT_ALIASES: Record<string, string> = {
  und: 'unidades', unidad: 'unidades', unidades: 'unidades', pza: 'unidades', pzas: 'unidades',
  caja: 'cajas', cajas: 'cajas', paquete: 'paquetes', paquetes: 'paquetes', pack: 'paquetes', packs: 'paquetes',
  bandeja: 'bandejas', bandejas: 'bandejas', bolsa: 'bolsas', bolsas: 'bolsas',
};

export const inventoryUnitKey = (unit: string | null | undefined) => {
  const value = unit?.trim().toLowerCase() ?? '';
  return UNIT_ALIASES[value] ?? value;
};

export const isPackagedInventoryUnit = (unit: string | null | undefined) => ['cajas', 'paquetes', 'bandejas', 'bolsas'].includes(inventoryUnitKey(unit));

export const matchesSalePackage = (format: SaleFormat | null | undefined, unit: string | null | undefined) =>
  format ? inventoryUnitKey(unit) === salePackageUnit(format) : isPackagedInventoryUnit(unit);

/** Sugerencia de control; el usuario confirma la unidad y las cantidades reales. */
export const finishedInventorySetup = (productId: number, productName: string, variant?: PresentationContent) => {
  const byPortions = variant?.servingUnit === 'porciones';
  const unit = byPortions ? 'und' : variant?.servingUnit === 'cajas' ? 'caja'
    : !variant?.servingUnit || variant.servingUnit === 'unidades' ? 'und' : variant.servingUnit;
  const name = (byPortions ? `${productName} · ${variant.name}` : productName).slice(0, 80);
  const quantity = byPortions ? 1 : Number(variant?.servingSize) > 0 ? Number(variant?.servingSize) : 1;
  const params = new URLSearchParams({ desde: 'catalogo', producto: String(productId), nombre: name, unidad: unit });

  return { name, unit, quantity, byPortions, href: `${ROUTES.adminInventory}?${params}` };
};
