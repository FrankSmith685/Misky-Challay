import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { PackageCheck, Plus, RefreshCw, Save, Trash2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { ROUTES } from '@constants/routes';
import { Button } from '@components/ui/Button';
import { LoadError } from '@components/common/LoadError';
import { useConfirm } from '@components/ui/ConfirmDialog';
import { usePermissions } from '@hooks/usePermissions';
import { PERM } from '@constants/permissions';
import { formatCurrency } from '@lib/format';
import { getApiErrorMessage } from '@services/api/client';
import toast from '@components/mui/MuiToast';
import { finishedInventorySetup, inventoryUnitKey, matchesSalePackage } from '@features/catalog/inventorySetup';
import { saleContentLabel, type SaleFormat } from '@features/catalog/salePresentation';
import { RecipeInventoryPicker } from '@features/cakes/components/RecipeInventoryPicker';
import { RecipeInventoryItemModal } from '@features/cakes/components/RecipeInventoryItemModal';
import { RecipeInventoryImage } from '@features/cakes/components/RecipeInventoryImage';
import { BranchSelector } from './BranchSelector';
import { useActiveBranch } from '../hooks/useActiveBranch';
import { catalogAdminApi, type AdminProduct, type AdminVariant } from '../services/catalogAdmin.service';
import { readyStockInventoryApi, stockConnectionPreview, type ReadyStockInventory, type StockConnectionDraft, type StockConnectionMode } from '../services/readyStockInventory.service';

const field = 'mt-1 block min-h-11 w-full min-w-0 rounded-field border border-line bg-white px-3 py-2 text-sm text-ink';
const number = (value: number) => value.toLocaleString('es-PE', { maximumFractionDigits: 2 });
const connectionMode = (draft: StockConnectionDraft, items: Array<{ id: number; unit: string }>, unit: string, quantity: number, format?: SaleFormat | null): StockConnectionMode | '' => {
  if (!draft.items.length) return '';
  const line = draft.items[0];
  const item = items.find(row => row.id === line.inventoryItemId);
  if (draft.items.length === 1 && draft.yieldQuantity === 1 && line.wastePercent === 0 && item) {
    if (inventoryUnitKey(item.unit) === inventoryUnitKey(unit) && Math.abs(line.quantity - quantity) < 1e-6) return 'CONTENT';
    if (matchesSalePackage(format, item.unit) && inventoryUnitKey(item.unit) !== inventoryUnitKey(unit) && line.quantity === 1) return 'PACKAGE';
  }
  return 'MANUAL';
};

function useInventoryController(product: AdminProduct, onSaved: () => void | Promise<void>) {
  const branch = useActiveBranch();
  const [snapshot, setSnapshot] = useState<{ productId: number; data: ReadyStockInventory } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  const [dirtyVariants, setDirtyVariants] = useState<Record<number, boolean>>({});
  const saves = useRef(new Map<number, () => Promise<boolean>>());
  const versions = product.variants.map(variant => `${variant.id}:${variant.version}`).join(',');
  useEffect(() => {
    if (branch.isLoadingBranches || branch.branchesError || !branch.branchId) return;
    const controller = new AbortController();
    setLoading(true); setError('');
    readyStockInventoryApi.read(product.id, branch.branchId, controller.signal).then(data => {
      if (!controller.signal.aborted) setSnapshot({ productId: product.id, data });
    }).catch(cause => { if (!controller.signal.aborted) setError(getApiErrorMessage(cause)); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [product.id, product.version, versions, branch.branchId, branch.isLoadingBranches, branch.branchesError, revision]);
  const markDirty = useCallback((id: number, dirty: boolean) => setDirtyVariants(current => current[id] === dirty ? current : { ...current, [id]: dirty }), []);
  const data = snapshot?.productId === product.id && snapshot.data.branchId === branch.branchId ? snapshot.data : null;
  const missing = !data || product.variants.some(variant => {
    const connection = data.connections.find(row => row.variantId === variant.id);
    if (connection?.assortment) return variant.isActive && !connection.assortment.ready;
    const recipe = connection?.recipe;
    return variant.isActive && (connection?.version !== variant.version || !recipe?.isActive || !stockConnectionPreview(recipe, data.inventoryItems, 0, data.commissionRate).valid);
  });
  return { ...branch, data, loading, error, busy, setBusy, markDirty, dirty: Object.values(dirtyVariants).some(Boolean), missing,
    saves,
    saveChanges: async () => {
      if (loading || error || !data || busy) return false;
      for (const variant of product.variants.filter(row => row.isActive)) {
        const connection = data.connections.find(row => row.variantId === variant.id);
        if (connection?.assortment) { if (!connection.assortment.ready) return false; continue; }
        const save = saves.current.get(variant.id);
        if (!save || !await save()) return false;
      }
      return true;
    },
    refresh: () => setRevision(value => value + 1), onSaved };
}
const InventoryContext = createContext<ReturnType<typeof useInventoryController> | null>(null);
export const useReadyStockInventory = () => useContext(InventoryContext);

function InventoryState({ product, onSaved, children }: { product: AdminProduct; onSaved: () => void | Promise<void>; children: ReactNode }) {
  const controller = useInventoryController(product, onSaved);
  return <InventoryContext.Provider value={controller}>{children}</InventoryContext.Provider>;
}
export function ReadyStockInventoryProvider({ product, onSaved, children }: { product: AdminProduct; onSaved: () => void | Promise<void>; children: ReactNode }) {
  const { can } = usePermissions();
  return product.preparationMode === 'READY_STOCK' && can(PERM.INVENTORY_READ, PERM.CATALOG_PRODUCT_READ)
    ? <InventoryState key={product.id} product={product} onSaved={onSaved}>{children}</InventoryState> : <>{children}</>;
}

export function ReadyStockInventoryScope() {
  const scope = useReadyStockInventory();
  if (!scope) return null;
  return <div className="rounded-card border border-brand-100 bg-brand-50/60 p-4">
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div><p className="font-bold text-ink">Inventario de estas presentaciones</p><p className="mt-1 text-xs leading-5 text-ink-muted">La conexión se comparte entre sucursales. Las existencias y el costo de abajo corresponden a la sede elegida.</p></div>
      <BranchSelector value={scope.branchId} branches={scope.branches} onChange={scope.setBranchId} isLoading={scope.isLoadingBranches} hasError={Boolean(scope.branchesError)} disabled={scope.busy} />
    </div>
    {scope.branchesError ? <LoadError className="mt-3" message={scope.branchesError} onRetry={scope.reloadBranches} />
      : scope.error ? <LoadError className="mt-3" message={scope.error} onRetry={() => { scope.refresh(); void scope.onSaved(); }} />
        : <Button className="mt-2" size="sm" variant="ghost" disabled={scope.loading || scope.busy} leftIcon={<RefreshCw className="size-4" />} onClick={() => { scope.refresh(); void scope.onSaved(); }}>Actualizar existencias y costos</Button>}
  </div>;
}

export function ReadyStockVariantConnection({ product, variant, savedVariant, presentationDirty }: {
  product: AdminProduct; variant: AdminVariant; savedVariant: AdminVariant; presentationDirty: boolean;
}) {
  const scope = useReadyStockInventory();
  const { can } = usePermissions();
  const confirm = useConfirm();
  const [draft, setDraft] = useState<StockConnectionDraft>({ yieldQuantity: 1, items: [] });
  const [mode, setMode] = useState<StockConnectionMode | ''>('');
  const [picking, setPicking] = useState<number | 'add' | null>(null);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState('');
  const priceVersion = useRef(savedVariant.version);
  const setup = finishedInventorySetup(product.id, product.name, variant);
  useEffect(() => { priceVersion.current = Math.max(priceVersion.current, savedVariant.version); }, [savedVariant.version]);
  const saved = scope?.data?.connections.find(row => row.variantId === variant.id);
  const savedText = JSON.stringify(saved?.recipe ? { yieldQuantity: saved.recipe.yieldQuantity, items: saved.recipe.items } : { yieldQuantity: 1, items: [] });
  const applied = useRef('');
  useEffect(() => {
    if (!scope?.data || applied.current === savedText) return;
    applied.current = savedText;
    const incoming = JSON.parse(savedText) as StockConnectionDraft;
    setDraft(incoming); setMode(connectionMode(incoming, scope.data.inventoryItems, setup.unit, setup.quantity, variant.saleFormat)); setError('');
  }, [savedText, scope?.data, setup.unit, setup.quantity, variant.saleFormat]);
  const dirty = JSON.stringify(draft) !== savedText;
  const markDirty = scope?.markDirty;
  useEffect(() => { markDirty?.(variant.id, dirty || creating); return () => markDirty?.(variant.id, false); }, [markDirty, variant.id, dirty, creating]);
  const items = scope?.data?.inventoryItems ?? [];
  const preview = useMemo(() => stockConnectionPreview(draft, items, Number(variant.basePrice), scope?.data?.commissionRate ?? 0), [draft, items, variant.basePrice, scope?.data?.commissionRate]);
  if (!scope) return <p className="mt-3 rounded-field bg-brand-50 p-3 text-xs text-ink-muted">La conexión con Inventario requiere acceso a sus artículos. El responsable debe vincular esta presentación antes de publicarla.</p>;
  if (!scope.data) return <p role="status" className="mt-4 text-sm text-ink-muted">{scope.error || scope.branchesError ? 'No se pudo consultar la conexión. Reintenta desde el selector de sucursal.' : 'Cargando conexión y existencias…'}</p>;
  const assortment = scope.data.connections.find(row => row.variantId === variant.id)?.assortment;
  if (assortment) return <div className="mt-4 rounded-card border border-brand-200 bg-brand-50 p-4 text-sm leading-6 text-ink"><strong>Surtido de {assortment.totalUnits} piezas a elección del cliente.</strong><p>El pedido descuenta las variedades elegidas. Su composición se configura en «Opciones del cliente»; esta presentación no descuenta otra composición fija adicional.</p><p className="mt-2 font-semibold">{assortment.ready ? assortment.available ? 'Hay piezas disponibles en esta sucursal.' : 'Surtido configurado. Revisa las existencias de sus variedades.' : 'Completa las variedades antes de publicar.'}</p></div>;
  const canEdit = can(PERM.CATALOG_CUSTOMIZATION_WRITE);
  const blocked = !canEdit || scope.busy || scope.loading || presentationDirty || Boolean(scope.error);
  const firstItem = items.find(item => item.id === draft.items[0]?.inventoryItemId);
  const canContent = draft.items.length === 1 && firstItem && inventoryUnitKey(firstItem.unit) === inventoryUnitKey(setup.unit);
  const canPackage = draft.items.length === 1 && firstItem && matchesSalePackage(variant.saleFormat, firstItem.unit) && !canContent;
  const simpleConnection = draft.items.length === 1 && draft.yieldQuantity === 1 && draft.items[0].wastePercent === 0;
  const modeValid = mode === 'MANUAL' || simpleConnection && (
    mode === 'CONTENT' && canContent && Math.abs(draft.items[0].quantity - setup.quantity) < 1e-6
    || mode === 'PACKAGE' && canPackage && draft.items[0].quantity === 1
  );
  const saveSalePrice = async (totalPrice: number) => {
    scope.setBusy(true);
    try {
      await catalogAdminApi.updateVariant(variant.id, { basePrice: totalPrice, expectedVersion: priceVersion.current });
      priceVersion.current += 1;
      await scope.onSaved();
      scope.refresh();
    } catch (cause) {
      await scope.onSaved();
      throw cause;
    } finally { scope.setBusy(false); }
  };
  const chooseMode = (next: StockConnectionMode) => {
    if (next === 'CONTENT' && !canContent || next === 'PACKAGE' && !canPackage) return;
    setMode(next);
    if (next !== 'MANUAL') setDraft(current => ({ yieldQuantity: 1, items: [{ ...current.items[0], quantity: next === 'CONTENT' ? setup.quantity : 1, wastePercent: 0 }] }));
  };
  const applySelection = (lines: StockConnectionDraft['items'], createdUnit?: string) => {
    const itemUnit = createdUnit ?? items.find(item => item.id === lines[0]?.inventoryItemId)?.unit;
    const automatic = lines.length === 1 && inventoryUnitKey(itemUnit) === inventoryUnitKey(setup.unit);
    const packageMatch = lines.length === 1 && Boolean(variant.saleFormat) && matchesSalePackage(variant.saleFormat, itemUnit) && !automatic;
    setDraft(automatic || packageMatch ? { yieldQuantity: 1, items: [{ ...lines[0], quantity: automatic ? setup.quantity : 1, wastePercent: 0 }] } : { ...draft, items: lines });
    setMode(automatic ? 'CONTENT' : packageMatch ? 'PACKAGE' : lines.length > 1 ? 'MANUAL' : '');
    setError('');
  };
  const selectItems = (ids: number[]) => {
    applySelection(picking !== null && picking !== 'add'
      ? draft.items.map((line, index) => index === picking ? { inventoryItemId: ids[0], quantity: 0, wastePercent: 0 } : line)
      : [...draft.items, ...ids.filter(id => !draft.items.some(line => line.inventoryItemId === id)).map(id => ({ inventoryItemId: id, quantity: 0, wastePercent: 0 }))]);
    setPicking(null);
  };
  const save = async () => {
    if (creating) { setError('Termina o cancela el registro del producto terminado antes de continuar.'); return false; }
    if (!preview.valid || blocked || !modeValid || !mode) { setError('Selecciona el producto terminado y confirma cuánto se descuenta por venta.'); return false; }
    if (!dirty && saved?.recipe?.isActive) return true;
    const { confirmed } = await confirm({ title: 'Confirmar descuento de Inventario',
      message: `Por cada venta de «${variant.name}» se descontará: ${preview.lines.map(line => `${number(line.consumption)} ${line.item!.unit} de ${line.item!.name}`).join('; ')}. Esta equivalencia se usará en todas las sucursales.`,
      confirmLabel: 'Guardar conexión', cancelLabel: 'Revisar equivalencia' });
    if (!confirmed) return false;
    scope.setBusy(true); setError('');
    try {
      await readyStockInventoryApi.save(variant.id, savedVariant.version, draft, mode);
      await scope.onSaved(); scope.refresh();
      toast.success('Conexión con Inventario guardada');
      return true;
    } catch (cause) { setError(getApiErrorMessage(cause)); return false; }
    finally { scope.setBusy(false); }
  };
  scope.saves.current.set(variant.id, save);
  return <section className="mt-4 min-w-0 space-y-3 border-t border-line pt-4" aria-label={`Conexión de Inventario: ${variant.name}`}>
    <div className="flex flex-wrap items-center justify-between gap-2"><h6 className="flex items-center gap-2 text-sm font-bold text-ink"><PackageCheck className="size-4 text-brand-700" />Conexión con Inventario</h6>
      <span className={`rounded-pill px-2 py-1 text-xs font-bold ${saved?.recipe?.isActive ? 'bg-brand-50 text-brand-800' : 'bg-amber-50 text-amber-900'}`}>{saved?.recipe?.isActive ? dirty ? 'Cambios sin guardar' : 'Conexión guardada' : saved?.recipe ? 'Revisar equivalencia' : 'Falta conectar existencias'}</span></div>
    <p className="text-xs leading-5 text-ink-muted">Una venta ofrece {number(Number(variant.servingSize ?? 1))} {variant.servingUnit ?? 'unidades'} por {formatCurrency(Number(variant.basePrice))}. El descuento se calcula según la unidad de Inventario.</p>
    {!saved?.recipe?.isActive && <p role="status" className="rounded-field border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">{saved?.recipe ? 'Cambió el contenido de la presentación. Revisa y confirma cuánto debe descontarse antes de publicar de nuevo.' : 'El producto terminado puede existir en Inventario; falta vincularlo a esta presentación y guardar su equivalencia.'}</p>}
    {presentationDirty && <p role="status" className="text-xs font-semibold text-brand-800">Guarda primero el nombre, contenido y precio de la presentación para confirmar su conexión.</p>}
    {draft.items.map((line, index) => {
      const item = items.find(row => row.id === line.inventoryItemId);
      return <div key={index} className="min-w-0 rounded-card border border-line bg-white p-3">
        <div className="flex items-start gap-2"><button type="button" className="flex min-w-0 flex-1 items-center gap-3 text-left disabled:opacity-60" disabled={blocked} onClick={() => setPicking(index)} aria-label={`Cambiar producto terminado ${index + 1}`}>
          <RecipeInventoryImage imageUrl={item?.imageUrl} className="size-11" /><span className="min-w-0"><strong className="block break-words text-sm">{item?.name ?? 'Artículo ya no disponible'}</strong><span className="text-xs text-ink-muted">Unidad de control: {item?.unit ?? '—'} · Cambiar</span></span></button>
          <Button variant="ghost" size="sm" disabled={blocked} aria-label={`Quitar artículo ${index + 1}`} onClick={() => setDraft(current => ({ ...current, items: current.items.filter((_, position) => position !== index) }))}><Trash2 className="size-4" /></Button></div>
        {item && <p className="mt-2 text-xs leading-5 text-ink-muted">Disponible en esta sucursal: <strong>{number(item.available)} {item.unit}</strong>. {item.valuationCost === null ? 'Costo sin registrar.' : `Costo ${item.costSource === 'AVERAGE' ? 'promedio' : 'de referencia'}: ${formatCurrency(item.valuationCost)} por ${item.unit}.`}{!item.enabledInBranch && ' Este artículo todavía no está habilitado en esta sucursal.'}</p>}
        {item && can(PERM.INVENTORY_MANAGE) && <Button size="sm" variant="outline" className="mt-2" component={Link} disabled={dirty || presentationDirty || scope.busy} to={`${ROUTES.adminInventory}?branchId=${scope.branchId}&producir=${item.id}&productoCatalogo=${product.id}`}>Registrar producción o corte</Button>}
        {mode === 'MANUAL' && <div className="mt-3 grid gap-3 sm:grid-cols-2"><label className="text-xs font-semibold">Cantidad para el rendimiento ({item?.unit ?? 'unidad'})<input className={field} type="number" min="0.01" step="0.01" disabled={blocked} value={line.quantity} onChange={event => setDraft(current => ({ ...current, items: current.items.map((entry, position) => position === index ? { ...entry, quantity: Number(event.target.value) } : entry) }))} /></label>
          <label className="text-xs font-semibold">Merma prevista (%)<input className={field} type="number" min="0" max="100" step="0.1" disabled={blocked} value={line.wastePercent} onChange={event => setDraft(current => ({ ...current, items: current.items.map((entry, position) => position === index ? { ...entry, wastePercent: Number(event.target.value) } : entry) }))} /></label></div>}
      </div>;
    })}
    <div className="flex flex-wrap gap-2"><Button size="sm" variant="outline" disabled={blocked} onClick={() => setPicking('add')} leftIcon={<Plus className="size-4" />}>{draft.items.length ? 'Agregar otro artículo' : 'Elegir producto terminado existente'}</Button>
      {can(PERM.INVENTORY_MANAGE) && <Button size="sm" variant="outline" disabled={blocked} onClick={() => setCreating(true)}>Crear producto terminado</Button>}</div>
    {draft.items.length > 0 && <fieldset className="min-w-0 rounded-card border border-line p-3"><legend className="px-1 text-xs font-bold">Descuento de Inventario por venta</legend>
      {canContent && <p className="mb-3 text-sm leading-6 text-ink">Inventario en <strong>{firstItem?.unit}</strong>: cada venta debe descontar <strong>{number(setup.quantity)} {firstItem?.unit}</strong> según el contenido registrado.</p>}
      {canPackage && <p className="mb-3 text-sm leading-6 text-ink">Este artículo se cuenta en <strong>{firstItem?.unit}</strong>. {variant.saleFormat ? <>Cada venta de {saleContentLabel(variant).toLowerCase()} descuenta <strong>1 {firstItem?.unit}</strong> completa.</> : 'Confirma si cada venta utiliza una presentación completa, o indica otra equivalencia.'}</p>}
      {!canContent && !canPackage && draft.items.length === 1 && <p className="mb-3 text-sm leading-6 text-ink">La venta está en {setup.unit} y el artículo en {firstItem?.unit ?? 'otra medida'}. Indica una equivalencia manual para guardar.</p>}
      <div className="flex flex-wrap gap-2">
        {canContent && <Button size="sm" variant={mode === 'CONTENT' ? 'primary' : 'outline'} aria-pressed={mode === 'CONTENT'} disabled={blocked} onClick={() => chooseMode('CONTENT')}>Piezas sueltas / contenido</Button>}
        {canPackage && <Button size="sm" variant={mode === 'PACKAGE' ? 'primary' : 'outline'} aria-pressed={mode === 'PACKAGE'} disabled={blocked} onClick={() => chooseMode('PACKAGE')}>Cajas o presentaciones completas</Button>}
        <Button size="sm" variant={mode === 'MANUAL' ? 'primary' : 'outline'} aria-pressed={mode === 'MANUAL'} disabled={blocked} onClick={() => chooseMode('MANUAL')}>Otra equivalencia / varias líneas</Button>
      </div>
      <p className="mt-2 text-xs leading-5 text-ink-muted">El contenido se aplica automáticamente cuando las unidades coinciden. La presentación completa requiere un artículo controlado en cajas, packs, bandejas o bolsas, según el formato de venta. Usa la equivalencia manual para combinaciones o medidas distintas.</p>
      {mode === 'CONTENT' && !modeValid && <p role="status" className="mt-2 text-xs font-semibold text-amber-900">El contenido cambió. Pulsa «Piezas sueltas / contenido» para aplicar la cantidad actual antes de guardar.</p>}
      {mode === 'MANUAL' && <div className="mt-3 max-w-xs"><label className="block text-xs font-semibold">Rendimiento (presentaciones)<input className={field} type="number" min="1" max="1000" step="1" disabled={blocked} value={draft.yieldQuantity} onChange={event => setDraft(current => ({ ...current, yieldQuantity: Number(event.target.value) }))} /></label><p className="mt-1 text-xs text-ink-muted">Las cantidades de arriba se dividen entre este rendimiento.</p></div>}
    </fieldset>}
    {preview.valid && <div role="note" aria-label="Vista previa de la venta" className="space-y-2 rounded-card border border-brand-100 bg-brand-50/70 p-3 text-sm leading-6">
      <p className="font-bold text-brand-900">{dirty || presentationDirty ? 'Vista previa · cambios sin guardar' : 'Descuento por cada venta'}</p>
      {preview.lines.map(line => <p key={line.inventoryItemId}>Se descontarán <strong>{number(line.consumption)} {line.item!.unit}</strong> de {line.item!.name}.</p>)}
      <p>Con el disponible actual puedes vender <strong>{number(preview.available!)} {preview.available === 1 ? 'presentación' : 'presentaciones'}</strong> de este formato.</p>
      <div className="grid gap-2 border-t border-brand-100 pt-2 text-xs sm:grid-cols-2"><p>Precio de venta por {variant.name}: <strong>{formatCurrency(Number(variant.basePrice))}</strong></p><p>Costo estimado por {variant.name}: <strong>{preview.cost === null ? 'Falta registrar costos' : formatCurrency(preview.cost)}</strong></p><p>Comisión ({number(scope.data.commissionRate * 100)} %): <strong>{preview.commission === null ? 'Revisa el precio' : formatCurrency(preview.commission)}</strong></p><p>Saldo tras costo y comisión: <strong>{preview.remainder === null ? 'No calculable' : formatCurrency(preview.remainder)}</strong></p></div>
      <p className="text-xs text-ink-muted">Estimación con el costo conocido de esta sede; faltan otros gastos, como mano de obra o empaque. Otras presentaciones pueden compartir estas existencias. Aquí no se modifica stock ni precio.</p>
    </div>}
    {preview.remainder !== null && preview.remainder < 0 && <p role="alert" className="rounded-field border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950"><strong>El precio no cubre el costo estimado y la comisión.</strong> Revisa si el costo de Inventario corresponde a una pieza o a una caja, la equivalencia y el precio de venta.</p>}
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    {canEdit && <Button size="sm" leftIcon={<Save className="size-4" />} isLoading={scope.busy} disabled={blocked || !preview.valid || !modeValid || (!dirty && Boolean(saved?.recipe?.isActive))} onClick={() => void save()}>Guardar conexión con Inventario</Button>}
    {!canEdit && <p className="text-xs text-ink-muted">Solo lectura. El responsable de preparación puede guardar esta conexión.</p>}
    {picking !== null && <RecipeInventoryPicker items={items} finishedProduct replacing={picking !== 'add'} currentId={picking !== 'add' ? draft.items[picking]?.inventoryItemId : undefined} usedIds={draft.items.filter((_, index) => index !== picking).map(line => line.inventoryItemId)} presentation={`${product.name} · ${variant.name}`} onClose={() => setPicking(null)} onSelect={selectItems} />}
    {creating && <RecipeInventoryItemModal inline onBusyChange={scope.setBusy} contextLabel={`${product.name} · ${variant.name}`} finishedProduct initialName={setup.name} initialImageUrl={product.imageUrl} initialUnit={setup.unit}
      saleReference={{ name: variant.name, price: Number(variant.basePrice), quantity: setup.quantity, unit: setup.unit, saleFormat: variant.saleFormat }}
      onSalePriceChange={can(PERM.CATALOG_PRODUCT_WRITE) ? saveSalePrice : undefined}
      branchId={scope.branchId} branches={scope.branches} onClose={() => setCreating(false)} onCreated={item => {
      applySelection([...draft.items, { inventoryItemId: item.id, quantity: 0, wastePercent: 0 }], item.unit); setCreating(false); scope.refresh();
      toast.success('Producto terminado registrado en Inventario. Guarda la conexión para vincularlo a esta presentación.');
    }} />}
  </section>;
}
