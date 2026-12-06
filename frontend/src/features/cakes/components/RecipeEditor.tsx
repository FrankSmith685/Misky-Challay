import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ChevronsUpDown, PackagePlus, Plus, Save, Trash2 } from 'lucide-react';
import toast from '@components/mui/MuiToast';
import { Button } from '@components/ui/Button';
import { Card } from '@components/ui/Card';
import { RecipeWastePreview, WasteHelp } from '@components/common/WasteHelp';
import { useConfirm } from '@components/ui/ConfirmDialog';
import { getApiErrorMessage } from '@services/api/client';
import { Pagination } from '@components/ui/Pagination';
import { usePermissions } from '@hooks/usePermissions';
import { PERM } from '@constants/permissions';
import { ROUTES } from '@constants/routes';
import { finishedInventorySetup } from '@features/catalog/inventorySetup';
import type { Branch } from '@features/geo/types';
import { cakesApi, type PreparationEditorState, type RecipeInventoryItem, type RecipeVariant } from '../cakes.service';
import { RecipeInventoryItemModal } from './RecipeInventoryItemModal';
import { RecipeInventoryImage } from './RecipeInventoryImage';
import { RecipeInventoryPicker } from './RecipeInventoryPicker';

interface DraftLine { inventoryItemId: number | ''; quantity: number; wastePercent: number }
interface Draft { yieldQuantity: number; items: DraftLine[] }

const blankLine = (): DraftLine => ({ inventoryItemId: '', quantity: 0, wastePercent: 0 });
const savedDraft = (variant: RecipeVariant): Draft => ({ yieldQuantity: variant.recipe?.yieldQuantity ?? 1, items: variant.recipe?.items.map(({ inventoryItemId, quantity, wastePercent }) => ({ inventoryItemId, quantity, wastePercent })) ?? [blankLine()] });
const PAGE_SIZE = 1;

const RecipeEditor = ({ selectedProductId, branchId, branches, embedded = false, disabled = false, refreshKey = '', onStateChange, onSaved, saveRef }: {
  selectedProductId: number; branchId: number | null; branches: Branch[];
  saveRef?: { current: (() => Promise<boolean>) | null };
  embedded?: boolean; disabled?: boolean; refreshKey?: string;
  onStateChange?: (state: PreparationEditorState) => void;
  onSaved?: () => void | Promise<void>;
}) => {
  const confirm = useConfirm();
  const navigate = useNavigate();
  const { can } = usePermissions();
  const wasteHelpId = useId();
  const [variants, setVariants] = useState<RecipeVariant[]>([]);
  const [inventoryItems, setInventoryItems] = useState<RecipeInventoryItem[]>([]);
  const [drafts, setDrafts] = useState<Record<number, Draft>>({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [loadFailed, setLoadFailed] = useState(false);
  const requestId = useRef(0);
  const variantsRef = useRef(variants);
  variantsRef.current = variants;
  const [page, setPage] = useState(1);
  const [creatingFor, setCreatingFor] = useState<{ variant: RecipeVariant; lineIndex?: number } | null>(null);
  const [pickingFor, setPickingFor] = useState<{ variant: RecipeVariant; lineIndex?: number } | null>(null);
  const canCreateItem = can(PERM.INVENTORY_MANAGE);
  const selectedVariants = variants.filter((variant) => variant.productId === selectedProductId);
  const totalPages = Math.max(1, Math.ceil(selectedVariants.length / PAGE_SIZE));
  const pageVariants = selectedVariants.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const isReadyStock = selectedVariants.length > 0 && selectedVariants.every((variant) => variant.preparationMode === 'READY_STOCK');
  const hasUnsavedChanges = selectedVariants.some((variant) => {
    return drafts[variant.id] && JSON.stringify(drafts[variant.id]) !== JSON.stringify(savedDraft(variant));
  });
  const activeVariants = selectedVariants.filter(variant => variant.isActive);
  const readyForSale = activeVariants.length > 0 && activeVariants.every(variant => Boolean(variant.recipe?.items.length));
  const working = loading || busy !== null || Boolean(creatingFor || pickingFor);
  useEffect(() => {
    onStateChange?.({ dirty: hasUnsavedChanges, busy: working, ready: !loading && !loadFailed && readyForSale });
  }, [hasUnsavedChanges, working, loading, loadFailed, readyForSale, onStateChange]);

  const navigateTo = async (path: string) => {
    if (hasUnsavedChanges) {
      const { confirmed } = await confirm({ title: 'Salir sin guardar', message: 'Tienes cambios en las cantidades o artículos de esta presentación. Si continúas, se perderán.', confirmLabel: 'Salir y descartar', cancelLabel: 'Seguir editando', tone: 'danger' });
      if (!confirmed) return;
    }
    navigate(path);
  };

  useEffect(() => { setPage(1); }, [selectedProductId]);
  useEffect(() => { if (page > totalPages) setPage(totalPages); }, [page, totalPages]);

  const load = useCallback(async (savedVariantId?: number) => {
    const request = ++requestId.current;
    setLoading(true); setError(''); setLoadFailed(false);
    try {
      const data = await cakesApi.recipes(embedded ? selectedProductId : undefined);
      if (request !== requestId.current) return;
      const previous = variantsRef.current;
      setVariants(data.variants); setInventoryItems(data.inventoryItems);
      setDrafts((current) => Object.fromEntries(data.variants.map((variant) => {
        const base = previous.find(entry => entry.id === variant.id);
        const dirty = current[variant.id] && base && JSON.stringify(current[variant.id]) !== JSON.stringify(savedDraft(base));
        return [variant.id, variant.id !== savedVariantId && dirty ? current[variant.id] : savedDraft(variant)];
      })));
    } catch (cause) { if (request === requestId.current) { setError(getApiErrorMessage(cause)); setLoadFailed(true); } }
    finally { if (request === requestId.current) setLoading(false); }
  }, [embedded, selectedProductId]);

  useEffect(() => { void load(); return () => { requestId.current++; }; }, [load, refreshKey]);

  const update = (variantId: number, next: Partial<Draft>) => setDrafts((current) => ({ ...current, [variantId]: { ...current[variantId], ...next } }));
  const updateLine = (variantId: number, index: number, next: Partial<DraftLine>) => setDrafts((current) => ({ ...current, [variantId]: { ...current[variantId], items: current[variantId].items.map((line, lineIndex) => lineIndex === index ? { ...line, ...next } : line) } }));
  const selectItems = (variantId: number, ids: number[], lineIndex?: number) => {
    setDrafts(current => {
      const draft = current[variantId] ?? { yieldQuantity: 1, items: [] };
      if (lineIndex !== undefined) {
        if (draft.items.some((line, index) => index !== lineIndex && line.inventoryItemId === ids[0])) return current;
        return { ...current, [variantId]: { ...draft, items: draft.items.map((line, index) => index === lineIndex ? { ...line, inventoryItemId: ids[0] } : line) } };
      }
      const used = new Set(draft.items.map(line => line.inventoryItemId));
      const pending = [...new Set(ids)].filter(id => !used.has(id));
      const items = draft.items.map(line => line.inventoryItemId === '' && pending.length ? { ...line, inventoryItemId: pending.shift()! } : line);
      return { ...current, [variantId]: { ...draft, items: [...items, ...pending.map(id => ({ ...blankLine(), inventoryItemId: id }))] } };
    });
    setPickingFor(null);
    setError('');
  };
  const selectCreatedItem = (variantId: number, item: RecipeInventoryItem, lineIndex?: number) => {
    setInventoryItems(current => [...current.filter(entry => entry.id !== item.id), item].sort((a, b) => a.name.localeCompare(b.name, 'es')));
    selectItems(variantId, [item.id], lineIndex);
    setCreatingFor(null);
    setError('');
    toast.success(`${item.itemType === 'FINISHED_PRODUCT' ? 'Producto terminado' : 'Insumo'} creado y seleccionado. Guarda ${item.itemType === 'FINISHED_PRODUCT' ? 'la conexión' : 'la receta'} para aplicar el cambio.`);
  };
  const save = async (variant: RecipeVariant) => {
    if (busy !== null || disabled) return false;
    const draft = drafts[variant.id];
    if (!draft) return false;
    if (!Number.isInteger(draft.yieldQuantity) || draft.yieldQuantity < 1 || draft.yieldQuantity > 1000) {
      setError(`Indica un rendimiento de 1 a 1000 unidades para ${variant.productName} · ${variant.name}`);
      return false;
    }
    const incomplete = draft.items.some((line) =>
      (line.inventoryItemId !== '' || line.quantity > 0 || line.wastePercent > 0)
      && (line.inventoryItemId === '' || !Number.isFinite(line.quantity) || line.quantity <= 0 || !Number.isFinite(line.wastePercent) || line.wastePercent < 0 || line.wastePercent > 100));
    if (incomplete) { setError(`Completa ${variant.preparationMode === 'READY_STOCK' ? 'el producto terminado' : 'el insumo'}, la cantidad y la merma de ${variant.productName} · ${variant.name}`); return false; }
    const items = draft.items.filter((line): line is DraftLine & { inventoryItemId: number } => typeof line.inventoryItemId === 'number' && line.quantity > 0);
    if (!items.length) { setError(`Agrega al menos ${variant.preparationMode === 'READY_STOCK' ? 'un producto terminado' : 'un insumo'} a ${variant.productName} · ${variant.name}`); return false; }
    if (new Set(items.map((line) => line.inventoryItemId)).size !== items.length) { setError('Un insumo aparece más de una vez. Suma sus cantidades en una sola fila.'); return false; }
    if (variant.recipe?.items.length) {
      const { confirmed } = await confirm({
        title: variant.preparationMode === 'READY_STOCK' ? 'Guardar conexión con Inventario' : 'Guardar cambios en la receta',
        message: variant.preparationMode === 'READY_STOCK' ? 'Los nuevos pedidos usarán los artículos y cantidades que indiques aquí. Los pedidos anteriores conservan sus datos.' : 'Al guardar se actualizan los insumos de esta presentación. Los tiempos se configuran por separado. Los pedidos anteriores conservan sus datos.',
        confirmLabel: variant.preparationMode === 'READY_STOCK' ? 'Guardar conexión' : 'Guardar receta',
      });
      if (!confirmed) return false;
    }
    setBusy(variant.id); setError('');
    try { await cakesApi.updateRecipe(variant.id, { yieldQuantity: draft.yieldQuantity, items, ...(variant.preparationMode === 'READY_STOCK' ? { expectedVariantVersion: variant.version } : {}) }); toast.success(`${variant.preparationMode === 'READY_STOCK' ? 'Conexión con Inventario' : 'Receta'} de ${variant.productName} guardada`); await load(variant.id); await onSaved?.(); return true; }
    catch (cause) { setError(getApiErrorMessage(cause)); return false; }
    finally { setBusy(null); }
  };
  const removeRecipe = async (variant: RecipeVariant) => {
    if (!variant.recipe || busy !== null || disabled) return;
    const { confirmed } = await confirm({
      title: variant.preparationMode === 'READY_STOCK' ? 'Retirar conexión con Inventario' : 'Retirar receta',
      message: 'Esta presentación perderá su conexión con Inventario y el producto dejará de ofrecerse hasta que configures y actives su preparación de nuevo. Los pedidos anteriores conservarán sus datos.',
      confirmLabel: variant.preparationMode === 'READY_STOCK' ? 'Retirar conexión' : 'Retirar receta',
      tone: 'danger',
    });
    if (!confirmed) return;
    setBusy(variant.id); setError('');
    try { await cakesApi.deleteRecipe(variant.id); toast.success(`Receta de ${variant.productName} retirada`); await load(variant.id); await onSaved?.(); }
    catch (cause) { setError(getApiErrorMessage(cause)); }
    finally { setBusy(null); }
  };

  if (saveRef) saveRef.current = async () => {
    if (loading || loadFailed || busy !== null || disabled) return false;
    for (const variant of selectedVariants) {
      const draft = drafts[variant.id] ?? savedDraft(variant);
      if (JSON.stringify(draft) !== JSON.stringify(savedDraft(variant))) {
        if (!await save(variant)) return false;
      } else if (variant.isActive && !variant.recipe?.items.length) { setError('Agrega y guarda los insumos de cada presentación activa.'); return false; }
    }
    return activeVariants.length > 0;
  };

  if (loading) return <Card className="mt-10 p-5">Cargando recetas…</Card>;
  return (
    <section className={embedded ? 'min-w-0' : 'mt-6'} aria-label="Recetas e inventario">
      <fieldset disabled={disabled || busy !== null} className="m-0 min-w-0 border-0 p-0">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-2xl font-black text-ink">{isReadyStock ? 'Conexión con Inventario' : 'Recetas e inventario'}</h2>
          <p className="mt-1 text-sm text-ink-muted">{isReadyStock ? 'Elige qué producto ya preparado se usará al vender cada presentación. Cada presentación activa necesita su propia conexión antes de publicar.' : 'Define los insumos que consume cada presentación. Las inactivas también aparecen aquí para que puedas completar su receta antes de activarlas en Catálogo.'}</p>
          <p className="mt-2 text-sm text-ink-muted">{isReadyStock ? '1. Registra el artículo como Producto terminado en Inventario. 2. Elígelo aquí e indica la cantidad para el rendimiento indicado. 3. Guarda y vuelve a Catálogo.' : '1. Indica cuántas presentaciones rinde la receta. 2. Registra cantidades en la unidad de cada insumo y la merma prevista. 3. Guarda esta presentación.'}</p>
        </div>
        <div className="flex flex-wrap gap-2"><Button size="sm" variant="outline" onClick={() => void load()}>Actualizar</Button>{!embedded && can(PERM.CATALOG_PRODUCT_READ) && <Button size="sm" variant="outline" onClick={() => void navigateTo(`${ROUTES.adminCatalog}?producto=${selectedProductId}`)}>Volver al producto</Button>}</div>
      </div>
      {error && <p role="alert" className="mt-4 rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {selectedVariants.length > 0 && <WasteHelp context="recipe" id={wasteHelpId} className="mt-4" />}
      {selectedVariants.length === 0 && <Card className="mt-4 p-5 text-sm">{embedded ? 'Guarda las reglas de preparación y agrega una opción de venta en esta ficha. Después pulsa Actualizar para cargar sus insumos.' : 'No hay presentaciones disponibles para editar. Si el perfil está inactivo, actívalo y guarda las reglas más abajo. Si aún no tiene presentaciones, agrégalas en Catálogo.'}</Card>}
      {selectedVariants.length > 1 && <Card className="mt-4 p-3"><div className="flex flex-wrap items-center gap-2"><p className="mr-2 text-xs font-bold uppercase tracking-wide text-ink-muted">Presentación</p>{selectedVariants.map((variant, index) => <Button key={variant.id} size="sm" variant={index === page - 1 ? 'primary' : 'outline'} onClick={() => setPage(index + 1)}>{variant.name}</Button>)}</div><p className="mt-2 text-xs text-ink-muted">Edita una presentación a la vez para mantener la receta enfocada.</p></Card>}
      <div className="mt-4 grid gap-4">
        {pageVariants.map((variant) => {
          const draft = drafts[variant.id];
          const readyStock = variant.preparationMode === 'READY_STOCK';
          const setup = finishedInventorySetup(variant.productId, variant.productName, variant);
          const finishedItems = inventoryItems.filter((item) => item.itemType === 'FINISHED_PRODUCT');
          return (
            <Card key={variant.id} className="min-w-0 p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="font-bold">{variant.productName} · {variant.name}{variant.servingSize ? ` · ${variant.servingSize} ${variant.servingUnit ?? 'porciones'}` : ''}</h3>
                  <p className="text-xs text-ink-muted">{readyStock ? 'Esta conexión indica qué existencias de producto terminado se reservan y descuentan al atender el pedido. El precio de venta se fija en Catálogo.' : 'La receta determina los insumos reservados para el pedido y consumidos al empezar en Cocina. El precio de esta presentación ya se fija en Catálogo.'}</p>
                </div>
                <label className="min-w-0 text-sm font-semibold">
                  Rendimiento (presentaciones)
                  <input type="number" min="1" max="1000" value={draft?.yieldQuantity ?? 1} onChange={(event) => update(variant.id, { yieldQuantity: Number(event.target.value) })} className="ml-2 w-20 rounded-lg border border-line p-2" />
                </label>
              </div>
              {embedded && <p role="status" className="mt-3 text-xs font-semibold text-ink-muted">{JSON.stringify(draft) !== JSON.stringify(savedDraft(variant)) ? 'Cambios sin guardar en esta receta.' : variant.recipe?.items.length ? 'Receta guardada y conectada con Inventario.' : 'Pendiente: agrega los insumos y guarda la receta de esta presentación.'}</p>}
              {!variant.isActive && (
                <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-800">
                  Presentación inactiva. {variant.recipe?.items.length ? 'La conexión con Inventario ya está guardada; puedes activarla desde Catálogo cuando termines aquí.' : 'Guarda sus artículos y cantidades antes de activarla desde Catálogo.'}
                </p>
              )}
              {readyStock && <div className="mt-4 rounded-xl border border-brand-100 bg-brand-50 p-3 text-sm leading-6 text-brand-900">
                <p className="font-bold">Qué debes registrar en Inventario</p>
                <p>Busca o crea «{setup.name}» como <strong>Producto terminado</strong>. Unidad de control sugerida: <strong>{setup.unit}</strong>. Registra en la sucursal la cantidad real ya preparada.</p>
                <p className="mt-2">Ejemplo: con esa unidad de control, esta presentación usa <strong>{setup.quantity} {setup.unit}</strong> para un rendimiento de <strong>1 presentación</strong>.{setup.byPortions ? ' Cuenta el producto completo como una unidad; las porciones describen su contenido.' : ' Si cuentas paquetes armados, ajusta la cantidad y la unidad a esos paquetes.'} El sistema usa las cantidades que guardes aquí; no convierte unidades automáticamente.</p>
                {!finishedItems.length && <p role="status" className="mt-2 font-semibold">Todavía no hay artículos de tipo Producto terminado. Registra uno en Inventario para poder seleccionarlo aquí.</p>}
                {can(PERM.INVENTORY_READ) && <Button size="sm" className="mt-3" variant="outline" onClick={() => void navigateTo(setup.href)}>Revisar Inventario</Button>}
              </div>}
              <div className="mt-4 space-y-2">
                {draft?.items.map((line, index) => {
                  const item = inventoryItems.find(item => item.id === line.inventoryItemId) ?? variant.recipe?.items.find(item => item.inventoryItemId === line.inventoryItemId)?.item;
                  return <div key={variant.id + '-' + index} data-recipe-line className="grid min-w-0 grid-cols-[minmax(0,1fr)_minmax(0,1fr)_44px] items-end gap-3 rounded-card border border-line p-3 md:grid-cols-[minmax(0,1fr)_130px_110px_44px]">
                    <div className="col-span-3 min-w-0 md:col-span-1">
                      <p className="mb-1 text-xs font-semibold text-ink-muted">{readyStock ? 'Producto terminado' : 'Insumo de receta'}</p>
                      <button type="button" aria-haspopup="dialog" aria-label={item ? `Cambiar ${readyStock ? 'producto terminado' : 'insumo'}: ${item.name}` : readyStock ? 'Elegir producto terminado' : 'Elegir insumo de receta'} onClick={() => setPickingFor({ variant, lineIndex: index })} className="flex min-h-[52px] w-full min-w-0 cursor-pointer items-center gap-3 rounded-field text-left transition-colors hover:bg-brand-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600">
                        <RecipeInventoryImage imageUrl={item?.imageUrl} className="size-11" />
                        <span className="min-w-0 flex-1"><span className="block break-words text-sm font-bold text-ink">{item?.name ?? (readyStock ? 'Elegir producto terminado' : 'Elegir insumo')}</span><span className="mt-0.5 block text-xs text-ink-muted">{item ? `Unidad: ${item.unit}` : 'Buscar en Inventario'}</span></span>
                        <ChevronsUpDown className="size-4 shrink-0 text-brand-700" aria-hidden="true" />
                      </button>
                    </div>
                    <label className="min-w-0 text-xs font-semibold">Cantidad ({item?.unit ?? 'unidad'})<input aria-label={readyStock ? 'Cantidad de producto terminado' : 'Cantidad de receta'} type="number" min="0" step="0.01" value={line.quantity} onChange={(event) => updateLine(variant.id, index, { quantity: Number(event.target.value) })} className="mt-1 h-11 w-full min-w-0 rounded-field border border-line px-3 text-base sm:text-sm" placeholder="Cantidad" /></label>
                    <label className="min-w-0 text-xs font-semibold">Merma prevista (%)<input aria-label="Merma porcentual" aria-describedby={wasteHelpId} type="number" min="0" max="100" step="0.1" value={line.wastePercent} onChange={(event) => updateLine(variant.id, index, { wastePercent: Number(event.target.value) })} className="mt-1 h-11 w-full min-w-0 rounded-field border border-line px-3 text-base sm:text-sm" placeholder="Merma %" /></label>
                    <Button variant="ghost" aria-label="Quitar insumo" sx={{ minWidth: 44, width: 44, px: 0 }} onClick={() => update(variant.id, { items: draft.items.filter((_, lineIndex) => lineIndex !== index) })}><Trash2 className="size-4" /></Button>
                    {item && <RecipeWastePreview quantity={line.quantity} percent={line.wastePercent} unit={item.unit} yieldQuantity={draft.yieldQuantity} className="col-span-3 md:col-span-4" />}
                  </div>;
                })}
              </div>
              <div className="mt-4 flex flex-wrap gap-2">
                <Button size="sm" variant="outline" leftIcon={<Plus className="size-4" />} onClick={() => setPickingFor({ variant })}>{readyStock ? 'Agregar producto existente' : 'Agregar insumo existente'}</Button>
                {canCreateItem && <Button size="sm" variant="outline" leftIcon={<PackagePlus className="size-4" />} disabled={busy !== null || !branches.length} onClick={() => setCreatingFor({ variant })}>{readyStock ? 'Crear producto terminado' : 'Crear insumo'}</Button>}
                <Button size="sm" leftIcon={<Save className="size-4" />} disabled={busy === variant.id} isLoading={busy === variant.id} onClick={() => void save(variant)}>{readyStock ? 'Guardar conexión' : 'Guardar receta'}</Button>
                {embedded && JSON.stringify(draft) !== JSON.stringify(savedDraft(variant)) && <Button size="sm" variant="ghost" onClick={() => setDrafts(current => ({ ...current, [variant.id]: savedDraft(variant) }))}>Descartar receta</Button>}
                {variant.recipe && <Button size="sm" variant="danger" disabled={busy === variant.id} onClick={() => void removeRecipe(variant)}>{readyStock ? 'Retirar conexión' : 'Retirar receta'}</Button>}
              </div>
              {canCreateItem && !branches.length && <p className="mt-2 text-sm text-ink-muted">Necesitas una sucursal disponible para crear artículos de Inventario.</p>}
            </Card>
          );
        })}
      </div>
      {selectedVariants.length > 0 && <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
        <p className="text-xs text-ink-muted">Mostrando {(page - 1) * PAGE_SIZE + 1}–{Math.min(page * PAGE_SIZE, selectedVariants.length)} de {selectedVariants.length} presentaciones</p>
        <Pagination page={page} totalPages={totalPages} onChange={setPage} />
      </div>}
      </fieldset>
      {canCreateItem && creatingFor && <RecipeInventoryItemModal inline={embedded} contextLabel={`${creatingFor.variant.productName} · ${creatingFor.variant.name}`} branchId={branchId} branches={branches} finishedProduct={creatingFor.variant.preparationMode === 'READY_STOCK'} onClose={() => setCreatingFor(null)} onCreated={item => selectCreatedItem(creatingFor.variant.id, item, creatingFor.lineIndex)} />}
      {pickingFor && <RecipeInventoryPicker items={inventoryItems}
        usedIds={(drafts[pickingFor.variant.id]?.items ?? []).filter((_, index) => index !== pickingFor.lineIndex).flatMap(line => typeof line.inventoryItemId === 'number' ? [line.inventoryItemId] : [])}
        currentId={pickingFor.lineIndex !== undefined ? drafts[pickingFor.variant.id]?.items[pickingFor.lineIndex]?.inventoryItemId : undefined}
        replacing={pickingFor.lineIndex !== undefined} finishedProduct={pickingFor.variant.preparationMode === 'READY_STOCK'} presentation={`${pickingFor.variant.productName} · ${pickingFor.variant.name}`}
        onClose={() => setPickingFor(null)} onSelect={ids => selectItems(pickingFor.variant.id, ids, pickingFor.lineIndex)}
        onCreate={canCreateItem && branches.length ? () => { setCreatingFor(pickingFor); setPickingFor(null); } : undefined}
      />}
    </section>
  );
};

export default RecipeEditor;
