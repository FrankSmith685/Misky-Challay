import { Select, SelectOption } from '@components/ui/Select';
import { SALE_PACKAGES, isGroupedSaleFormat, type SaleFormat } from '@features/catalog/salePresentation';

/** La unidad es la misma en Inventario, Compras y Recetas; no hay conversión automática. */
const INVENTORY_UNITS = [
  { value: 'g', label: 'g · gramos' },
  { value: 'kg', label: 'kg · kilogramos' },
  { value: 'ml', label: 'ml · mililitros' },
  { value: 'l', label: 'l · litros' },
  { value: 'und', label: 'und · unidades' },
] as const;

export const isSuggestedInventoryUnit = (value: string) => INVENTORY_UNITS.some(unit => unit.value === value);

export const InventoryUnitField = ({ value, custom, onSelect, disabled, error, saleFormat }: {
  value: string;
  custom: boolean;
  onSelect: (value: string) => void;
  disabled?: boolean;
  error?: string;
  saleFormat?: SaleFormat | null;
}) => <Select label="Unidad de control" value={custom ? 'other' : value} onChange={event => onSelect(event.target.value)}
  disabled={disabled} error={error} hint="Usa esta unidad para las cantidades y los costos." required>
  <SelectOption value="" disabled>Selecciona una unidad</SelectOption>
  {INVENTORY_UNITS.map(unit => <SelectOption key={unit.value} value={unit.value}>{unit.label}</SelectOption>)}
  {isGroupedSaleFormat(saleFormat) && <SelectOption value={SALE_PACKAGES[saleFormat].controlUnit}>{SALE_PACKAGES[saleFormat].controlUnit} · {saleFormat === 'PACK' ? 'packs completos' : `${SALE_PACKAGES[saleFormat].inventoryUnit} completas`}</SelectOption>}
  <SelectOption value="other">Otra unidad…</SelectOption>
</Select>;
