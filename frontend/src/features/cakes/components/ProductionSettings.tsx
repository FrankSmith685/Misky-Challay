import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  CalendarClock, CheckCircle2, ChevronDown, Clock3, Copy, ExternalLink, Flame,
  Layers3, PackageCheck, Palette, RotateCcw, Save, Settings2, ShieldCheck, Snowflake, Sparkles,
} from 'lucide-react';
import { EmptyState } from '@components/common/EmptyState';
import { LoadError } from '@components/common/LoadError';
import { TableLoader } from '@components/common/PageLoader';
import { Badge } from '@components/ui/Badge';
import { Button } from '@components/ui/Button';
import { Checkbox } from '@components/ui/Checkbox';
import { Input } from '@components/ui/Input';
import { Select, SelectOption } from '@components/ui/Select';
import { ROUTES } from '@constants/routes';
import { cn } from '@lib/cn';
import { getApiErrorMessage } from '@services/api/client';
import { cakesApi, type CakeConfiguration, type Effort, type PreparationEditorState, type Station } from '../cakes.service';
import { DEFAULT_STAGES, profileFor } from '@features/catalog/productProfiles';

const stages: Array<{ id: Station; name: string; detail: string; Icon: typeof Flame }> = [
  { id: 'DESIGN', name: 'Diseño', detail: 'Referencias y preparación del diseño.', Icon: Palette },
  { id: 'BAKING', name: 'Horneado', detail: 'Cocción de masas y bases del producto.', Icon: Flame },
  { id: 'COOLING', name: 'Enfriado', detail: 'Reposo antes de rellenar o decorar.', Icon: Snowflake },
  { id: 'FILLING', name: 'Relleno', detail: 'Armado, relleno y nivelado.', Icon: Layers3 },
  { id: 'DECORATING', name: 'Decoración', detail: 'Cobertura, detalles y acabados.', Icon: Sparkles },
  { id: 'QA', name: 'Calidad', detail: 'Revisión final y empaque.', Icon: ShieldCheck },
  { id: 'DISPATCH', name: 'Despacho', detail: 'Preparación para entregar el pedido.', Icon: PackageCheck },
];

const validValue = (value: number, max: number) => Number.isInteger(value) && value >= 0 && value <= max;
const validEffort = (effort: Effort, max = 1440) => stages.every(({ id }) => validValue(effort[id] ?? 0, max));
const sameEffort = (a: Effort, b: Effort) => stages.every(({ id }) => (a[id] ?? 0) === (b[id] ?? 0));
const hasEffort = (effort: Effort) => stages.some(({ id }) => (effort[id] ?? 0) > 0);
const totalMinutes = (effort: Effort) => stages.reduce((total, { id }) => total + (effort[id] ?? 0), 0);
const duration = (minutes: number) => !Number.isFinite(minutes) ? '—' : minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h${minutes % 60 ? ` ${minutes % 60} min` : ''}`;
const preparationStart = (offsets: Effort) => {
  if (!validEffort(offsets, 30)) return '—';
  const days = Math.max(0, ...Object.values(offsets));
  return days ? `${days} ${days === 1 ? 'día antes' : 'días antes'}` : 'Día de entrega';
};
const sameProfile = (a: CakeConfiguration['profile'], b: CakeConfiguration['profile']) => a.saleMode === b.saleMode
  && a.isActive === b.isActive && a.minLeadHours === b.minLeadHours
  && JSON.stringify(a.enabledStationsJson ?? null) === JSON.stringify(b.enabledStationsJson ?? null)
  && sameEffort(a.baseEffortJson, b.baseEffortJson) && sameEffort(a.stationOffsetsJson, b.stationOffsetsJson);

/** En el plan base, los minutos y el día de una etapa se editan juntos. */
const StageFields = ({ value, offsets, context, disabled, enabled, onChange, onOffsetsChange }: {
  value: Effort;
  offsets?: Effort;
  context: string;
  disabled: boolean;
  enabled?: Station[];
  onChange: (next: Effort) => void;
  onOffsetsChange?: (next: Effort) => void;
}) => <div className="flex min-w-0 flex-wrap gap-3">
  {stages.filter(({ id }) => !enabled || enabled.includes(id) || (value[id] ?? 0) > 0).map(({ id, name, detail, Icon }) => {
    const minutes = value[id] ?? 0;
    const days = offsets?.[id] ?? 0;
    const active = minutes > 0;
    return <div key={id} role="group" aria-label={`${name} · ${context}`} className={cn('flex min-w-0 flex-[1_1_14.5rem] flex-col rounded-card border p-3 transition-colors focus-within:border-brand-400', active ? 'border-brand-200 bg-brand-50/40' : 'border-line bg-surface-muted/35')}>
      <div className="mb-4 flex min-w-0 items-start gap-2.5">
        <span className={cn('grid size-8 shrink-0 place-items-center rounded-field', active ? 'bg-brand-100 text-brand-800' : 'bg-surface-muted text-ink-muted')}><Icon className="size-4" aria-hidden="true" /></span>
        <div className="min-w-0"><p className="text-sm font-bold text-ink">{name}</p>{offsets && <p className="mt-0.5 min-h-8 text-xs leading-4 text-ink-muted">{detail}</p>}</div>
      </div>
      <div className={cn('mt-auto grid min-w-0 gap-2.5', offsets && 'grid-cols-2')}>
        <Input className="min-w-0" label="Minutos" aria-label={`${name} · ${context} · minutos`} shrinkLabel type="number" min="0" max="1440" step="1" value={minutes} disabled={disabled}
          error={validValue(minutes, 1440) ? undefined : 'De 0 a 1440, sin decimales.'} onChange={event => onChange({ ...value, [id]: Number(event.target.value) })} />
        {offsets && onOffsetsChange && <Input className="min-w-0" label="Días antes" aria-label={`${name} · días antes`} shrinkLabel type="number" min="0" max="30" step="1" value={days} disabled={disabled}
          error={validValue(days, 30) ? undefined : 'De 0 a 30, sin decimales.'} onChange={event => onOffsetsChange({ ...offsets, [id]: Number(event.target.value) })} />}
      </div>
    </div>;
  })}
  {offsets && <aside aria-label="Resumen del plan" className="flex min-w-0 flex-[1_1_14.5rem] flex-col justify-between gap-3 rounded-card border border-brand-200 bg-brand-50 p-3">
    <div className="flex items-center gap-2 text-brand-800"><Clock3 className="size-4 shrink-0" aria-hidden="true" /><p className="text-sm font-bold">Resumen del plan</p></div>
    <div><p className="text-xs text-ink-muted">Trabajo base por presentación</p><p className="mt-1 text-2xl font-black leading-none tracking-tight text-brand-900">{validEffort(value) ? duration(totalMinutes(value)) : '—'}</p></div>
    <dl className="grid grid-cols-2 gap-3 border-t border-brand-200 pt-2">
      <div><dt className="text-xs text-ink-muted">Etapas con tiempo</dt><dd className="mt-0.5 text-sm font-bold text-ink">{stages.filter(({ id }) => (value[id] ?? 0) > 0).length} / {stages.length}</dd></div>
      <div><dt className="text-xs text-ink-muted">Primera etapa</dt><dd className="mt-0.5 text-sm font-bold text-ink">{preparationStart(offsets)}</dd></div>
    </dl>
  </aside>}
</div>;

const SaveRow = ({ dirty, busy, saving, label, disabled, onSave, onDiscard }: {
  dirty: boolean; busy: boolean; saving: boolean; label: string; disabled?: boolean; onSave: () => void; onDiscard: () => void;
}) => <div className="flex min-w-0 flex-col gap-3 border-t border-line pt-4 sm:flex-row sm:items-center sm:justify-between">
  <p className={cn('flex items-center gap-2 text-xs font-semibold', dirty ? 'text-amber-800' : 'text-ink-muted')}>
    {dirty ? <span className="size-2 shrink-0 rounded-full bg-amber-500" /> : <CheckCircle2 className="size-4 shrink-0 text-brand-700" aria-hidden="true" />}
    {dirty ? 'Cambios sin guardar en este bloque' : 'Sin cambios pendientes en este bloque'}
  </p>
  <div className="flex min-w-0 flex-col gap-2 sm:flex-row">
    {dirty && <Button variant="ghost" disabled={busy} leftIcon={<RotateCcw className="size-4" />} onClick={onDiscard}>Descartar</Button>}
    <Button disabled={!dirty || busy || disabled} isLoading={saving} leftIcon={<Save className="size-4" />} onClick={onSave} sx={{ whiteSpace: 'normal', textAlign: 'center' }}>{label}</Button>
  </div>
</div>;

export const ProductionSettings = ({ selectedProductId, embedded = false, disabled = false, refreshKey = '', onStateChange, onSaved, saveRef }: {
  saveRef?: { current: (() => Promise<boolean>) | null };
  selectedProductId: number;
  embedded?: boolean;
  disabled?: boolean;
  refreshKey?: string;
  onStateChange?: (state: PreparationEditorState) => void;
  onSaved?: () => void | Promise<void>;
}) => {
  const [rows, setRows] = useState<CakeConfiguration[]>([]);
  const [savedRows, setSavedRows] = useState<CakeConfiguration[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const saving = useRef(false);
  const requestId = useRef(0);
  const busy = savingKey !== null || disabled;
  const savedRowsRef = useRef(savedRows);
  savedRowsRef.current = savedRows;
  const load = useCallback(async () => {
    const request = ++requestId.current;
    setLoading(true); setLoadError('');
    try {
      const data = await cakesApi.configuration();
      if (request !== requestId.current) return;
      const previous = savedRowsRef.current;
      setRows(current => data.map(incoming => {
        const local = current.find(entry => entry.product.id === incoming.product.id);
        const base = previous.find(entry => entry.product.id === incoming.product.id);
        if (!local || !base) return incoming;
        return { ...incoming,
          profile: sameProfile(local.profile, base.profile) ? incoming.profile : local.profile,
          variants: incoming.variants.map(variant => {
            const mine = local.variants.find(entry => entry.id === variant.id);
            const old = base.variants.find(entry => entry.id === variant.id);
            return mine && old && !sameEffort(mine.productionMinutesJson, old.productionMinutesJson) ? { ...variant, productionMinutesJson: mine.productionMinutesJson } : variant;
          }),
          options: incoming.options.map(option => {
            const mine = local.options.find(entry => entry.id === option.id);
            const old = base.options.find(entry => entry.id === option.id);
            return mine && old && !sameEffort(mine.productionMinutesJson, old.productionMinutesJson) ? { ...option, productionMinutesJson: mine.productionMinutesJson } : option;
          }),
        };
      }));
      setSavedRows(data);
    } catch (cause) { if (request === requestId.current) setLoadError(getApiErrorMessage(cause)); }
    finally { if (request === requestId.current) setLoading(false); }
  }, []);
  useEffect(() => { void load(); return () => { requestId.current++; }; }, [load, refreshKey]);
  useEffect(() => { setError(''); setNotice(''); }, [selectedProductId]);
  const row = rows.find(entry => entry.product.id === selectedProductId);
  const saved = savedRows.find(entry => entry.product.id === selectedProductId);
  const anyDirty = Boolean(row && saved && (!sameProfile(row.profile, saved.profile)
    || row.variants.some(variant => !sameEffort(variant.productionMinutesJson, saved.variants.find(entry => entry.id === variant.id)?.productionMinutesJson ?? {}))
    || row.options.some(option => !sameEffort(option.productionMinutesJson, saved.options.find(entry => entry.id === option.id)?.productionMinutesJson ?? {}))));
  const readyForSale = Boolean(saved?.profile.isActive && (saved.product.preparationMode === 'READY_STOCK' || hasEffort(saved.profile.baseEffortJson)));
  useEffect(() => {
    onStateChange?.({ dirty: anyDirty, busy: loading || savingKey !== null, ready: !loading && !loadError && readyForSale });
  }, [anyDirty, loading, savingKey, loadError, readyForSale, onStateChange]);

  const update = (change: (row: CakeConfiguration) => CakeConfiguration) => {
    setRows(current => current.map(row => row.product.id === selectedProductId ? change(row) : row));
    setError(''); setNotice('');
  };
  const updateOption = (id: number, effort: Effort) => {
    setRows(current => current.map(row => ({ ...row, options: row.options.map(option => option.id === id ? { ...option, productionMinutesJson: effort } : option) })));
    setError(''); setNotice('');
  };
  const save = async (key: string, operation: () => Promise<unknown>, commit: () => void, text: string) => {
    if (saving.current) return false;
    saving.current = true; setSavingKey(key); setError(''); setNotice('');
    try { await operation(); commit(); setNotice(text); await onSaved?.(); return true; }
    catch (cause) { setError(getApiErrorMessage(cause)); return false; }
    finally { saving.current = false; setSavingKey(null); }
  };

  if (saveRef) saveRef.current = null;
  if (loading) return <TableLoader message="Cargando tiempos y reglas..." label="Cargando tiempos y reglas" />;
  if (loadError) return <LoadError title="No pudimos cargar los tiempos y reglas" message={loadError} onRetry={() => void load()} />;
  if (!row || !saved) return <EmptyState icon={Settings2} title="Producto no disponible" description="Vuelve a elegir un producto para configurar su preparación." />;

  const ready = row.product.preparationMode === 'READY_STOCK';
  const dirty = !sameProfile(row.profile, saved.profile);
  const stageOffsets = stages
    .filter(({ id }) => (row.profile.baseEffortJson[id] ?? 0) > 0)
    .map(({ id }) => row.profile.stationOffsetsJson[id] ?? 0);
  const firstDay = Math.max(0, ...stageOffsets);
  const requiredLead = firstDay * 24;
  const validLead = validValue(row.profile.minLeadHours, 720);
  const validOffsets = validEffort(row.profile.stationOffsetsJson, 30);
  const leadTooShort = !ready && validLead && validOffsets && row.profile.minLeadHours < requiredLead;
  const validProfile = ready || (validLead && !leadTooShort && validEffort(row.profile.baseEffortJson) && validOffsets);
  const stageCount = stages.filter(({ id }) => (row.profile.baseEffortJson[id] ?? 0) > 0).length;
  const enabledStages = stages.filter(({ id }) => (row.profile.enabledStationsJson ?? DEFAULT_STAGES[profileFor(row.product)]).includes(id)
    || (row.profile.baseEffortJson[id] ?? 0) > 0 || (row.profile.stationOffsetsJson[id] ?? 0) > 0).map(({ id }) => id);
  const profileKey = `profile:${row.product.id}`;
  const saveProfile = async () => {
    if (!validProfile) return false;
    const snapshot = { ...row.profile, enabledStationsJson: enabledStages, minLeadHours: ready ? 0 : row.profile.minLeadHours };
    return save(profileKey, () => cakesApi.updateProfile(row.product.id, snapshot), () => {
      setSavedRows(current => current.map(entry => entry.product.id === row.product.id ? { ...entry, profile: snapshot } : entry));
      setRows(current => current.map(entry => entry.product.id === row.product.id ? { ...entry, profile: { ...entry.profile, enabledStationsJson: snapshot.enabledStationsJson, minLeadHours: snapshot.minLeadHours } } : entry));
    }, 'Reglas de preparación guardadas');
  };

  if (saveRef) saveRef.current = async () => {
    if (busy || !validProfile) { setError('Revisa la anticipación, los minutos y los días de preparación.'); return false; }
    if (dirty && !await saveProfile()) return false;
    for (const variant of row.variants) {
      const effort = variant.productionMinutesJson ?? {};
      if (!sameEffort(effort, saved.variants.find(item => item.id === variant.id)?.productionMinutesJson ?? {})) {
        if (!validEffort(effort) || !await save('variant:' + variant.id, () => cakesApi.updateVariantEffort(variant.id, effort), () => setSavedRows(current => current.map(entry => ({ ...entry, variants: entry.variants.map(item => item.id === variant.id ? { ...item, productionMinutesJson: effort } : item) }))), 'Tiempos guardados')) return false;
      }
    }
    for (const option of row.options) {
      const effort = option.productionMinutesJson ?? {};
      if (!sameEffort(effort, saved.options.find(item => item.id === option.id)?.productionMinutesJson ?? {})) {
        if (!validEffort(effort) || !await save('option:' + option.id, () => cakesApi.updateOptionEffort(option.id, effort), () => setSavedRows(current => current.map(entry => ({ ...entry, options: entry.options.map(item => item.id === option.id ? { ...item, productionMinutesJson: effort } : item) }))), 'Tiempos guardados')) return false;
      }
    }
    if (!row.profile.isActive || !ready && !hasEffort(row.profile.baseEffortJson)) { setError('Habilita las reglas e indica minutos en las etapas que utiliza este producto.'); return false; }
    return true;
  };

  return <section className="min-w-0 space-y-4" aria-label="Configuración de tiempos y reglas">
    <div className={embedded ? 'hidden' : 'flex min-w-0 flex-col gap-3 sm:flex-row sm:items-end sm:justify-between'}>
      <div className="min-w-0"><h2 className="text-xl font-black text-ink">Preparación, opciones y plazos</h2><p className="mt-1 text-sm leading-6 text-ink-muted">Organiza la preparación por etapas. Cada bloque tiene su propio guardado.</p></div>
      {!embedded && <div className="flex flex-wrap gap-2">
        <Button component={Link} to={`${ROUTES.adminCatalog}?producto=${row.product.id}`} size="sm" variant="outline" leftIcon={<ExternalLink className="size-4" />}>Catálogo</Button>
        {!ready && <Button component={Link} to={`${ROUTES.adminBuilder}?productId=${row.product.id}`} size="sm" variant="outline" leftIcon={<Settings2 className="size-4" />}>Constructor</Button>}
      </div>}
    </div>
    {error && <p role="alert" className="rounded-card border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</p>}
    {notice && <p role="status" className="flex items-center gap-2 rounded-card border border-brand-200 bg-brand-50 p-3 text-sm text-brand-800"><CheckCircle2 className="size-4 shrink-0" />{notice}</p>}

    <article aria-label="Reglas y plan base" className="min-w-0 overflow-hidden rounded-card border border-line bg-white shadow-e1">
      <div className={embedded ? 'hidden' : 'flex min-w-0 flex-wrap items-start justify-between gap-3 border-b border-line bg-gradient-to-r from-brand-50/80 to-white p-4 sm:p-5'}>
        <div className="flex min-w-0 items-start gap-3"><span className="grid size-10 shrink-0 place-items-center rounded-card bg-brand-700 text-white"><CalendarClock className="size-5" /></span><div className="min-w-0"><p className="text-xs font-bold uppercase tracking-wide text-brand-700">Plan de preparación</p><h3 className="mt-1 break-words text-lg font-black text-ink">{row.product.name}</h3><p className="mt-1 text-xs text-ink-muted">{ready ? 'Ya preparado · venta según existencias' : 'Por encargo · planificación por insumos y capacidad'}</p></div></div>
        <Badge variant={dirty ? 'warning' : row.profile.isActive ? 'success' : 'neutral'}>{dirty ? 'Sin guardar' : row.profile.isActive ? 'Reglas habilitadas' : 'Reglas deshabilitadas'}</Badge>
      </div>
      <div className="space-y-4 p-3 sm:p-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div><h4 className="text-sm font-bold text-ink">Cómo se ofrece y cuándo se prepara</h4><p className="mt-1 text-xs leading-5 text-ink-muted">Estas reglas se comparten entre sucursales. La capacidad se planifica en cada sede.</p></div>
          <Checkbox label="Habilitar reglas de preparación" checked={row.profile.isActive} disabled={busy} onChange={event => update(old => ({ ...old, profile: { ...old.profile, isActive: event.target.checked } }))} />
        </div>
        <div className="grid min-w-0 gap-4 sm:grid-cols-2">
          <Select label="Personalización permitida" value={row.profile.saleMode} disabled={busy || ready} onChange={event => update(old => ({ ...old, profile: { ...old.profile, saleMode: event.target.value as CakeConfiguration['profile']['saleMode'] } }))}
            hint={ready ? 'La venta usa el producto tal como está preparado.' : row.profile.saleMode === 'STANDARD' ? 'El cliente compra la presentación tal como la ofreces.' : row.profile.saleMode === 'SEMI_CUSTOM' ? 'El cliente elige entre las opciones configuradas para este producto.' : 'Cada solicitud necesita una propuesta aprobada antes de pagar.'}>
            <SelectOption value="STANDARD">Sin personalización</SelectOption><SelectOption value="SEMI_CUSTOM" disabled={ready}>Opciones configuradas</SelectOption><SelectOption value="ADVANCED" disabled={ready || row.product.family !== 'CAKE'}>Diseño por cotización</SelectOption>
          </Select>
          {!ready && <Input label="Anticipación mínima (horas)" shrinkLabel type="number" min="0" max="720" step="1" endAdornment="h" value={row.profile.minLeadHours} disabled={busy}
            error={!validLead ? 'Usa de 0 a 720 horas, sin decimales.' : leadTooShort ? `Necesitas al menos ${requiredLead} h para el plan de etapas.` : undefined}
            hint="Plazo mínimo entre el pedido y la entrega." onChange={event => update(old => ({ ...old, profile: { ...old.profile, minLeadHours: Number(event.target.value) } }))} />}
        </div>
        {ready ? <div className="flex items-start gap-3 rounded-card border border-brand-100 bg-brand-50/50 p-4 text-sm leading-6 text-ink-muted"><PackageCheck className="mt-0.5 size-5 shrink-0 text-brand-700" /><p>El producto ya está elaborado. El pedido reserva las existencias de producto terminado conectadas en <strong className="text-ink">Existencias para venta</strong>. La entrega depende del horario de la sucursal, el despacho y el traslado.</p></div> : <>
          <div className="border-t border-line pt-4"><h4 className="font-bold text-ink">Minutos base por presentación</h4><p className="mt-1 text-xs leading-5 text-ink-muted">Indica el trabajo de cada etapa y cuántos días antes de la entrega se realiza. <strong>0 días = día de entrega.</strong> La suma representa carga de trabajo, no el plazo de entrega.</p></div>
          {!stageCount && <p role="status" className="rounded-card border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">Antes de publicar, indica minutos en al menos una etapa. Deja en 0 las etapas que no uses.</p>}
          <details className="rounded-field border border-line bg-surface-muted/40 p-3"><summary className="cursor-pointer text-sm font-bold text-brand-800">Elegir etapas de preparación</summary><p className="mt-2 text-xs text-ink-muted">Se sugieren las etapas de este tipo de producto. Desmarcar una etapa elimina sus minutos y días del plan base.</p><div className="mt-2 grid gap-x-4 sm:grid-cols-2 lg:grid-cols-3">{stages.map(({ id, name }) => <Checkbox key={id} label={name} checked={enabledStages.includes(id)} disabled={busy || enabledStages.length === 1 && enabledStages.includes(id)} onChange={event => update(old => ({ ...old, profile: { ...old.profile, enabledStationsJson: event.target.checked ? [...enabledStages, id] : enabledStages.filter(stage => stage !== id), baseEffortJson: event.target.checked ? old.profile.baseEffortJson : { ...old.profile.baseEffortJson, [id]: 0 }, stationOffsetsJson: event.target.checked ? old.profile.stationOffsetsJson : { ...old.profile.stationOffsetsJson, [id]: 0 } } }))} />)}</div></details>
          <StageFields context="plan base" value={row.profile.baseEffortJson} offsets={row.profile.stationOffsetsJson} disabled={busy} enabled={enabledStages}
            onChange={value => update(old => ({ ...old, profile: { ...old.profile, baseEffortJson: value } }))}
            onOffsetsChange={value => update(old => ({ ...old, profile: { ...old.profile, stationOffsetsJson: value } }))} />
          {leadTooShort && <div className="flex flex-col gap-3 rounded-card border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900 sm:flex-row sm:items-center sm:justify-between"><p>La primera etapa está {firstDay} {firstDay === 1 ? 'día' : 'días'} antes de la entrega. Ajusta la anticipación para cubrir ese inicio.</p><Button variant="outline" size="sm" disabled={busy} onClick={() => update(old => ({ ...old, profile: { ...old.profile, minLeadHours: requiredLead } }))}>Usar {requiredLead} h</Button></div>}
        </>}
        <SaveRow dirty={dirty} busy={busy} saving={savingKey === profileKey} disabled={!validProfile} label="Guardar reglas de preparación" onSave={saveProfile} onDiscard={() => update(old => ({ ...old, profile: saved.profile }))} />
      </div>
    </article>

    {!ready && <section className="min-w-0 space-y-3" aria-label="Tiempos por presentación">
      <div><p className="text-xs font-bold uppercase tracking-wide text-brand-700">Ajustes por tamaño o presentación</p><h3 className="mt-1 text-lg font-black text-ink">Tiempos por presentación</h3><p className="mt-1 text-sm leading-6 text-ink-muted">Si una presentación tiene algún minuto propio, se usan todos sus tiempos en lugar de la base. Las etapas que queden en 0 ocuparán 0 minutos.</p></div>
      {row.variants.map(variant => {
        const effort = variant.productionMinutesJson ?? {};
        const original = saved.variants.find(entry => entry.id === variant.id)?.productionMinutesJson ?? {};
        const changed = !sameEffort(effort, original);
        const own = hasEffort(effort);
        const key = `variant:${variant.id}`;
        return <details key={variant.id} aria-label={`Presentación ${variant.name}`} className="group min-w-0 overflow-hidden rounded-card border border-line bg-white shadow-e1">
          <summary className="flex min-h-16 cursor-pointer list-none items-center gap-3 p-4 [&::-webkit-details-marker]:hidden">
            <span className="grid size-9 shrink-0 place-items-center rounded-card bg-brand-50 text-brand-700"><Layers3 className="size-4" /></span>
            <span className="min-w-0 flex-1"><span className="block break-words text-sm font-bold text-ink">{variant.name}</span><span className="mt-0.5 block text-xs text-ink-muted">{own ? `Tiempos propios · ${duration(totalMinutes(effort))} por presentación` : `Usa la base · ${duration(totalMinutes(row.profile.baseEffortJson))} por presentación`}{!variant.isActive ? ' · Inactiva' : ''}</span></span>
            {changed && <Badge variant="warning" className="shrink-0">Sin guardar</Badge>}<ChevronDown className="size-4 shrink-0 text-ink-muted transition-transform group-open:rotate-180" />
          </summary>
          <div className="space-y-4 border-t border-line p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-xs leading-5 text-ink-muted">Todas las etapas en 0 hacen que esta presentación use los tiempos base.</p><div className="flex flex-wrap gap-2"><Button size="sm" variant="outline" disabled={busy || !hasEffort(row.profile.baseEffortJson)} leftIcon={<Copy className="size-4" />} onClick={() => update(old => ({ ...old, variants: old.variants.map(entry => entry.id === variant.id ? { ...entry, productionMinutesJson: { ...row.profile.baseEffortJson } } : entry) }))}>Copiar la base</Button><Button size="sm" variant="ghost" disabled={busy || !own} onClick={() => update(old => ({ ...old, variants: old.variants.map(entry => entry.id === variant.id ? { ...entry, productionMinutesJson: {} } : entry) }))}>Usar tiempos base</Button></div></div>
            <StageFields context={variant.name} value={effort} disabled={busy} enabled={enabledStages} onChange={value => update(old => ({ ...old, variants: old.variants.map(entry => entry.id === variant.id ? { ...entry, productionMinutesJson: value } : entry) }))} />
            <SaveRow dirty={changed} busy={busy} saving={savingKey === key} disabled={!validEffort(effort)} label={`Guardar tiempos de ${variant.name}`} onDiscard={() => update(old => ({ ...old, variants: old.variants.map(entry => entry.id === variant.id ? { ...entry, productionMinutesJson: original } : entry) }))}
              onSave={() => void save(key, () => cakesApi.updateVariantEffort(variant.id, effort), () => setSavedRows(current => current.map(entry => ({ ...entry, variants: entry.variants.map(item => item.id === variant.id ? { ...item, productionMinutesJson: effort } : item) }))), `Tiempos de ${variant.name} guardados`)} />
          </div>
        </details>;
      })}
      {!row.variants.length && <p className="rounded-card border border-line bg-white p-4 text-sm text-ink-muted">Agrega una presentación en Catálogo para definir sus tiempos propios.</p>}
    </section>}

    {!ready && row.options.length > 0 && <section className="min-w-0 space-y-3" aria-label="Tiempo adicional por opción">
      <div><p className="text-xs font-bold uppercase tracking-wide text-brand-700">Personalización</p><h3 className="mt-1 text-lg font-black text-ink">Tiempo adicional por opción</h3><p className="mt-1 text-sm leading-6 text-ink-muted">Estos minutos se suman cuando se elige la opción. Si la opción se comparte con otros productos, sus tiempos se aplican también allí.</p></div>
      {row.options.map(option => {
        const effort = option.productionMinutesJson ?? {};
        const original = saved.options.find(entry => entry.id === option.id)?.productionMinutesJson ?? {};
        const changed = !sameEffort(effort, original);
        const key = `option:${option.id}`;
        return <details key={option.id} aria-label={`Opción ${option.name}`} className="group min-w-0 overflow-hidden rounded-card border border-line bg-white shadow-e1">
          <summary className="flex min-h-16 cursor-pointer list-none items-center gap-3 p-4 [&::-webkit-details-marker]:hidden"><span className="grid size-9 shrink-0 place-items-center rounded-card bg-brand-50 text-brand-700"><Sparkles className="size-4" /></span><span className="min-w-0 flex-1"><span className="block break-words text-sm font-bold text-ink">{option.name}</span><span className="mt-0.5 block text-xs text-ink-muted">{hasEffort(effort) ? `+ ${duration(totalMinutes(effort))} de trabajo adicional` : 'Sin tiempo adicional'}</span></span>{changed && <Badge variant="warning" className="shrink-0">Sin guardar</Badge>}<ChevronDown className="size-4 shrink-0 text-ink-muted transition-transform group-open:rotate-180" /></summary>
          <div className="space-y-4 border-t border-line p-4 sm:p-5">
            <StageFields context={option.name} value={effort} disabled={busy} onChange={value => updateOption(option.id, value)} />
            <SaveRow dirty={changed} busy={busy} saving={savingKey === key} disabled={!validEffort(effort)} label={`Guardar tiempos de ${option.name}`} onDiscard={() => updateOption(option.id, original)}
              onSave={() => void save(key, () => cakesApi.updateOptionEffort(option.id, effort), () => setSavedRows(current => current.map(entry => ({ ...entry, options: entry.options.map(item => item.id === option.id ? { ...item, productionMinutesJson: effort } : item) }))), `Tiempos de ${option.name} guardados`)} />
          </div>
        </details>;
      })}
    </section>}
  </section>;
};
