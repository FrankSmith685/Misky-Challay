import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, Building2, ChartNoAxesColumn, ChevronDown, Copy, ExternalLink, Eye, Palette, Plus, SlidersHorizontal, Trash2 } from 'lucide-react';
import toast from '@components/mui/MuiToast';
import { EmptyState } from '@components/common/EmptyState';
import { LoadError } from '@components/common/LoadError';
import { AdminPageHeader } from '@features/admin/components/AdminPageHeader';
import { Badge } from '@components/ui/Badge';
import { Button } from '@components/ui/Button';
import { Input } from '@components/ui/Input';
import { Textarea } from '@components/ui/Textarea';
import { Select, SelectOption } from '@components/ui/Select';
import { Checkbox } from '@components/ui/Checkbox';
import { Modal } from '@components/ui/Modal';
import { FormGrid, FormStack, FormSection } from '@components/ui/FormSection';
import { ListToolbar, ListToolbarSelect } from '@components/ui/ListToolbar';
import { ProductMedia } from '@components/ui/ProductMedia';
import { ResponsiveSectionNav } from '@components/ui/ResponsiveSectionNav';
import { Tooltip } from '@components/ui/Tooltip';
import { useConfirm } from '@components/ui/ConfirmDialog';
import { MediaPicker } from '@features/admin/components/MediaPicker';
import { builderApi } from '@features/builder/services/builder.service';
import type { BuilderConfig } from '@features/builder/types';
import { usePermissions } from '@hooks/usePermissions';
import { PERM } from '@constants/permissions';
import { ROUTES } from '@constants/routes';
import { cn } from '@lib/cn';
import { getApiErrorMessage } from '@services/api/client';
import { formatCurrency } from '@lib/format';
import { cakesApi, type CakeConfiguration, type RecipeInventoryItem } from '../cakes.service';
import { cakeThemesApi, type AdminCakeTheme, type CakeThemeDraft, type CakeThemeRule, type ThemeHealth } from '../cakeThemes.service';

const empty = (productId = 0, lead = 24): CakeThemeDraft => ({ productId, name: '', theme: '', description: '', imageUrlsJson: [''], saleMode: 'CONFIGURED', minLeadHours: lead, minServings: 1, maxServings: 500, variantRulesJson: [], isActive: false, sortOrder: 0 });
const designLinks = [
  { value: 'public', label: 'Ver página de empresas', icon: ExternalLink, to: ROUTES.business },
  { value: 'catalog', label: 'Volver al catálogo', icon: ArrowLeft, to: ROUTES.adminCatalog },
];

const CakeThemesAdminPage = () => {
  const navigate = useNavigate();
  const { can } = usePermissions();
  const canEdit = can(PERM.CATALOG_PRODUCT_WRITE) && can(PERM.CATALOG_CUSTOMIZATION_WRITE);
  const canPublish = can(PERM.CATALOG_PRODUCT_PUBLISH);
  const confirm = useConfirm();
  const [rows, setRows] = useState<AdminCakeTheme[]>([]);
  const [health, setHealth] = useState<ThemeHealth | null>(null);
  const [bases, setBases] = useState<CakeConfiguration[]>([]);
  const [inventory, setInventory] = useState<RecipeInventoryItem[]>([]);
  const [options, setOptions] = useState<BuilderConfig | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [formError, setFormError] = useState('');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('ALL');
  const [section, setSection] = useState<'designs' | 'summary'>('designs');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<AdminCakeTheme | undefined>();
  const [draft, setDraft] = useState<CakeThemeDraft>(empty());
  const [baseline, setBaseline] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const [themes, configuration, supplies, healthState] = await Promise.all([cakeThemesApi.admin(), canEdit ? cakesApi.configuration() : Promise.resolve([]), canEdit ? cakesApi.recipes() : Promise.resolve({ inventoryItems: [] }), cakeThemesApi.health()]);
      setRows(themes); setHealth(healthState); setBases(configuration.filter((entry) => entry.product.family === 'CAKE' && entry.profile.saleMode === 'SEMI_CUSTOM'));
      setInventory(supplies.inventoryItems);
    } catch (cause) { setError(getApiErrorMessage(cause)); }
    finally { setLoading(false); }
  }, [canEdit]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    let active = true;
    setOptions(null);
    if (open && draft.productId) void builderApi.getConfig(draft.productId).then((result) => { if (active) setOptions(result); }).catch(() => { /* Una base retirada puede editarse como borrador. */ });
    return () => { active = false; };
  }, [open, draft.productId]);
  const base = bases.find((entry) => entry.product.id === draft.productId);
  const update = <K extends keyof CakeThemeDraft>(key: K, value: CakeThemeDraft[K]) => setDraft((current) => ({ ...current, [key]: value }));
  const updateRule = (variantId: number, change: Partial<CakeThemeRule>) => setDraft((current) => ({ ...current, variantRulesJson: current.variantRulesJson.map((rule) => rule.variantId === variantId ? { ...rule, ...change } : rule) }));
  const edit = (row?: AdminCakeTheme) => {
    const initial = row ? JSON.parse(JSON.stringify(row)) as CakeThemeDraft : empty(bases[0]?.product.id, bases[0]?.profile.minLeadHours);
    setEditing(row); setDraft(initial); setBaseline(JSON.stringify(initial)); setFormError(''); setOpen(true);
  };
  const close = async () => {
    if (busy) return;
    if (JSON.stringify(draft) !== baseline) {
      const result = await confirm({ title: 'Descartar cambios del diseño', message: 'Los cambios todavía no se guardaron.', confirmLabel: 'Descartar', cancelLabel: 'Seguir editando', tone: 'danger' });
      if (!result.confirmed) return;
    }
    setOpen(false);
  };
  const save = async () => {
    setFormError('');
    if (!draft.productId || draft.name.trim().length < 3 || draft.theme.trim().length < 2) { setFormError('Completa la torta base, el nombre y la temática.'); return; }
    setBusy(true);
    try {
      await cakeThemesApi.save({ ...draft, imageUrlsJson: draft.imageUrlsJson.filter(Boolean) }, editing);
      setOpen(false); toast.success('Diseño guardado'); await load();
    } catch (cause) { setFormError(getApiErrorMessage(cause)); }
    finally { setBusy(false); }
  };
  const toggle = async (row: AdminCakeTheme) => {
    const result = await confirm({ title: row.isActive ? 'Retirar diseño de Para empresas' : 'Publicar diseño', message: row.isActive ? 'Dejará de ofrecerse en Para empresas. Los pedidos y las solicitudes existentes conservan su información.' : 'Se comprobarán la torta base, las imágenes, los materiales y las reglas antes de ofrecerlo.', confirmLabel: row.isActive ? 'Retirar' : 'Publicar' });
    if (!result.confirmed) return;
    setBusy(true);
    try { if (row.isActive) await cakeThemesApi.archive(row); else await cakeThemesApi.save({ ...row, isActive: true }, row); await load(); }
    catch (cause) { setError(getApiErrorMessage(cause)); }
    finally { setBusy(false); }
  };
  const duplicate = async (row: AdminCakeTheme) => {
    setBusy(true);
    try { await cakeThemesApi.duplicate(row); toast.success('Diseño duplicado como borrador'); await load(); }
    catch (cause) { setError(getApiErrorMessage(cause)); }
    finally { setBusy(false); }
  };
  const query = search.trim().toLocaleLowerCase('es');
  const hasFilters = Boolean(query) || status !== 'ALL';
  const visible = rows.filter((row) =>
    (status === 'ALL' || row.isActive === (status === 'ACTIVE')) &&
    `${row.name} ${row.theme}`.toLocaleLowerCase('es').includes(query),
  );
  const clearFilters = () => {
    setSearch('');
    setStatus('ALL');
  };
  const summary = health ? [
    { label: 'Diseños publicados', value: health.themes.filter((theme) => theme.published).length },
    { label: 'Listos para publicar', value: health.themes.filter((theme) => theme.ready).length },
    { label: 'Solicitudes nuevas', value: health.quoteRequests.SUBMITTED ?? 0 },
    { label: 'Cotizaciones pendientes', value: health.quoteRequests.QUOTED ?? 0 },
  ] : [];

  return <div className="grid min-w-0 gap-4">
    <AdminPageHeader className="mb-0" eyebrow="Para empresas" title="Diseños para empresas" icon={Building2} />

    <ResponsiveSectionNav
      variant="sidebar"
      label="Sección de diseños"
      navigationLabel="Secciones de diseños para empresas"
      value={section}
      groups={[
        { items: [
          { value: 'designs', label: 'Diseños', icon: Palette },
          { value: 'summary', label: 'Resumen', icon: ChartNoAxesColumn },
        ] },
        { label: 'Enlaces', items: designLinks },
      ]}
      onChange={(value) => {
        if (value === 'designs' || value === 'summary') {
          setSection(value);
          return;
        }
        const destination = designLinks.find((link) => link.value === value);
        if (destination) navigate(destination.to);
      }}
    >
      <div className="@container grid min-w-0 gap-4">
        {error && rows.length > 0 && (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-card border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
            <p className="min-w-0 wrap-anywhere">{error}</p>
            <Button size="sm" variant="outline" onClick={() => void load()}>Reintentar</Button>
          </div>
        )}

        {section === 'designs' ? (
          <FormSection
            title="Diseños"
            icon={Palette}
            density="compact"
            headingLevel={2}
            className="min-w-0 p-3.5 [&>[data-ui-form-section-header]]:mb-3"
          >
            <div className="mb-3 flex min-w-0 items-center gap-2">
              <button
                type="button"
                aria-expanded={filtersOpen}
                aria-controls="business-design-filters"
                className="flex min-h-11 min-w-0 flex-1 flex-wrap items-center justify-between gap-x-2 gap-y-1 rounded-field border border-line bg-surface px-2.5 py-2 text-left hover:bg-brand-50 focus-visible:outline-2 focus-visible:outline-brand-600"
                onClick={() => setFiltersOpen((current) => !current)}
              >
                <span className="flex items-center gap-1.5 text-sm font-semibold">
                  <SlidersHorizontal aria-hidden="true" className="size-4 shrink-0 text-brand-700" />
                  <span className="hidden min-[400px]:inline">Buscar y filtrar</span>
                  <span className="min-[400px]:hidden">Filtros</span>
                </span>
                <span className="flex items-center gap-1">
                  {!loading && (!error || rows.length > 0) && (
                    <Badge variant={hasFilters ? 'brand' : 'neutral'}>{visible.length} {visible.length === 1 ? 'diseño' : 'diseños'}</Badge>
                  )}
                  <ChevronDown aria-hidden="true" className={cn('size-4 shrink-0 text-ink-muted', filtersOpen && 'rotate-180')} />
                </span>
              </button>
              {canEdit && (
                <Tooltip content="Nuevo diseño">
                  <Button
                    size="sm"
                    aria-label="Nuevo diseño"
                    disabled={!bases.length || loading || busy}
                    onClick={() => edit()}
                    sx={{ minWidth: 44, minHeight: 44, gap: 1 }}
                  >
                    <Plus aria-hidden="true" className="size-4" />
                    <span className="hidden min-[460px]:inline">Nuevo diseño</span>
                  </Button>
                </Tooltip>
              )}
            </div>

            <div id="business-design-filters" hidden={!filtersOpen} className="mb-3">
              <ListToolbar
                className="shadow-none"
                ariaLabel="Buscar y filtrar diseños"
                search={{ label: 'Buscar diseño o temática', placeholder: 'Nombre o temática', value: search, onChange: setSearch }}
                results={`Mostrando ${visible.length} de ${rows.length} diseños`}
                onReset={hasFilters ? clearFilters : undefined}
              >
                <ListToolbarSelect
                  label="Estado del diseño"
                  value={status}
                  onChange={setStatus}
                  options={[
                    { value: 'ALL', label: 'Todos' },
                    { value: 'ACTIVE', label: 'Publicados' },
                    { value: 'DRAFT', label: 'No publicados' },
                  ]}
                />
              </ListToolbar>
            </div>

            {loading ? (
              <p role="status" className="px-1 py-2 text-sm text-ink-muted">Cargando diseños…</p>
            ) : error && !rows.length ? (
              <LoadError title="No pudimos cargar los diseños" message={error} onRetry={() => void load()} />
            ) : !visible.length ? (
              <EmptyState
                variant="inset"
                icon={hasFilters ? SlidersHorizontal : Palette}
                title={rows.length ? 'No hay diseños con estos filtros' : 'Todavía no hay diseños'}
                description={rows.length ? 'Cambia la búsqueda o el estado para volver a verlos.' : canEdit ? 'Crea un diseño y prepara sus reglas antes de publicarlo en Para empresas.' : undefined}
                action={hasFilters ? <Button size="sm" variant="outline" onClick={clearFilters}>Quitar filtros</Button> : undefined}
              />
            ) : (
              <section aria-label="Diseños registrados" className="grid gap-3 @min-[540px]:grid-cols-2 @min-[1050px]:grid-cols-3">
                {visible.map((row) => {
                  const readiness = health?.themes.find((entry) => entry.themeId === row.id);
                  return (
                    <article key={row.id} className="flex min-w-0 flex-col gap-2.5 rounded-card border border-line bg-white p-3 @min-[600px]:p-4">
                      <div className="flex min-w-0 items-start gap-3">
                        <ProductMedia
                          src={row.imageUrlsJson[0] || '/images/cakes/custom.svg'}
                          alt={row.name}
                          ratio="square"
                          sizes="72px"
                          imageVariant="thumbnail"
                          compact
                          zoom={false}
                          className="size-[4.5rem] shrink-0 rounded-field [&_[role=img]>div]:p-0 [&_[role=img]_span]:size-11 [&_[role=img]_svg]:size-6"
                        />
                        <div className="min-w-0">
                          <h3 className="text-sm font-extrabold wrap-anywhere text-ink sm:text-base">{row.name}</h3>
                          <p className="mt-0.5 text-xs wrap-anywhere text-ink-muted">{row.theme}</p>
                          <p className="mt-1 text-xs font-semibold wrap-anywhere text-brand-800">
                            {row.saleMode === 'CONFIGURED' ? 'Precio por presentación' : 'Requiere cotización'} · {row.minLeadHours} h
                          </p>
                          <Badge variant={row.isActive ? 'brand' : 'neutral'} className="mt-1">{row.isActive ? 'Publicado' : 'No publicado'}</Badge>
                        </div>
                      </div>

                      {readiness && (
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-muted">
                          <Badge variant={readiness.ready ? 'success' : 'warning'}>{readiness.ready ? 'Listo para vender' : 'Revisión pendiente'}</Badge>
                          <span>{readiness.branchHealth.filter((branch) => branch.available).length}/{readiness.branchHealth.length} sucursales con materiales</span>
                        </div>
                      )}

                      <div className="mt-auto flex flex-wrap items-center gap-1.5 border-t border-line pt-2 [&_.MuiButton-root]:min-h-11 [&_.MuiButton-root]:px-2.5 sm:[&_.MuiButton-root]:min-h-10">
                        <Button variant="outline" size="sm" onClick={() => edit(row)} disabled={!canEdit || (row.isActive && !canPublish)}>
                          Editar diseño
                        </Button>
                        <Button
                          component={Link}
                          to={`${ROUTES.business}?diseno=${encodeURIComponent(row.slug)}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          variant="ghost"
                          size="sm"
                          leftIcon={<Eye className="size-4" />}
                        >
                          Vista previa
                        </Button>
                        {canEdit && (
                          <Button variant="ghost" size="sm" disabled={busy} onClick={() => void duplicate(row)} leftIcon={<Copy className="size-4" />}>
                            Duplicar
                          </Button>
                        )}
                        {canEdit && canPublish && (
                          <Button size="sm" variant={row.isActive ? 'ghost' : 'primary'} disabled={busy} onClick={() => void toggle(row)}>
                            {row.isActive ? 'Retirar' : 'Publicar'}
                          </Button>
                        )}
                      </div>
                    </article>
                  );
                })}
              </section>
            )}
          </FormSection>
        ) : (
          <FormSection title="Resumen de diseños" icon={ChartNoAxesColumn} density="compact" headingLevel={2} className="min-w-0">
            {loading ? (
              <p role="status" className="text-sm text-ink-muted">Cargando resumen…</p>
            ) : summary.length ? (
              <dl className="grid grid-cols-2 gap-2 @min-[760px]:grid-cols-4">
                {summary.map(({ label, value }) => (
                  <div key={label} className="rounded-card border border-line bg-surface px-3 py-2.5">
                    <dt className="text-xs font-semibold wrap-anywhere text-ink-muted">{label}</dt>
                    <dd className="mt-1 text-xl font-extrabold wrap-anywhere tabular-nums text-ink">{value}</dd>
                  </div>
                ))}
              </dl>
            ) : (
              <LoadError title="No pudimos cargar el resumen" message={error || 'El resumen no está disponible en este momento.'} onRetry={() => void load()} />
            )}
          </FormSection>
        )}
      </div>
    </ResponsiveSectionNav>

    <Modal isOpen={open} onClose={() => void close()} title={editing ? 'Editar diseño especial' : 'Nuevo diseño especial'} description="Cada modelo reutiliza la receta base y agrega sus propias reglas de decoración." icon={Palette} eyebrow="Para empresas" maxWidth="lg" disableBackdropClose actions={<><Button variant="outline" disabled={busy} onClick={() => void close()}>Cancelar</Button><Button isLoading={busy} onClick={() => void save()}>Guardar diseño</Button></>}>
      <FormStack spacing={3}>
        <FormSection title="Identidad y forma de venta" description="El cliente verá este nombre y las fotografías en Para empresas.">
          <FormStack><FormGrid>
            <Select label="Torta base" value={draft.productId || ''} onChange={(event) => { const next = bases.find((entry) => entry.product.id === Number(event.target.value)); setDraft((current) => ({ ...current, productId: Number(event.target.value), variantRulesJson: [], minLeadHours: next?.profile.minLeadHours ?? 24 })); }}>{bases.map((entry) => <SelectOption key={entry.product.id} value={entry.product.id}>{entry.product.name}</SelectOption>)}</Select>
            <Select label="Forma de venta del diseño" value={draft.saleMode} onChange={(event) => setDraft((current) => ({ ...current, saleMode: event.target.value as CakeThemeDraft['saleMode'], variantRulesJson: event.target.value === 'QUOTE' ? [] : current.variantRulesJson }))}><SelectOption value="CONFIGURED">Precio configurado</SelectOption><SelectOption value="QUOTE">Solicitar cotización</SelectOption></Select>
            <Input label="Nombre del diseño" value={draft.name} maxLength={120} onChange={(event) => update('name', event.target.value)} placeholder="Ej. Hombre Araña" />
            <Input label="Temática" value={draft.theme} maxLength={80} onChange={(event) => update('theme', event.target.value)} placeholder="Ej. Superhéroes" />
          </FormGrid><Textarea label="Descripción del diseño" value={draft.description} maxLength={2000} rows={3} onChange={(event) => update('description', event.target.value)} /><FormGrid><Input label="Anticipación mínima (horas)" type="number" min={0} max={720} value={draft.minLeadHours} onChange={(event) => update('minLeadHours', Number(event.target.value))} hint={`La torta base requiere ${base?.profile.minLeadHours ?? 0} h. Se aplicará el mayor plazo.`} /><Input label="Orden en la galería" type="number" min={0} max={10000} value={draft.sortOrder} onChange={(event) => update('sortOrder', Number(event.target.value))} /></FormGrid><Checkbox label="Publicar este diseño en Para empresas" checked={draft.isActive} disabled={!canPublish} onChange={(event) => update('isActive', event.target.checked)} /></FormStack>
        </FormSection>
        <FormSection title="Fotografías" description="Hasta cuatro imágenes. La primera se usa en la tarjeta de Para empresas.">
          <FormStack>{draft.imageUrlsJson.map((image, index) => <div key={index} className="flex min-w-0 items-start gap-2"><div className="min-w-0 flex-1"><MediaPicker value={image} category="products" subjectName={draft.name} label={index === 0 ? 'Imagen principal' : `Referencia ${index + 1}`} aspect={4 / 3} onChange={(next) => update('imageUrlsJson', draft.imageUrlsJson.map((url, i) => i === index ? next.url : url))} /></div>{draft.imageUrlsJson.length > 1 && <Button size="sm" variant="ghost" aria-label={`Quitar referencia ${index + 1}`} onClick={() => update('imageUrlsJson', draft.imageUrlsJson.filter((_, i) => i !== index))}><Trash2 className="size-4" /></Button>}</div>)}{draft.imageUrlsJson.length < 4 && <Button variant="outline" size="sm" onClick={() => update('imageUrlsJson', [...draft.imageUrlsJson, ''])}>Agregar otra referencia</Button>}</FormStack>
        </FormSection>
        <FormSection title={draft.saleMode === 'CONFIGURED' ? 'Presentaciones y decoración' : 'Porciones para solicitar'} description={draft.saleMode === 'CONFIGURED' ? 'El recargo se suma al precio de la presentación y sus opciones. Registra solo los materiales y minutos adicionales del diseño.' : 'La pastelería revisará cada solicitud y registrará los materiales, trabajo y precio en su propuesta.'}>
          <FormStack><FormGrid><Input label="Mínimo de porciones para cotizar" type="number" min={1} max={500} value={draft.minServings} onChange={(event) => update('minServings', Number(event.target.value))} /><Input label="Máximo de porciones para cotizar" type="number" min={1} max={500} value={draft.maxServings} onChange={(event) => update('maxServings', Number(event.target.value))} /></FormGrid>
          {draft.saleMode === 'CONFIGURED' && base?.variants.filter((variant) => variant.isActive).map((variant) => {
            const rule = draft.variantRulesJson.find((entry) => entry.variantId === variant.id);
            const groups = options?.groups.filter((group) => group.variantId === null || group.variantId === variant.id) ?? [];
            return <section key={variant.id} className="rounded-xl border border-line p-4 sm:p-5"><Checkbox label={<strong>{variant.name} · Base {formatCurrency(variant.basePrice)}</strong>} checked={Boolean(rule)} onChange={(event) => update('variantRulesJson', event.target.checked ? [...draft.variantRulesJson, { variantId: variant.id, priceDelta: 0, materials: [], effort: {}, excludedOptionIds: [], hiddenGroupIds: [] }] : draft.variantRulesJson.filter((entry) => entry.variantId !== variant.id))} />{rule && <div className="mt-4 space-y-5"><FormGrid><Input label={`Recargo del diseño · ${variant.name}`} type="number" min={0} step="0.01" value={rule.priceDelta} onChange={(event) => updateRule(variant.id, { priceDelta: Number(event.target.value) })} hint={`Desde ${formatCurrency(Number(variant.basePrice) + rule.priceDelta)} antes de extras.`} />{([['DESIGN', 'Diseño'], ['DECORATING', 'Decoración'], ['QA', 'Control de calidad']] as const).map(([station, label]) => <Input key={station} label={`${label} adicional (min)`} type="number" min={0} max={1440} value={rule.effort[station] ?? 0} onChange={(event) => updateRule(variant.id, { effort: { ...rule.effort, [station]: Number(event.target.value) } })} />)}</FormGrid>
              <div><h4 className="mb-3 text-sm font-semibold">Materiales adicionales por torta</h4><div className="space-y-3">{rule.materials.map((line, index) => <div key={index} className="grid min-w-0 gap-3 sm:grid-cols-[minmax(0,1fr)_120px_44px]"><Select label="Artículo de inventario" value={line.inventoryItemId || ''} onChange={(event) => updateRule(variant.id, { materials: rule.materials.map((entry, i) => i === index ? { ...entry, inventoryItemId: Number(event.target.value) } : entry) })}>{inventory.map((item) => <SelectOption key={item.id} value={item.id}>{item.name} · {item.unit}</SelectOption>)}</Select><Input label="Cantidad" type="number" min={.01} step="0.01" value={line.quantity} onChange={(event) => updateRule(variant.id, { materials: rule.materials.map((entry, i) => i === index ? { ...entry, quantity: Number(event.target.value) } : entry) })} /><Button variant="ghost" aria-label="Quitar material" onClick={() => updateRule(variant.id, { materials: rule.materials.filter((_, i) => i !== index) })}><Trash2 className="size-4" /></Button></div>)}</div><Button variant="outline" size="sm" className="mt-3" onClick={() => updateRule(variant.id, { materials: [...rule.materials, { inventoryItemId: 0, quantity: 1 }] })}>Agregar material</Button></div>
              <details className="rounded-lg border border-line p-3"><summary className="cursor-pointer text-sm font-semibold">Opciones no compatibles ({rule.excludedOptionIds.length})</summary><p className="mt-2 text-xs leading-5 text-ink-muted">Marca las opciones que este acabado no admite. Los grupos obligatorios deben conservar suficientes opciones.</p><div className="mt-3 grid max-h-64 gap-1 overflow-y-auto sm:grid-cols-2">{groups.flatMap((group) => group.options.map((option) => <Checkbox key={`${group.id}-${option.id}`} label={`${group.name}: ${option.name}`} checked={rule.excludedOptionIds.includes(option.id)} onChange={(event) => updateRule(variant.id, { excludedOptionIds: event.target.checked ? [...rule.excludedOptionIds, option.id] : rule.excludedOptionIds.filter((id) => id !== option.id) })} />))}</div></details>
              <details className="rounded-lg border border-line p-3"><summary className="cursor-pointer text-sm font-semibold">Pasos definidos por este diseño ({rule.hiddenGroupIds?.length ?? 0})</summary><p className="mt-2 text-xs leading-5 text-ink-muted">Oculta un paso si el diseño ya incluye ese acabado. Registra sus materiales y tiempo arriba; el cliente no podrá elegir opciones de ese paso.</p><div className="mt-3 grid gap-1 sm:grid-cols-2">{groups.map((group) => <Checkbox key={group.id} label={group.name} checked={rule.hiddenGroupIds?.includes(group.id) ?? false} onChange={(event) => updateRule(variant.id, { hiddenGroupIds: event.target.checked ? [...(rule.hiddenGroupIds ?? []), group.id] : (rule.hiddenGroupIds ?? []).filter((id) => id !== group.id) })} />)}</div></details>
            </div>}</section>;
          })}</FormStack>
        </FormSection>
        {formError && <p role="alert" className="rounded-xl bg-red-50 p-4 text-sm text-red-800">{formError}</p>}
      </FormStack>
    </Modal>
  </div>;
};
export default CakeThemesAdminPage;
