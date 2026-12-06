import { useEffect, useId, useRef, useState, type Dispatch, type FormEvent, type ReactNode, type SetStateAction } from 'react';
import Box from '@mui/material/Box';
import { ChevronDown, ImagePlus, PackagePlus, Store } from 'lucide-react';
import { Button } from '@components/ui/Button';
import { Input } from '@components/ui/Input';
import { Modal } from '@components/ui/Modal';
import { Select, SelectOption } from '@components/ui/Select';
import type { Branch } from '@features/geo/types';
import { formatCurrency } from '@lib/format';
import { getApiErrorMessage } from '@services/api/client';
import { adminApi } from '../services/admin.service';
import { InventoryUnitField, isSuggestedInventoryUnit } from './InventoryUnitField';
import { MediaPicker } from './MediaPicker';
import { InventorySalePriceField, type SalePriceSaveState } from './InventorySalePriceField';
import type { SaleFormat } from '@features/catalog/salePresentation';

type ItemType = 'INGREDIENT' | 'FINISHED_PRODUCT';

export interface InventoryItemDraft {
  itemType: ItemType;
  name: string;
  unit: string;
  customUnit: boolean;
  imageUrl: string;
  unitCost: string;
  minLevel: string;
  initialStock: string;
}

export interface CreatedInventoryItem {
  id: number;
  code: string;
  branchId: number;
  itemType: ItemType;
  name: string;
  unit: string;
  imageUrl: string | null;
  unitCost: number;
  minLevel: number;
  initialStock: number;
}

export const createInventoryItemDraft = (preset: Partial<Pick<InventoryItemDraft, 'name' | 'unit' | 'itemType' | 'imageUrl'>> = {}): InventoryItemDraft => ({
  name: '', itemType: 'INGREDIENT', unit: '', imageUrl: '', unitCost: '', minLevel: '', initialStock: '',
  ...preset, customUnit: Boolean(preset.unit && !isSuggestedInventoryUnit(preset.unit)),
});

export interface InventorySaleReference {
  saleFormat?: SaleFormat | null;
  name: string;
  price: number;
  quantity: number;
  unit: string;
}

interface Props {
  inline?: boolean;
  contextLabel?: string;
  onBusyChange?: (busy: boolean) => void;
  isOpen: boolean;
  branchId: number | null;
  branches: Branch[];
  draft: InventoryItemDraft;
  onDraftChange: Dispatch<SetStateAction<InventoryItemDraft>>;
  onClose: () => void;
  onCreated: (item: CreatedInventoryItem) => void;
  selectOnCreate?: boolean;
  fixedItemType?: ItemType;
  saleReference?: InventorySaleReference;
  onSalePriceChange?: (totalPrice: number) => Promise<void>;
}

const validDecimal = (raw: string, places: number, max: number) => {
  const value = Number(raw.trim() || 0);
  const factor = 10 ** places;
  return Number.isFinite(value) && value >= 0 && value <= max && Math.abs(value * factor - Math.round(value * factor)) < 0.000001;
};
const quantity = (value: number) => String(Math.round(value * 100) / 100);

/** Alta única para Inventario y Recetas; el contexto solo cambia la acción de regreso. */
export const InventoryItemCreateModal = ({ isOpen, inline = false, contextLabel, onBusyChange, branchId, branches, draft, onDraftChange, onClose, onCreated, selectOnCreate = false, fixedItemType, saleReference, onSalePriceChange }: Props) => {
  const formId = useId();
  const identityId = useId();
  const stockId = useId();
  const inFlight = useRef(false);
  const [selectedBranch, setSelectedBranch] = useState<number | ''>('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [photoOpen, setPhotoOpen] = useState(Boolean(draft.imageUrl));
  const [costOpen, setCostOpen] = useState(Boolean(draft.unitCost));
  const [saleSave, setSaleSave] = useState<SalePriceSaveState>({ busy: false, blocked: false });
  useEffect(() => { onBusyChange?.(saving || saleSave.busy); }, [saving, saleSave.busy, onBusyChange]);
  useEffect(() => () => onBusyChange?.(false), [onBusyChange]);
  const targetBranch = branchId !== null ? branchId : branches.length === 1 ? branches[0].id : selectedBranch;
  const branch = branches.find(entry => entry.id === targetBranch);
  const itemType = fixedItemType ?? draft.itemType;
  const finished = itemType === 'FINISHED_PRODUCT';
  const recipeIngredient = fixedItemType === 'INGREDIENT';
  const unit = draft.unit || 'unidad';
  const validSale = saleReference && Number.isFinite(saleReference.price) && saleReference.price > 0
    && Number.isFinite(saleReference.quantity) && saleReference.quantity > 0;
  const previewValid = validDecimal(draft.initialStock, 2, 9_999_999_999.99) && validDecimal(draft.unitCost, 4, 99_999_999.9999);
  const patch = (next: Partial<InventoryItemDraft>) => onDraftChange(current => ({ ...current, ...next }));
  const close = () => { if (!inFlight.current && !saleSave.busy) onClose(); };
  const costField = <div className="grid min-w-0 items-center gap-3 rounded-card bg-surface-muted/45 p-4 sm:grid-cols-2">
    <Input label="Costo por unidad" shrinkLabel placeholder="0.00" type="number" min="0" max="99999999.9999" step="0.0001" startAdornment="S/" value={draft.unitCost} onChange={event => patch({ unitCost: event.target.value })} error={errors.unitCost} disabled={saving} />
    <p className="text-sm leading-6 text-ink-muted">{finished ? `Lo que te cuesta comprar o elaborar 1 ${unit}.` : `Costo de referencia por 1 ${unit}. El precio de venta se fija en Catálogo.`}</p>
  </div>;

  const create = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (inFlight.current || saleSave.blocked || saleSave.busy) return;
    const problems: Record<string, string> = {};
    if (!branch) problems.branch = 'Selecciona una sucursal disponible.';
    if (draft.name.trim().length < 2 || draft.name.trim().length > 80) problems.name = 'Escribe un nombre de 2 a 80 caracteres.';
    if (!draft.unit.trim() || draft.unit.trim().length > 10) problems.unit = 'Indica una unidad de hasta 10 caracteres.';
    if (!validDecimal(draft.unitCost, 4, 99_999_999.9999)) problems.unitCost = 'Usa un costo desde 0, con hasta 4 decimales.';
    if (!validDecimal(draft.initialStock, 2, 9_999_999_999.99)) problems.initialStock = 'Usa una cantidad desde 0, con hasta 2 decimales.';
    if (!validDecimal(draft.minLevel, 2, 9_999_999_999.99)) problems.minLevel = 'Usa un mínimo desde 0, con hasta 2 decimales.';
    setErrors(problems); setError('');
    if (Object.keys(problems).length || !branch) return;
    const input = {
      branchId: branch.id, name: draft.name.trim(), unit: draft.unit.trim().toLowerCase(), itemType,
      imageUrl: draft.imageUrl || null, unitCost: Number(draft.unitCost || 0),
      minLevel: Number(draft.minLevel || 0), initialStock: Number(draft.initialStock || 0),
    };
    inFlight.current = true; setSaving(true);
    try {
      const created = await adminApi.createInventoryItem(input);
      setErrors({});
      onCreated({ ...input, ...created });
    } catch (cause) {
      setError(getApiErrorMessage(cause));
    } finally {
      inFlight.current = false; setSaving(false);
    }
  };

  return <InventoryCreateShell inline={inline} contextLabel={contextLabel} isOpen={isOpen} onClose={close} title={finished ? 'Nuevo producto terminado' : 'Nuevo insumo'}
    description={finished ? 'Registra el artículo ya preparado y la cantidad disponible en esta sucursal.' : 'Añade un ingrediente o material para controlar stock, costos y compras.'}
    icon={PackagePlus} eyebrow="Maestro de inventario" maxWidth="lg" fullScreenAt="md" disableBackdropClose
    actions={<>
      <Button variant="outline" disabled={saving || saleSave.busy} onClick={close}>Cancelar</Button>
      <Button type="submit" form={formId} isLoading={saving} disabled={!branches.length || saleSave.blocked || saleSave.busy}>{selectOnCreate ? 'Crear y seleccionar' : finished ? 'Crear producto terminado' : 'Crear insumo'}</Button>
    </>}
  >
    <Box component="form" id={formId} onSubmit={event => { if (event.target === event.currentTarget) void create(event); }} noValidate className="grid min-w-0 gap-6 sm:gap-8" sx={{
      '&& .MuiOutlinedInput-root': { minHeight: 52 },
      '&& .MuiInputBase-input': { py: '14px', fontSize: 16 },
      '&& .MuiSelect-select': { minHeight: 52, padding: '14px 40px 14px 12px !important' },
      '& .MuiInputLabel-root:not(.MuiInputLabel-shrink)': { transform: 'translate(12px, 14px) scale(1)' },
      '& .MuiFormHelperText-root': { fontSize: 14, lineHeight: 1.6, mt: 1 },
    }}>
      {error && <p role="alert" className="rounded-card bg-red-50 p-3 text-sm text-red-800">{error}</p>}
      <div className="flex min-w-0 items-start gap-3 rounded-card bg-surface-muted/60 p-4 sm:p-5">
        <Store className="mt-1 size-5 shrink-0 text-brand-700" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <p className="break-words text-body font-bold text-ink">{branch ? `Existencias en ${branch.name}` : 'Elige dónde registrar las existencias'}</p>
          <p className="mt-1 text-sm leading-6 text-ink-muted">La ficha se comparte entre sucursales; cada una controla sus propias cantidades.</p>
          {branchId === null && branches.length !== 1 && <div className="mt-4">
            <Select label="Sucursal para las existencias" value={selectedBranch} error={errors.branch} disabled={saving} onChange={event => setSelectedBranch(Number(event.target.value))} required>
              <SelectOption value="" disabled>Selecciona una sucursal</SelectOption>
              {branches.map(entry => <SelectOption key={entry.id} value={entry.id}>{entry.name}</SelectOption>)}
            </Select>
          </div>}
          {errors.branch && (branchId !== null || branches.length === 1) && <p role="alert" className="mt-2 text-sm text-red-800">{errors.branch}</p>}
        </div>
      </div>
      <div className="grid min-w-0 items-start gap-6 xl:grid-cols-2">
        <section aria-labelledby={identityId} className="min-w-0 sm:rounded-card sm:border sm:border-line sm:p-6">
          <div className="mb-6 flex items-start gap-3">
            <span className="grid size-9 shrink-0 place-items-center rounded-full bg-brand-50 text-sm font-bold text-brand-700">1</span>
            <div><h3 id={identityId} className="text-heading-xs font-extrabold text-ink">{recipeIngredient ? 'Identifica el insumo' : 'Identifica el artículo'}</h3><p className="mt-1 text-sm leading-6 text-ink-muted">{recipeIngredient ? 'Indica el nombre y la unidad del insumo que usarás en la receta.' : 'Elige qué vas a contar y en qué unidad.'} El código se asignará al crear la ficha.</p></div>
          </div>
          <div className="grid min-w-0 gap-6 sm:grid-cols-2">
            <Input className="sm:col-span-2" label={finished ? 'Nombre del producto terminado' : 'Nombre del insumo'} shrinkLabel
              placeholder={finished ? 'Ej. Bocadito de queso preparado' : 'Ej. Harina de trigo'} maxLength={80} value={draft.name}
              onChange={event => patch({ name: event.target.value })} hint="Usa el nombre que reconoce tu equipo." error={errors.name} required disabled={saving} autoFocus />
            {fixedItemType ? <div role="group" aria-label="Tipo de artículo" className="min-w-0">
              <p className="text-xs font-semibold text-ink-muted">Tipo de artículo</p>
              <p className="mt-1 text-body font-semibold text-ink">{finished ? 'Producto terminado' : 'Insumo de elaboración'}</p>
              <p className="mt-1 text-sm leading-6 text-ink-muted">{finished ? 'Esta presentación controla las existencias del producto ya preparado.' : 'Se usa como ingrediente o material en esta receta.'}</p>
            </div> : <Select label="Tipo de artículo" value={itemType} onChange={event => patch({ itemType: event.target.value as ItemType })} disabled={saving}
              hint={finished ? 'Producto ya preparado para vender.' : 'Ingrediente o material de elaboración.'}>
              <SelectOption value="INGREDIENT">Insumo de elaboración</SelectOption>
              <SelectOption value="FINISHED_PRODUCT">Producto terminado</SelectOption>
            </Select>}
            <InventoryUnitField value={draft.unit} custom={draft.customUnit} saleFormat={saleReference?.saleFormat} disabled={saving} error={draft.customUnit ? undefined : errors.unit}
              onSelect={value => patch({ customUnit: value === 'other', unit: value === 'other' ? '' : value })} />
            {draft.customUnit && <Input className="sm:col-span-2" label="Especifica la unidad" shrinkLabel placeholder="Ej. caja o paquete" maxLength={10}
              value={draft.unit} onChange={event => patch({ unit: event.target.value })} hint="Máximo 10 caracteres." error={errors.unit} required disabled={saving} />}
          </div>
          <details aria-label={recipeIngredient ? 'Foto del insumo' : 'Foto del artículo'} className="group mt-5 min-w-0 border-t border-line pt-3" open={photoOpen} onToggle={event => setPhotoOpen(event.currentTarget.open)}>
            <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2.5 rounded-field py-2 text-sm font-semibold text-ink focus-visible:outline-2 focus-visible:outline-brand-600 [&::-webkit-details-marker]:hidden">
              <ImagePlus className="size-5 shrink-0 text-brand-700" aria-hidden="true" />
              <span className="min-w-0 flex-1">{recipeIngredient ? 'Foto del insumo' : 'Foto del artículo'}</span>
              <span className="text-sm font-normal text-ink-muted">{draft.imageUrl ? 'Seleccionada' : 'Opcional'}</span>
              <ChevronDown className="size-4 shrink-0 text-ink-muted transition-transform group-open:rotate-180" aria-hidden="true" />
            </summary>
            <div className="pt-2">
              <MediaPicker value={draft.imageUrl} altText={draft.name} category={finished ? 'products' : 'ingredients'} imagePurpose={finished ? 'product' : 'ingredient'} subjectName={draft.name}
                label="" variant="embedded" hint={recipeIngredient ? 'Identifica este insumo en Inventario y al elegirlo para una receta.' : saleReference ? 'Puedes usar la foto de Catálogo o elegir otra para identificar este artículo en Inventario.' : 'Identifica el artículo en Inventario. La foto del catálogo se configura en el producto.'} disabled={saving} onChange={image => patch({ imageUrl: image.url })} />
            </div>
          </details>
        </section>
        <section aria-labelledby={stockId} className="min-w-0 sm:rounded-card sm:border sm:border-line sm:p-6">
          <div className="mb-6 flex items-start gap-3">
            <span className="grid size-9 shrink-0 place-items-center rounded-full bg-brand-50 text-sm font-bold text-brand-700">2</span>
            <div><h3 id={stockId} className="text-heading-xs font-extrabold text-ink">{finished && validSale ? 'Existencias y precio de venta' : 'Existencias y costo inicial'}</h3><p className="mt-1 text-sm leading-6 text-ink-muted">{finished && validSale ? 'Registra lo que tienes disponible. El precio de venta se sincroniza con Catálogo; el costo de compra o elaboración es opcional.' : 'Anota lo que realmente tienes. Los campos numéricos vacíos se guardan como 0.'}</p></div>
          </div>
          <div className="grid min-w-0 gap-5">
            <div className="grid min-w-0 items-center gap-3 rounded-card bg-surface-muted/45 p-4 sm:grid-cols-2">
              <Input label="Cantidad inicial" shrinkLabel placeholder="0" type="number" min="0" max="9999999999.99" step="0.01" endAdornment={unit} value={draft.initialStock} onChange={event => patch({ initialStock: event.target.value })} error={errors.initialStock} disabled={saving} />
              <p className="text-sm leading-6 text-ink-muted">Lo que ya contaste y tienes disponible en esta sucursal.</p>
            </div>
            <div className="grid min-w-0 items-center gap-3 rounded-card bg-surface-muted/45 p-4 sm:grid-cols-2">
              <Input label="Alerta desde" shrinkLabel placeholder="0" type="number" min="0" max="9999999999.99" step="0.01" endAdornment={unit} value={draft.minLevel} onChange={event => patch({ minLevel: event.target.value })} error={errors.minLevel} disabled={saving} />
              <p className="text-sm leading-6 text-ink-muted">Recibirás una alerta cuando el disponible llegue a este nivel o baje.</p>
            </div>
            {finished && validSale ? <>
              <InventorySalePriceField reference={saleReference} inventoryUnit={unit} disabled={saving} onSave={onSalePriceChange} onSaveStateChange={setSaleSave} />
              <details className="min-w-0 rounded-card border border-line p-3" open={costOpen || Boolean(errors.unitCost)} onToggle={event => setCostOpen(event.currentTarget.open)}>
                <summary className="cursor-pointer text-sm font-semibold text-ink-muted">Costo de compra o elaboración (opcional)</summary>
                <div className="mt-3">{costField}</div>
              </details>
            </> : costField}
          </div>
        </section>
      </div>
      <div role="status" aria-live="polite" className="min-w-0 rounded-card border border-brand-100 bg-brand-50/65 p-4 sm:p-5">
        <p className="text-sm font-bold text-brand-800">Vista previa del registro</p>
        {previewValid && branch ? <div className="mt-2 flex min-w-0 flex-col gap-2 text-body leading-7 text-ink sm:flex-row sm:flex-wrap sm:items-baseline sm:justify-between sm:gap-x-6">
          <p className="min-w-0 break-words">Se registrarán <strong>{quantity(Number(draft.initialStock || 0))} {unit}</strong> en {branch.name}.</p>
          <p className="min-w-0 break-words text-sm text-ink-muted">Valor inicial estimado: <strong className="text-body font-bold text-ink">{formatCurrency(Number(draft.initialStock || 0) * Number(draft.unitCost || 0))}</strong></p>
        </div> : <p className="mt-1 text-sm text-ink-muted">Revisa la sucursal, la cantidad inicial y el costo para ver el resultado.</p>}
      </div>
      <p className="-mt-3 text-sm leading-6 text-ink-muted">{selectOnCreate
        ? <>Al crear, el artículo quedará seleccionado aquí. Conservaremos las cantidades de tu receta. Después pulsa <strong>{fixedItemType === 'FINISHED_PRODUCT' ? 'Guardar conexión' : 'Guardar receta'}</strong> para guardar su uso en esta presentación.</>
        : finished ? 'Después de crear el artículo, conecta sus existencias con la presentación desde Producción → Recetas y tiempos.' : 'Las compras nuevas se registran en Compras y proveedores para conservar el proveedor, el lote y el costo real.'}</p>
    </Box>
  </InventoryCreateShell>;
};

function InventoryCreateShell({ inline, contextLabel, children, actions, ...props }: {
  inline: boolean; contextLabel?: string; children: ReactNode; actions: ReactNode;
  isOpen: boolean; onClose: () => void; title: string; description: string;
  icon: typeof PackagePlus; eyebrow: string; maxWidth: 'lg'; fullScreenAt: 'md'; disableBackdropClose: boolean;
}) {
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => { if (inline) { panel.current?.scrollIntoView({ block: 'start', behavior: 'smooth' }); panel.current?.focus({ preventScroll: true }); } }, [inline]);
  if (!inline) return <Modal {...props} actions={actions}>{children}</Modal>;
  return <div ref={panel} tabIndex={-1} role="region" aria-label={props.title} className="scroll-mt-4 space-y-5 rounded-card border-2 border-brand-200 bg-white p-4 outline-none sm:p-5">
    <div><h3 className="text-lg font-bold">{props.title}</h3>{contextLabel && <p className="mt-1 text-sm font-semibold text-brand-800">{contextLabel}</p>}<p className="mt-2 text-sm leading-6 text-ink-muted">{props.description}</p></div>
    {children}
    <div className="flex flex-wrap justify-end gap-2 border-t border-line pt-4">{actions}</div>
  </div>;
}
