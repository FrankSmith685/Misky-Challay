import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Plus, SlidersHorizontal, Trash2 } from 'lucide-react';
import { api, getApiErrorMessage } from '@services/api/client';
import type { ApiSuccess } from '@/types/api';
import { FormSection } from '@components/ui/FormSection';
import { Button } from '@components/ui/Button';
import { Input } from '@components/ui/Input';
import { Checkbox } from '@components/ui/Checkbox';
import { Select, SelectOption } from '@components/ui/Select';
import { ROUTES } from '@constants/routes';
import { useConfirm } from '@components/ui/ConfirmDialog';
import toast from '@components/mui/MuiToast';
import type { AdminProduct } from '../services/catalogAdmin.service';
import type { PreparationEditorState } from '@features/cakes/cakes.service';
import { isGroupedSaleFormat } from '@features/catalog/salePresentation';
import type { CustomerDetails } from '@features/catalog/customerDetails';
import { CustomerDetailsFields } from './CustomerDetailsFields';

interface Option { id?: number; sourceOptionId?: number; chargeAlways?: boolean; name: string; priceDelta: number; maxPerItem: number; inventoryItemId: number | null; consumptionQuantity: number; cakeScaleWithServings?: boolean }
interface Group { id?: number; sourceGroupId?: number; description?: string | null; freeQuantity?: number; variantId: number; name: string; purpose: 'OPTION' | 'ASSORTMENT'; minSelection: number; maxSelection: number; options: Option[] }
interface CakeDefaults { source: { productId: number; name: string; revision: string }; customerDetailsJson: CustomerDetails; groups: Group[] }
interface Config { customerDetailsJson?: CustomerDetails | null; legacyManaged: boolean; groups: Group[]; inventoryItems: Array<{ id: number; name: string; unit: string; itemType: string }> }
const emptyOption = (): Option => ({ name: '', priceDelta: 0, maxPerItem: 1, inventoryItemId: null, consumptionQuantity: 0 });
const emptyConfig: Config = { legacyManaged: false, groups: [], inventoryItems: [] };

export function ProductOptionsEditor({ product, active = true, disabled, onSaved, onStateChange, saveRef }: { active?: boolean; saveRef?: { current: (() => Promise<boolean>) | null }; product: AdminProduct; disabled: boolean; onSaved: () => void | Promise<void>; onStateChange: (state: PreparationEditorState) => void }) {
  const confirm = useConfirm();
  const [config, setConfig] = useState<Config>(emptyConfig);
  const [groups, setGroups] = useState<Group[]>([]);
  const [details, setDetails] = useState<CustomerDetails | null>(product.customerDetailsJson ?? null);
  const [loading, setLoading] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [retry, setRetry] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [defaults, setDefaults] = useState<CakeDefaults | null>(null);
  const [defaultsLoading, setDefaultsLoading] = useState(false);
  const [defaultsError, setDefaultsError] = useState('');
  const [defaultsRetry, setDefaultsRetry] = useState(0);
  const [defaultsPending, setDefaultsPending] = useState(false);
  const [defaultsDismissed, setDefaultsDismissed] = useState(false);
  const proposalSeen = useRef<number | null>(null);
  const previous = useRef('[]');
  const previousDetails = useRef(JSON.stringify(product.customerDetailsJson ?? null));
  const groupsDirty = defaultsPending || JSON.stringify(groups) !== JSON.stringify(config.groups);
  const dirty = groupsDirty || JSON.stringify(details) !== JSON.stringify(config.customerDetailsJson ?? product.customerDetailsJson ?? null);
  useEffect(() => {
    let active = true;
    setLoading(true); setError(''); setLoaded(false);
    api.get<ApiSuccess<Config>>(`/admin/catalog/products/${product.id}/options`).then(({ data }) => {
      if (!active) return;
      const incoming = { ...emptyConfig, ...data.data };
      setConfig(incoming);
      setLoaded(true);
      const old = previous.current; previous.current = JSON.stringify(incoming.groups);
      setGroups(current => JSON.stringify(current) === old ? incoming.groups : current);
      const incomingDetails = incoming.customerDetailsJson ?? product.customerDetailsJson ?? null;
      const oldDetails = previousDetails.current; previousDetails.current = JSON.stringify(incomingDetails);
      setDetails(current => JSON.stringify(current) === oldDetails ? incomingDetails : current);
    }).catch(cause => { if (active) setError(getApiErrorMessage(cause)); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [product.id, product.version, retry]);
  useEffect(() => { onStateChange({ dirty, busy: loading || saving || defaultsLoading, ready: !loading && !error && !defaultsLoading }); }, [dirty, loading, saving, error, defaultsLoading, onStateChange]);
  const updateGroup = (index: number, patch: Partial<Group>) => setGroups(current => current.map((group, i) => i === index ? { ...group, ...patch } : group));
  const updateOption = (index: number, optionIndex: number, patch: Partial<Option>) => updateGroup(index, { options: groups[index].options.map((option, i) => i === optionIndex ? { ...option, ...patch } : option) });
  const readyStock = product.preparationMode === 'READY_STOCK';
  const cakeByOrder = product.family === 'CAKE' && !readyStock;
  useEffect(() => {
    if (!active || !loaded || !cakeByOrder || config.legacyManaged) return;
    let current = true;
    setDefaultsLoading(true); setDefaultsError('');
    api.get<ApiSuccess<CakeDefaults | null>>(`/admin/catalog/products/${product.id}/options/cake-defaults`).then(({ data }) => {
      if (current) setDefaults(data.data && Array.isArray(data.data.groups) && data.data.source ? data.data : null);
    }).catch(cause => { if (current) setDefaultsError(getApiErrorMessage(cause)); }).finally(() => { if (current) setDefaultsLoading(false); });
    return () => { current = false; setDefaultsLoading(false); };
  }, [active, loaded, cakeByOrder, config.legacyManaged, product.id, defaultsRetry]);
  useEffect(() => {
    if (!active || !defaults || defaultsDismissed || proposalSeen.current === product.id || product.status !== 'DRAFT' || product.catalogOptionsManaged || config.groups.length || groups.length || disabled) return;
    proposalSeen.current = product.id;
    setGroups(defaults.groups); setDefaultsPending(true);
    if (product.customerDetailsJson == null && details === null) setDetails(defaults.customerDetailsJson);
  }, [active, defaults, defaultsDismissed, product.id, product.status, product.catalogOptionsManaged, product.customerDetailsJson, config.groups.length, groups.length, disabled, details]);
  const missingDefaults = defaults?.groups.filter(group => !groups.some(existing => existing.variantId === group.variantId && existing.name === group.name)) ?? [];
  const nextCakeTemplate = product.variants.find(variant => variant.isActive && ['Relleno', 'Adicionales'].some(name => !groups.some(group => group.variantId === variant.id && group.name === name)));
  const packedVariants = product.variants.filter(variant => isGroupedSaleFormat(variant.saleFormat) && variant.servingUnit === 'unidades');
  const save = async () => {
    if (disabled || loading || defaultsLoading || saving || !loaded) return false;
    if (!dirty) return true;

        if (groupsDirty && product.status === 'ACTIVE' && !(await confirm({ title: 'Guardar opciones del producto', message: 'El producto se retirará de la venta para revisar su nueva composición antes de publicarlo de nuevo.', confirmLabel: 'Guardar y revisar' })).confirmed) return false;
        setSaving(true); setError('');
        try { const { data } = await api.put<ApiSuccess<Config>>(`/admin/catalog/products/${product.id}/options`, { expectedVersion: product.version, ...(groupsDirty ? { groups } : {}), ...(groups.some(group => group.sourceGroupId) && defaults ? { templateSource: { productId: defaults.source.productId, revision: defaults.source.revision } } : {}), customerDetailsJson: details }); setConfig(data.data); setGroups(data.data.groups); setDefaultsPending(false); setDetails(data.data.customerDetailsJson ?? null); previous.current = JSON.stringify(data.data.groups); previousDetails.current = JSON.stringify(data.data.customerDetailsJson ?? null); toast.success('Opciones del cliente guardadas'); await onSaved(); return true; }
        catch (cause) { setError(getApiErrorMessage(cause)); return false; }
        finally { setSaving(false); }
  };
  if (saveRef) saveRef.current = save;
  return <FormSection title="Opciones del cliente" description={readyStock ? 'Ofrece una composición fija con su conexión de Inventario o configura un surtido de piezas que el cliente pueda elegir.' : cakeByOrder ? 'Ofrece rellenos y adicionales opcionales por presentación. El cliente puede continuar sin elegirlos. Cada opción puede tener suplemento y consumo propio.' : 'Define elecciones de sabor, relleno o acabado por presentación. Se muestran en la ficha de compra de este producto. Cada opción puede tener suplemento y consumo propio.'} icon={SlidersHorizontal}>
    {error && <p role="alert" className="mb-3 rounded-field bg-red-50 p-3 text-sm text-red-800">{error}</p>}
    {loading && <p className="text-sm text-ink-muted">Cargando opciones del producto…</p>}
    {!loading && !loaded && <Button size="sm" variant="outline" onClick={() => setRetry(current => current + 1)}>Reintentar opciones</Button>}
    {cakeByOrder && !config.legacyManaged && <section className="mb-5 grid min-w-0 gap-3 rounded-card border border-brand-200 bg-brand-50/40 p-4" aria-label="Opciones de Crea tu torta">
      <h3 className="text-sm font-bold text-ink">Opciones de Crea tu torta</h3>
      <p className="text-xs leading-5 text-ink-muted">{defaultsPending ? `Ya preparamos las opciones de «${defaults?.source.name ?? 'Crea tu torta'}» para los tamaños de esta torta: solo Relleno y Adicionales, ambos opcionales. Revisa sus suplementos y consumos por presentación y guarda para ofrecerlas al cliente.` : 'Puedes partir de los rellenos y adicionales existentes de Crea tu torta. Ambos se preparan como opcionales: el cliente puede continuar sin elegirlos. Cada torta conserva su propia configuración.'}</p>
      {defaultsLoading && <p role="status" className="text-xs text-ink-muted">Cargando opciones existentes…</p>}
      {defaultsError && <p role="alert" className="text-sm text-red-800">{defaultsError}</p>}
      {!defaultsLoading && !defaults && !defaultsError && <p className="text-xs text-ink-muted">No hay opciones publicadas disponibles en Crea tu torta. Puedes configurar las alternativas de este producto manualmente.</p>}
      <div className="flex flex-wrap gap-2">{defaultsError ? <Button size="sm" variant="outline" onClick={() => setDefaultsRetry(value => value + 1)}>Reintentar opciones de Crea tu torta</Button> : defaults && <Button size="sm" variant="outline" disabled={disabled || defaultsLoading || !missingDefaults.length || groups.length + missingDefaults.length > 20} onClick={() => { setGroups(current => [...current, ...missingDefaults]); setDefaultsPending(true); }}>Usar opciones de Crea tu torta</Button>}
      {defaultsPending && <Button size="sm" variant="ghost" disabled={disabled || saving} onClick={() => { setGroups(config.groups); setDefaultsDismissed(true); setDefaultsPending(true); }}>No ofrecer estas opciones</Button>}</div>
    </section>}
    <div className="mb-5"><CustomerDetailsFields product={product} value={details} onChange={setDetails} disabled={disabled || loading || saving || !loaded} /></div>
    {config.legacyManaged ? <p className="text-sm leading-6 text-ink-muted">Este producto usa un configurador existente. <Link className="font-bold text-brand-700 underline" to={`${ROUTES.adminBuilder}?productId=${product.id}`}>Administrar opciones en Constructor</Link></p> : <fieldset disabled={disabled || loading || saving || !loaded} className="m-0 grid min-w-0 gap-4 border-0 p-0">
      {!groups.length && <p className="text-sm leading-6 text-ink-muted">{readyStock ? 'Composición fija: se vende lo que indica cada presentación y se descuenta su conexión de Inventario. Para un surtido fijo, conecta cada variedad con su cantidad en la equivalencia manual.' : 'Venta tal como la ofreces. Agrega un grupo únicamente si el cliente puede elegir entre alternativas.'}</p>}
      {groups.map((group, index) => <article key={group.id ?? `new-${index}`} className="grid min-w-0 gap-4 rounded-card border border-line bg-surface-muted/30 p-3 sm:p-4">
        <div className="flex items-center justify-between gap-3"><h4 className="min-w-0 break-words font-bold">{group.name || (group.purpose === 'ASSORTMENT' ? 'Surtido a elección' : 'Elección del cliente')}<span className="ml-2 text-xs font-normal text-ink-muted">{product.variants.find(variant => variant.id === group.variantId)?.name}</span><span className="ml-2 text-xs font-normal text-ink-muted">{group.minSelection === 0 ? 'Opcional' : 'Obligatorio'}</span></h4><Button size="sm" variant="ghost" aria-label={`Quitar grupo ${index + 1}`} onClick={() => setGroups(current => current.filter((_, i) => i !== index))}><Trash2 className="size-4" /></Button></div>
        {group.sourceGroupId && <div className="flex flex-wrap gap-2 text-xs text-ink-muted">{group.options.map((option, i) => <span key={option.sourceOptionId ?? i} className="rounded-field border border-line bg-white px-2 py-1">{option.name}{option.priceDelta ? ` · ${option.chargeAlways ? '+' : 'extra'} S/ ${option.priceDelta.toFixed(2)}` : ' · incluido'}</span>)}</div>}
        <details open={!group.sourceGroupId} className="min-w-0"><summary className="cursor-pointer text-xs font-semibold text-brand-700">Editar opciones y consumos de {group.name || 'este grupo'}</summary><div className="mt-4 grid min-w-0 gap-4">
        <div className="grid gap-4 sm:grid-cols-2"><Input label="Nombre del grupo" value={group.name} maxLength={80} onChange={event => updateGroup(index, { name: event.target.value })} /><Select label="Presentación que usa este grupo" value={group.variantId} onChange={event => { const variant = product.variants.find(row => row.id === Number(event.target.value)); const units = variant?.presentationJson?.unitsPerSale ?? Number(variant?.servingSize ?? 1); updateGroup(index, { variantId: Number(event.target.value), ...(group.purpose === 'ASSORTMENT' ? { minSelection: units, maxSelection: units } : {}) }); }}>{(group.purpose === 'ASSORTMENT' ? packedVariants : product.variants).map(variant => <SelectOption key={variant.id} value={variant.id}>{variant.name}</SelectOption>)}</Select></div>
        {group.purpose === 'ASSORTMENT' ? <p className="rounded-field bg-brand-50 p-3 text-sm text-brand-900">El cliente debe completar exactamente <strong>{group.maxSelection} piezas</strong>. Cada variedad descuenta una pieza terminada; los suplementos se suman al precio de la presentación completa.</p> : <div className="grid gap-4 sm:grid-cols-3"><Input label="Mínimo de elecciones" shrinkLabel type="number" min="0" max="1000" value={group.minSelection} onChange={event => updateGroup(index, { minSelection: Number(event.target.value) })} /><Input label="Máximo de elecciones" shrinkLabel type="number" min="1" max="1000" value={group.maxSelection} onChange={event => updateGroup(index, { maxSelection: Number(event.target.value) })} /><Input label="Elecciones incluidas" shrinkLabel type="number" min="0" max={group.maxSelection} value={group.freeQuantity ?? group.maxSelection} onChange={event => updateGroup(index, { freeQuantity: Number(event.target.value) })} /></div>}
        {group.purpose === 'ASSORTMENT' && (() => { const variant = packedVariants.find(row => row.id === group.variantId); const units = variant?.presentationJson?.unitsPerSale ?? Number(variant?.servingSize ?? 0); return units > 0 && (group.minSelection !== units || group.maxSelection !== units) ? <div role="status" className="grid gap-2 rounded-field bg-amber-50 p-3 text-sm text-amber-900"><p>La presentación ahora contiene {units} piezas. Ajusta el surtido para que coincida.</p><Button size="sm" variant="outline" className="justify-self-start" onClick={() => updateGroup(index, { minSelection: units, maxSelection: units, options: group.options.map(option => ({ ...option, maxPerItem: Math.min(option.maxPerItem, units) })) })}>Usar {units} piezas en el surtido</Button></div> : null; })()}
        {group.options.map((option, optionIndex) => <div key={option.id ?? `new-${optionIndex}`} className="grid min-w-0 gap-4 rounded-field border border-line bg-white p-3 sm:grid-cols-2">
          <Input label={`Opción ${optionIndex + 1}`} value={option.name} maxLength={80} onChange={event => updateOption(index, optionIndex, { name: event.target.value })} />
          <Input label="Suplemento por elección (S/)" shrinkLabel type="number" min="0" step="0.01" value={option.priceDelta} onChange={event => updateOption(index, optionIndex, { priceDelta: Number(event.target.value) })} />
          <Select label="Artículo que se descuenta" value={option.inventoryItemId ?? ''} onChange={event => { const item = config.inventoryItems.find(row => row.id === Number(event.target.value)); updateOption(index, optionIndex, { inventoryItemId: item?.id ?? null, consumptionQuantity: item ? group.purpose === 'ASSORTMENT' ? 1 : option.consumptionQuantity || 1 : 0, name: option.name || item?.name || '' }); }}><SelectOption value="">Sin consumo de inventario</SelectOption>{config.inventoryItems.filter(item => group.purpose !== 'ASSORTMENT' || item.itemType === 'FINISHED_PRODUCT').map(item => <SelectOption key={item.id} value={item.id}>{item.name} · {item.unit}</SelectOption>)}</Select>
          <Input label="Máximo de esta variedad" shrinkLabel type="number" min="1" max="1000" value={option.maxPerItem} onChange={event => updateOption(index, optionIndex, { maxPerItem: Number(event.target.value) })} />
          {group.purpose !== 'ASSORTMENT' && option.inventoryItemId && <Input label={`Consumo por elección (${config.inventoryItems.find(item => item.id === option.inventoryItemId)?.unit ?? 'unidad'})`} hint="Se suma a la receta base; registra aquí solo el consumo de esta elección." shrinkLabel type="number" min="0.01" step="0.01" value={option.consumptionQuantity} onChange={event => updateOption(index, optionIndex, { consumptionQuantity: Number(event.target.value) })} />}
          {cakeByOrder && <Checkbox label="Ajustar consumo y suplemento según las porciones personalizadas" checked={Boolean(option.cakeScaleWithServings)} onChange={event => updateOption(index, optionIndex, { cakeScaleWithServings: event.target.checked })} />}
          {group.purpose !== 'ASSORTMENT' && <Checkbox label="Cobrar el suplemento aunque la elección esté incluida" checked={option.chargeAlways ?? true} onChange={event => updateOption(index, optionIndex, { chargeAlways: event.target.checked })} />}
          <Button size="sm" variant="ghost" className="justify-self-start" onClick={() => updateGroup(index, { options: group.options.filter((_, i) => i !== optionIndex) })}>Quitar opción</Button>
        </div>)}
        <Button size="sm" variant="outline" className="justify-self-start" leftIcon={<Plus className="size-4" />} onClick={() => updateGroup(index, { options: [...group.options, { ...emptyOption(), maxPerItem: group.purpose === 'ASSORTMENT' ? group.maxSelection : 1, consumptionQuantity: group.purpose === 'ASSORTMENT' ? 1 : 0 }] })}>Agregar opción</Button>
        </div></details>
      </article>)}
      <div className="flex flex-wrap gap-2"><Button size="sm" variant="outline" disabled={readyStock && !packedVariants.length || !product.variants.length} leftIcon={<Plus className="size-4" />} onClick={() => {
        const variant = readyStock ? packedVariants[0] : product.variants[0];
        if (!variant) return;
        const units = variant.presentationJson?.unitsPerSale ?? Number(variant.servingSize ?? 1);
        setGroups(current => [...current, { variantId: variant.id, name: readyStock ? 'Elige las variedades de tu surtido' : cakeByOrder ? 'Relleno' : 'Elige tu sabor', purpose: readyStock ? 'ASSORTMENT' : 'OPTION', minSelection: readyStock ? units : cakeByOrder ? 0 : 1, maxSelection: readyStock ? units : 1, options: [{ ...emptyOption(), maxPerItem: readyStock ? units : 1, consumptionQuantity: readyStock ? 1 : 0 }] }]);
      }}>{readyStock ? 'Ofrecer surtido a elección' : 'Agregar grupo de opciones'}</Button>
      {cakeByOrder && <Button size="sm" variant="outline" disabled={!nextCakeTemplate} leftIcon={<Plus className="size-4" />} onClick={() => {
        const variant = nextCakeTemplate;
        if (!variant) return;
        setGroups(current => [...current, ...([
          { name: 'Relleno', minSelection: 0, maxSelection: 1, cakeScaleWithServings: true },
          { name: 'Adicionales', minSelection: 0, maxSelection: 3, cakeScaleWithServings: false },
        ]).filter(template => !current.some(group => group.variantId === variant.id && group.name === template.name)).map(template => ({
          variantId: variant.id, name: template.name, purpose: 'OPTION' as const, minSelection: template.minSelection, maxSelection: template.maxSelection,
          options: [{ ...emptyOption(), cakeScaleWithServings: template.cakeScaleWithServings }],
        }))]);
      }}>Agregar rellenos y adicionales</Button>}
      </div>
      {cakeByOrder && <p className="text-xs leading-5 text-ink-muted">{nextCakeTemplate && <>El acceso rápido preparará los grupos para «{nextCakeTemplate.name}». Repite para los otros tamaños. </>}Cada grupo corresponde a la presentación elegida. Completa sus alternativas reales, suplementos y consumos. Los rellenos pueden escalar con las porciones; las velas u otros extras por unidad conservan su cantidad.</p>}
      {readyStock && !packedVariants.length && <p className="text-xs text-ink-muted">Para ofrecer un surtido, guarda primero una presentación de Caja o Pack con su cantidad de piezas.</p>}
    </fieldset>}
    {dirty && <div className="mt-4 flex flex-wrap gap-2"><Button size="sm" variant="ghost" disabled={saving} onClick={() => { setGroups(config.groups); setDetails(config.customerDetailsJson ?? product.customerDetailsJson ?? null); setDefaultsPending(false); setDefaultsDismissed(true); }}>Descartar opciones</Button><Button size="sm" disabled={disabled || loading || defaultsLoading || !loaded} isLoading={saving} onClick={() => void save()}>Guardar opciones del cliente</Button></div>}
  </FormSection>;
}
