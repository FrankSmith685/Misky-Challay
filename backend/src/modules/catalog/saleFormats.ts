export const SALE_FORMATS = ['UNIT', 'BOX', 'PACK', 'TRAY', 'BAG'] as const;
export type SaleFormat = typeof SALE_FORMATS[number];
export const GROUPED_SALE_FORMATS = ['BOX', 'PACK', 'TRAY', 'BAG'] as const;
export const isGroupedSaleFormat = (format: string | null | undefined): format is Exclude<SaleFormat, 'UNIT'> =>
  GROUPED_SALE_FORMATS.some(value => value === format);
export const salePackageUnit = (format: string | null | undefined): string | null => {
  const units: Record<string, string> = { BOX: 'cajas', PACK: 'paquetes', TRAY: 'bandejas', BAG: 'bolsas' };
  return format ? units[format] ?? null : null;
};
