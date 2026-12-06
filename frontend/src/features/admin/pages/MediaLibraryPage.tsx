import { ListToolbar, ListToolbarCheckbox, ListToolbarSelect } from '@components/ui/ListToolbar';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Menu, MenuItem, Tooltip } from '@mui/material';
import { AlertTriangle, ArchiveRestore, CheckCircle2, ChevronDown, Crop, FileImage, ImagePlus, Link2, MoreHorizontal, Pencil, ShieldCheck, SlidersHorizontal, Sparkles, Trash2, Upload } from 'lucide-react';
import toast from '@components/mui/MuiToast';
import { EmptyState } from '@components/common/EmptyState';
import { LoadError } from '@components/common/LoadError';
import { AdminPageHeader } from '@features/admin/components/AdminPageHeader';
import { Badge } from '@components/ui/Badge';
import { Button } from '@components/ui/Button';
import { useConfirm } from '@components/ui/ConfirmDialog';
import { Dropzone } from '@components/ui/Dropzone';
import { FormSection } from '@components/ui/FormSection';
import { Input } from '@components/ui/Input';
import { Modal } from '@components/ui/Modal';
import { Pagination } from '@components/ui/Pagination';
import { ResponsiveSectionNav } from '@components/ui/ResponsiveSectionNav';
import { Select, SelectOption } from '@components/ui/Select';
import { getApiErrorMessage } from '@services/api/client';
import { cn } from '@lib/cn';
import { formatRelative } from '@lib/format';
import { MEDIA_CATEGORY_LABELS, mediaAdminApi, optimizeImage, type MediaAsset, type MediaHealth, type MediaListParams, type SavedMediaImage } from '../services/mediaAdmin.service';
import { AiImageGenerator } from '../components/AiImageGenerator';

const CATEGORIES = Object.keys(MEDIA_CATEGORY_LABELS);
const UPLOAD_CATEGORIES = CATEGORIES.filter((value) => value !== 'payment-qr');
/** Tamano de pagina del servidor. Cuatro columnas en xl: seis filas completas. */
const PAGE_SIZE = 24;

/**
 * El servidor ya entiende `sort` (recent | name); falta anadirlo a
 * `MediaListParams` (vive en el paquete de servicios). Hasta entonces se declara
 * aqui para no perder el orden por nombre en la consulta.
 */
type MediaQuery = MediaListParams & { sort?: 'recent' | 'name' };

const SORTS = [
  { value: 'recent', label: 'Más recientes' },
  { value: 'name', label: 'Por nombre' },
  // El uso se calcula cruzando tres tablas DESPUES de la consulta, asi que solo
  // puede reordenar lo que ya esta en pantalla. La etiqueta lo dice para que
  // nadie lea "la más usada de la biblioteca" donde pone "de esta página".
  { value: 'usage', label: 'Más usadas · en esta página' },
] as const;
type SortValue = (typeof SORTS)[number]['value'];
type MediaSection = 'images' | 'add' | 'health';

const replaceableUsageCount = (asset: MediaAsset) =>
  asset.usage.products.length + asset.usage.options.length + asset.usage.presets.length + asset.usage.categories.length + (asset.usage.inventoryItems?.length ?? 0) + (asset.usage.themes?.length ?? 0);
const usageCount = (asset: MediaAsset) =>
  replaceableUsageCount(asset) + (asset.usage.paymentQrs?.length ?? 0);

const MediaLibraryPage = () => {
  const confirm = useConfirm();
  const [assets, setAssets] = useState<MediaAsset[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('all');
  const [includeDeleted, setIncludeDeleted] = useState(false);
  const [section, setSection] = useState<MediaSection>('images');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [assetMenu, setAssetMenu] = useState<{ asset: MediaAsset; anchor: HTMLElement } | null>(null);
  const [editing, setEditing] = useState<MediaAsset | null>(null);
  const [editAlt, setEditAlt] = useState('');
  const [editCategory, setEditCategory] = useState('ingredients');
  const [editStatus, setEditStatus] = useState<MediaAsset['reviewStatus']>('APPROVED');
  const [replacing, setReplacing] = useState<MediaAsset | null>(null);
  const [replacementId, setReplacementId] = useState<number | ''>('');
  const [candidates, setCandidates] = useState<MediaAsset[]>([]);
  const [candidateQuery, setCandidateQuery] = useState('');
  const [sourceMode, setSourceMode] = useState<'file' | 'url' | 'ai'>('file');
  const [sourceUrl, setSourceUrl] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [uploadAlt, setUploadAlt] = useState('');
  const [uploadCategory, setUploadCategory] = useState('ingredients');
  const [uploadAspect, setUploadAspect] = useState('1');
  const [focusX, setFocusX] = useState(50);
  const [focusY, setFocusY] = useState(50);
  const [previewUrl, setPreviewUrl] = useState('');
  const [sort, setSort] = useState<SortValue>('recent');
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [busy, setBusy] = useState(false);
  /** Accion en curso sobre UNA tarjeta: solo esa fila muestra su spinner. */
  const [busyId, setBusyId] = useState<number | null>(null);
  const [health, setHealth] = useState<MediaHealth | null>(null);
  const [healthError, setHealthError] = useState('');
  const listRequest = useRef(0);
  const [listVersion, setListVersion] = useState(0);

  const load = useCallback(async () => {
    const request = ++listRequest.current;
    setIsLoading(true);
    setLoadError('');
    try {
      const params: MediaQuery = {
        category: category === 'all' ? undefined : category,
        includeDeleted,
        page,
        limit: PAGE_SIZE,
        search: search || undefined,
        sort: sort === 'usage' ? 'recent' : sort,
      };
      const { items, total: count } = await mediaAdminApi.list(params);
      if (request !== listRequest.current) return;
      setAssets(items);
      setTotal(count);
    } catch (error) {
      if (request !== listRequest.current) return;
      // La lista se vacia a proposito: dejar la pagina anterior en pantalla con
      // un error al lado hace creer que los datos siguen vigentes.
      setAssets([]);
      setTotal(0);
      setLoadError(getApiErrorMessage(error));
    } finally {
      if (request === listRequest.current) setIsLoading(false);
    }
  }, [category, includeDeleted, page, search, sort]);
  useEffect(() => { void load(); }, [listVersion, load]);
  const loadHealth = useCallback(async () => {
    setHealth(null);
    setHealthError('');
    try { setHealth(await mediaAdminApi.health()); }
    catch (error) { setHealthError(getApiErrorMessage(error)); }
  }, []);
  useEffect(() => { if (section === 'health') void loadHealth(); }, [section, loadHealth]);

  // El buscador consulta al servidor: sin espera, cada tecla seria una peticion.
  useEffect(() => {
    const term = query.trim();
    if (term === search) return undefined;
    const timer = setTimeout(() => { setSearch(term); setPage(1); }, 350);
    return () => clearTimeout(timer);
  }, [query, search]);

  useEffect(() => {
    if (!file) { setPreviewUrl(''); return undefined; }
    const url = URL.createObjectURL(file);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  // Al filtrar por una categoria, lo que se sube pertenece a esa categoria: dar
  // por bueno "ingredients" hacia que la foto recien subida desapareciera de la
  // rejilla que se estaba mirando.
  useEffect(() => { if (UPLOAD_CATEGORIES.includes(category)) setUploadCategory(category); }, [category]);

  // Candidatos a reemplazo: se buscan en el SERVIDOR y no entre lo que hay en
  // pantalla, porque la imagen buena casi nunca esta en la misma pagina.
  useEffect(() => {
    if (!replacing) return undefined;
    let alive = true;
    const timer = setTimeout(() => {
      void mediaAdminApi
        .list({ limit: 50, search: candidateQuery.trim() || undefined })
        .then(({ items }) => { if (alive) setCandidates(items.filter((asset) => asset.id !== replacing.id)); })
        .catch((error) => { if (alive) toast.error(getApiErrorMessage(error)); });
    }, 300);
    return () => { alive = false; clearTimeout(timer); };
  }, [replacing, candidateQuery]);

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  // Mandar a la papelera el ultimo recurso de la ultima pagina dejaba la rejilla
  // en blanco sobre un contador que seguia diciendo que habia resultados.
  useEffect(() => { if (page > totalPages) setPage(totalPages); }, [page, totalPages]);

  const visible = useMemo(
    () => (sort === 'usage' ? [...assets].sort((a, b) => usageCount(b) - usageCount(a)) : assets),
    [assets, sort],
  );
  const replacementAsset = candidates.find((asset) => asset.id === replacementId) ?? null;
  const hasFilters = Boolean(query || category !== 'all' || includeDeleted || sort !== 'recent');
  const clearFilters = () => {
    setQuery('');
    setSearch('');
    setCategory('all');
    setIncludeDeleted(false);
    setSort('recent');
    setPage(1);
  };
  const showSavedImage = (asset: SavedMediaImage) => {
    clearFilters();
    setCategory(asset.category);
    setFiltersOpen(false);
    setSection('images');
    setListVersion((version) => version + 1);
  };

  /** `assetId` marca la tarjeta que actua; sin el, el spinner va en la barra de subida. */
  const run = async (action: () => Promise<void | SavedMediaImage>, message: string, assetId?: number) => {
    if (assetId) setBusyId(assetId); else setBusy(true);
    try {
      const saved = await action();
      if (saved) showSavedImage(saved);
      else setListVersion((version) => version + 1);
      toast.success(message);
    }
    catch (error) { toast.error(getApiErrorMessage(error)); }
    finally { if (assetId) setBusyId(null); else setBusy(false); }
  };

  const upload = async () => {
    if (!file || !uploadAlt.trim()) return;
    await run(async () => {
      const optimized = await optimizeImage(file, Number(uploadAspect), 1200, { x: focusX, y: focusY });
      const asset = await mediaAdminApi.upload({ ...optimized, altText: uploadAlt.trim(), category: uploadCategory });
      setFile(null); setUploadAlt('');
      return asset;
    }, 'Imagen optimizada y agregada');
  };

  const importFromUrl = async () => {
    if (!sourceUrl.trim() || !uploadAlt.trim()) return;
    await run(async () => {
      const asset = await mediaAdminApi.importFromUrl({ sourceUrl: sourceUrl.trim(), altText: uploadAlt.trim(), category: uploadCategory });
      setSourceUrl(''); setUploadAlt('');
      return asset;
    }, 'Imagen importada y guardada en la biblioteca');
  };

  /**
   * El borrado es LOGICO y el archivo se sigue sirviendo, asi que las fichas ya
   * publicadas no se rompen. Aun asi se confirma: la imagen desaparece de la
   * biblioteca y quien la mando ahi rara vez avisa al resto del equipo.
   */
  const sendToTrash = async (asset: MediaAsset) => {
    const uses = usageCount(asset);
    const name = asset.altText || asset.originalName;
    const { confirmed } = await confirm({
      title: 'Enviar a la papelera',
      message: uses > 0
        ? `«${name}» se usa en ${uses} ${uses === 1 ? 'ficha publicada' : 'fichas publicadas'}. El archivo se seguirá sirviendo y nada se romperá, pero la imagen dejará de aparecer en la biblioteca. Puedes restaurarla desde «Mostrar papelera».`
        : `«${name}» dejará de aparecer en la biblioteca. Es un borrado lógico: puedes restaurarla desde «Mostrar papelera».`,
      confirmLabel: 'Enviar a la papelera',
      tone: 'danger',
    });
    if (!confirmed) return;
    await run(() => mediaAdminApi.remove(asset.id), 'Imagen enviada a la papelera', asset.id);
  };

  return (
    <div className="grid min-w-0 gap-4">
      <AdminPageHeader className="mb-0" eyebrow="Contenido visual" title="Biblioteca de imágenes" icon={FileImage} />

      <ResponsiveSectionNav
        variant="sidebar"
        label="Sección de medios"
        navigationLabel="Secciones de medios"
        value={section}
        groups={[
          { label: 'Biblioteca', items: [
            { value: 'images', label: 'Imágenes', icon: FileImage },
            { value: 'add', label: 'Agregar imagen', icon: ImagePlus },
          ] },
          { label: 'Seguimiento', items: [{ value: 'health', label: 'Salud de la biblioteca', icon: ShieldCheck }] },
        ]}
        onChange={(value) => setSection(value as MediaSection)}
      >
        <div className="@container grid min-w-0 gap-4">
          {section === 'images' && (
            <FormSection
              id="media-library-images"
              tabIndex={-1}
              title="Imágenes"
              icon={FileImage}
              density="compact"
              headingLevel={2}
              className="min-w-0 scroll-mt-[calc(var(--admin-header-height,76px)+1rem)] p-3.5 [&>[data-ui-form-section-header]]:mb-3"
            >
              <div className="mb-3 flex min-w-0 items-center gap-2">
                <button
                  type="button"
                  aria-expanded={filtersOpen}
                  aria-controls="media-library-filters"
                  className="flex min-h-11 min-w-0 flex-1 flex-wrap items-center justify-between gap-x-2 gap-y-1 rounded-field border border-line bg-surface px-2.5 py-2 text-left hover:bg-brand-50 focus-visible:outline-2 focus-visible:outline-brand-600"
                  onClick={() => setFiltersOpen((current) => !current)}
                >
                  <span className="flex items-center gap-1.5 text-sm font-semibold">
                    <SlidersHorizontal aria-hidden="true" className="size-4 shrink-0 text-brand-700" />
                    <span className="hidden min-[400px]:inline">Buscar y filtrar</span>
                    <span className="min-[400px]:hidden">Filtros</span>
                  </span>
                  <span className="flex items-center gap-1">
                    {!isLoading && !loadError && <Badge variant={hasFilters ? 'brand' : 'neutral'}>{total} {total === 1 ? 'imagen' : 'imágenes'}</Badge>}
                    <ChevronDown aria-hidden="true" className={cn('size-4 shrink-0 text-ink-muted', filtersOpen && 'rotate-180')} />
                  </span>
                </button>
                <Tooltip title="Agregar imagen">
                  <Button size="sm" aria-label="Agregar imagen" onClick={() => setSection('add')} sx={{ minWidth: 44, minHeight: 44, gap: 1 }}>
                    <ImagePlus aria-hidden="true" className="size-4" />
                    <span className="hidden min-[460px]:inline">Agregar imagen</span>
                  </Button>
                </Tooltip>
              </div>

              <div id="media-library-filters" hidden={!filtersOpen} className="mb-3">
                <ListToolbar
                  className="shadow-none"
                  ariaLabel="Buscar y filtrar biblioteca de imágenes"
                  search={{ label: 'Buscar imagen', placeholder: 'Nombre o descripción', value: query, onChange: setQuery }}
                  results={isLoading ? 'Cargando imágenes…' : `${total} imágenes con estos filtros`}
                  onReset={hasFilters ? clearFilters : undefined}
                  filters={<ListToolbarCheckbox label="Mostrar papelera" checked={includeDeleted} onChange={(value) => { setIncludeDeleted(value); setPage(1); }} />}
                >
                  <ListToolbarSelect
                    className="@max-[720px]:flex-[1_1_224px]"
                    label="Categoría"
                    value={category}
                    onChange={(value) => { setCategory(value); setPage(1); }}
                    options={[{ value: 'all', label: 'Todas las categorías' }, ...CATEGORIES.map((value) => ({ value, label: MEDIA_CATEGORY_LABELS[value] }))]}
                  />
                  <ListToolbarSelect<SortValue>
                    label="Ordenar por"
                    wrapValue
                    value={sort}
                    onChange={(value) => { setSort(value as SortValue); setPage(1); }}
                    options={SORTS}
                  />
                </ListToolbar>
              </div>

              {loadError ? (
                <LoadError title="No pudimos cargar las imágenes" message={loadError} onRetry={() => void load()} />
              ) : visible.length ? (
                <section
                  aria-label="Galería de imágenes"
                  aria-busy={isLoading}
                  className="grid min-w-0 grid-cols-2 gap-2 @min-[600px]:grid-cols-3 @min-[880px]:grid-cols-4 sm:gap-3"
                >
                  {visible.map((asset, index) => {
                    const name = asset.altText || asset.originalName;
                    const usage = usageCount(asset);
                    const acting = busyId === asset.id;
                    const references = [
                      ...asset.usage.products, ...asset.usage.options, ...asset.usage.presets,
                      ...asset.usage.categories, ...(asset.usage.inventoryItems ?? []), ...(asset.usage.themes ?? []),
                    ].map((item) => item.name).concat(asset.usage.paymentQrs ?? []);
                    return (
                      <article key={asset.id} className={cn('flex min-w-0 flex-col overflow-hidden rounded-card border bg-white', asset.deletedAt ? 'border-dashed border-red-200' : 'border-line')}>
                        <div className="relative aspect-square bg-surface-muted">
                          <img
                            src={asset.url}
                            alt={asset.altText ?? ''}
                            loading={index < 2 ? 'eager' : 'lazy'}
                            decoding="async"
                            width={700}
                            height={700}
                            className={cn('size-full', asset.category === 'payment-qr' ? 'bg-white object-contain p-2' : 'object-cover')}
                          />
                          {asset.deletedAt ? (
                            <Badge variant="danger" className="absolute left-1 top-1">Papelera</Badge>
                          ) : (asset.sourceType === 'AI' || asset.originalName.startsWith('flux-')) && (
                            <Badge variant="brand" className="absolute left-1 top-1">Generada con IA</Badge>
                          )}
                        </div>
                        <div className="flex min-w-0 flex-1 flex-col p-2 @min-[500px]:p-3">
                          <h3 className="line-clamp-2 text-sm font-extrabold wrap-anywhere text-ink" title={name}>{name}</h3>
                          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-ink-muted">
                            <span className="wrap-anywhere">{MEDIA_CATEGORY_LABELS[asset.category] ?? asset.category}</span>
                            <time dateTime={asset.createdAt} className="hidden @min-[500px]:inline">{formatRelative(asset.createdAt)}</time>
                            <span className="inline-flex items-center gap-1"><Link2 aria-hidden="true" className="size-3" />{usage} {usage === 1 ? 'uso' : 'usos'}</span>
                          </div>
                          {references.length > 0 && <p className="mt-1 line-clamp-2 text-xs wrap-anywhere text-ink-muted">{references.join(', ')}</p>}

                          <div className="mt-auto flex items-center justify-between gap-1 pt-2">
                            {asset.deletedAt ? (
                              <Button
                                size="sm"
                                variant="outline"
                                isLoading={acting}
                                onClick={() => void run(() => mediaAdminApi.restore(asset.id), 'Imagen restaurada', asset.id)}
                                sx={{ minWidth: 0, minHeight: 44, px: 1 }}
                              >
                                Restaurar
                              </Button>
                            ) : (
                              <>
                                <Tooltip title="Editar metadatos">
                                  <span className="inline-flex">
                                    <Button
                                      size="sm"
                                      variant="ghost"
                                      disabled={acting}
                                      aria-label="Editar metadatos"
                                      onClick={() => {
                                        setEditing(asset);
                                        setEditAlt(asset.altText ?? '');
                                        setEditCategory(asset.category);
                                        setEditStatus(asset.reviewStatus);
                                      }}
                                      sx={{ minWidth: 44, minHeight: 44, px: 1, gap: 0.75 }}
                                    >
                                      <Pencil aria-hidden="true" className="size-4" />
                                      <span className="hidden @min-[500px]:inline">Editar</span>
                                    </Button>
                                  </span>
                                </Tooltip>
                                <Tooltip title="Más acciones">
                                  <span className="inline-flex">
                                    <Button
                                      size="sm"
                                      variant="ghost"
                                      disabled={acting}
                                      aria-label={`Más acciones para ${name}`}
                                      aria-haspopup="menu"
                                      aria-expanded={assetMenu?.asset.id === asset.id}
                                      onClick={(event) => setAssetMenu({ asset, anchor: event.currentTarget })}
                                      sx={{ minWidth: 44, minHeight: 44, p: 0 }}
                                    >
                                      <MoreHorizontal aria-hidden="true" className="size-5" />
                                    </Button>
                                  </span>
                                </Tooltip>
                              </>
                            )}
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </section>
              ) : isLoading ? (
                <p role="status" className="py-3 text-sm text-ink-muted">Cargando imágenes…</p>
              ) : (
                <EmptyState
                  variant="inset"
                  icon={FileImage}
                  title="No encontramos imágenes"
                  description={hasFilters ? 'Ajusta los filtros para ver otros recursos.' : 'Agrega una imagen para empezar la biblioteca.'}
                  action={hasFilters ? <Button size="sm" variant="outline" onClick={clearFilters}>Quitar filtros</Button> : undefined}
                />
              )}

              {!loadError && totalPages > 1 && (
                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
                  <p className="text-xs text-ink-muted">Página {page} de {totalPages}</p>
                  <Pagination page={page} totalPages={totalPages} onChange={(next) => {
                    setPage(next);
                    document.getElementById('media-library-images')?.scrollIntoView({ block: 'start' });
                  }} />
                </div>
              )}
            </FormSection>
          )}

          <div hidden={section !== 'add'}>
            <FormSection title="Agregar una imagen" icon={ImagePlus} density="compact" headingLevel={2} className="min-w-0">
              <div className="flex flex-wrap gap-2 border-b border-line pb-3">
                <Button size="sm" variant={sourceMode === 'file' ? 'primary' : 'outline'} aria-pressed={sourceMode === 'file'} leftIcon={<Upload className="size-4" />} onClick={() => setSourceMode('file')}>Desde archivo</Button>
                <Button size="sm" variant={sourceMode === 'url' ? 'primary' : 'outline'} aria-pressed={sourceMode === 'url'} leftIcon={<Link2 className="size-4" />} onClick={() => setSourceMode('url')}>Desde URL</Button>
                <Button size="sm" variant={sourceMode === 'ai' ? 'primary' : 'outline'} aria-pressed={sourceMode === 'ai'} leftIcon={<Sparkles className="size-4" />} onClick={() => setSourceMode('ai')}>Generar con IA</Button>
              </div>
              {sourceMode === 'ai' ? (
                <div className="mt-4 grid min-w-0 gap-4">
                  <div className="max-w-xs">
                    <Select id="ai-upload-category" label="Carpeta de la biblioteca" value={uploadCategory} onChange={(event) => setUploadCategory(event.target.value)}>
                      {UPLOAD_CATEGORIES.map((value) => <SelectOption key={value} value={value}>{MEDIA_CATEGORY_LABELS[value]}</SelectOption>)}
                    </Select>
                  </div>
                  <AiImageGenerator category={uploadCategory} onSaved={showSavedImage} />
                </div>
              ) : <div className="mt-4 grid min-w-0 gap-4 @min-[680px]:grid-cols-[minmax(0,1fr)_minmax(0,1.35fr)]">
                {sourceMode === 'file' ? <Dropzone
                  className="min-w-0"
                  accept={['image/jpeg', 'image/png', 'image/webp']}
                  maxSizeMb={12}
                  label="Arrastra o elige una imagen"
                  hint="JPG, PNG o WebP · se convierte a WebP al subir"
                  onSelect={(next) => {
                    setFile(next);
                    if (!uploadAlt) setUploadAlt(next.name.replace(/\.[^.]+$/, '').replace(/[-_]/g, ' '));
                  }}
                /> : (
                  <div className="grid content-center gap-3 rounded-card border border-dashed border-brand-300 bg-brand-50/45 p-5">
                    <div className="flex size-11 items-center justify-center rounded-field bg-white text-brand-700 shadow-e1"><Link2 className="size-5" /></div>
                    <Input label="URL pública de la imagen" type="url" value={sourceUrl} onChange={(event) => setSourceUrl(event.target.value)} placeholder="https://sitio.com/imagen.jpg" hint="HTTPS · JPG, PNG o WebP · máximo 5 MB" />
                    <p className="text-xs leading-5 text-ink-muted">La descargamos y validamos antes de guardarla. Tus productos no dependerán de que el sitio externo siga disponible.</p>
                  </div>
                )}
                <div className="grid min-w-0 content-start gap-4">
                  <div className="grid min-w-0 gap-4">
                    <Input label="Texto alternativo" value={uploadAlt} onChange={(event) => setUploadAlt(event.target.value)} placeholder="Ej. Bowl de pollo con palta" hint="Describe la imagen para accesibilidad y búsquedas." />
                    <Select id="upload-category" label="Categoría" value={uploadCategory} onChange={(event) => setUploadCategory(event.target.value)}>{UPLOAD_CATEGORIES.map((value) => <SelectOption key={value} value={value}>{MEDIA_CATEGORY_LABELS[value]}</SelectOption>)}</Select>
                  </div>
                  <div className="flex flex-col gap-2 rounded-field border border-line bg-surface-muted/55 p-3 sm:flex-row sm:items-center sm:justify-between">
                    <p className="text-xs leading-5 text-ink-muted">Se optimiza a WebP, máximo 1200 px. Podrás reemplazarla sin romper los productos que la usan.</p>
                    <Button
                      className="shrink-0 sm:min-w-32"
                      disabled={sourceMode === 'file' ? !file || !uploadAlt.trim() : !sourceUrl.trim() || !uploadAlt.trim()}
                      isLoading={busy}
                      leftIcon={sourceMode === 'file' ? <Upload className="size-4" /> : <Link2 className="size-4" />}
                      onClick={() => void (sourceMode === 'file' ? upload() : importFromUrl())}
                    >
                      {sourceMode === 'file' ? 'Subir imagen' : 'Importar imagen'}
                    </Button>
                  </div>
                </div>
              </div>}
              {sourceMode === 'file' && previewUrl && (
                <div className="mt-4 grid min-w-0 gap-4 rounded-card border border-line bg-surface-muted/35 p-3.5 @min-[560px]:grid-cols-[minmax(0,240px)_minmax(0,1fr)]">
                  <div className="overflow-hidden rounded-card bg-surface-muted shadow-inner" style={{ aspectRatio: uploadAspect }}>
                    <img src={previewUrl} alt="Vista previa del recorte" className="size-full object-cover" style={{ objectPosition: `${focusX}% ${focusY}%` }} />
                  </div>
                  <div className="grid gap-4">
                    <p className="flex items-center gap-2 text-sm font-black text-ink"><Crop className="size-4 text-brand-700" /> Ajusta el recorte antes de subir</p>
                    <Select id="upload-aspect" label="Formato" value={uploadAspect} onChange={(event) => setUploadAspect(event.target.value)}>
                      <SelectOption value="1">Cuadrada · ingredientes</SelectOption><SelectOption value="1.333333">4:3 · productos</SelectOption><SelectOption value="1.777778">16:9 · banners</SelectOption>
                    </Select>
                    <label className="block text-xs font-semibold text-ink-muted">Enfoque horizontal<input aria-label="Enfoque horizontal" className="mt-2 w-full accent-brand-600" type="range" min="0" max="100" value={focusX} onChange={(event) => setFocusX(Number(event.target.value))} /></label>
                    <label className="block text-xs font-semibold text-ink-muted">Enfoque vertical<input aria-label="Enfoque vertical" className="mt-2 w-full accent-brand-600" type="range" min="0" max="100" value={focusY} onChange={(event) => setFocusY(Number(event.target.value))} /></label>
                    <p className="text-xs text-ink-muted">Se convertirá a WebP y se optimizará localmente antes de enviarse al servidor.</p>
                  </div>
                </div>
              )}
            </FormSection>
          </div>

          {section === 'health' && (
            <FormSection title="Salud de la biblioteca" icon={ShieldCheck} density="compact" headingLevel={2} className="min-w-0">
              {healthError ? (
                <LoadError title="No pudimos revisar la biblioteca" message={healthError} onRetry={() => void loadHealth()} />
              ) : health ? (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs text-ink-muted">Última revisión {formatRelative(health.checkedAt)}</p>
                    <Badge variant="neutral">{health.totals.active} activas · {health.totals.drafts} en borrador</Badge>
                  </div>
                  <dl className="mt-3 grid grid-cols-2 gap-2 @min-[680px]:grid-cols-3 @min-[920px]:grid-cols-5">
                    {[
                      { label: 'Sin texto alternativo', value: health.withoutAlt.count },
                      { label: 'Sin uso', value: health.unused.count },
                      { label: 'Duplicados', value: health.duplicateGroups.length },
                      { label: 'Archivos faltantes', value: health.missingFiles.length },
                      { label: 'Huérfanos en disco', value: health.orphanFiles.length },
                    ].map(({ label, value }) => (
                      <div key={label} className="rounded-card border border-line bg-surface p-3">
                        <dt className="text-xs font-semibold text-ink-muted">{label}</dt>
                        <dd className="mt-1 text-xl font-extrabold tabular-nums text-ink">{value}</dd>
                      </div>
                    ))}
                  </dl>
                  {(health.withoutAlt.count || health.missingFiles.length || health.orphanFiles.length) ? (
                    <p className="mt-3 flex items-center gap-2 text-sm text-amber-800">
                      <AlertTriangle aria-hidden="true" className="size-4 shrink-0" /> Hay incidencias que requieren revisión del superadmin.
                    </p>
                  ) : (
                    <p className="mt-3 flex items-center gap-2 text-sm text-brand-800">
                      <CheckCircle2 aria-hidden="true" className="size-4 shrink-0" /> Sin incidencias críticas.
                    </p>
                  )}
                </>
              ) : (
                <p role="status" className="text-sm text-ink-muted">Revisando la biblioteca…</p>
              )}
            </FormSection>
          )}
        </div>
      </ResponsiveSectionNav>

      <Menu
        anchorEl={assetMenu?.anchor ?? null}
        open={Boolean(assetMenu)}
        onClose={() => setAssetMenu(null)}
        slotProps={{ list: { 'aria-label': 'Acciones de la imagen' } }}
      >
        {assetMenu && [
          <MenuItem key="status" sx={{ minHeight: 44, gap: 1.5 }} onClick={() => {
            const { asset } = assetMenu;
            const approved = asset.reviewStatus === 'APPROVED';
            setAssetMenu(null);
            void run(() => mediaAdminApi.setStatus(asset.id, approved ? 'DRAFT' : 'APPROVED'), approved ? 'Imagen pasada a borrador' : 'Imagen aprobada', asset.id);
          }}>
            <ShieldCheck aria-hidden="true" className="size-4" />
            {assetMenu.asset.reviewStatus === 'APPROVED' ? 'Revisar' : 'Aprobar'}
          </MenuItem>,
          <MenuItem key="replace" disabled={!replaceableUsageCount(assetMenu.asset)} sx={{ minHeight: 44, gap: 1.5 }} onClick={() => {
            setReplacing(assetMenu.asset);
            setAssetMenu(null);
            setReplacementId('');
            setCandidateQuery('');
            setCandidates([]);
          }}>
            <Link2 aria-hidden="true" className="size-4" /> Reemplazar
          </MenuItem>,
          <MenuItem key="trash" sx={{ minHeight: 44, gap: 1.5, color: 'error.dark' }} onClick={() => {
            const { asset } = assetMenu;
            setAssetMenu(null);
            void sendToTrash(asset);
          }}>
            <Trash2 aria-hidden="true" className="size-4" /> Enviar a la papelera
          </MenuItem>,
        ]}
      </Menu>

      <Modal
        isOpen={editing !== null}
        onClose={() => setEditing(null)}
        title="Editar información de la imagen"
        description="Una descripción clara mejora la accesibilidad y ayuda a encontrar el recurso después."
        icon={Pencil}
        eyebrow="Contenido visual"
        maxWidth="sm"
        headerAside={editing && <img src={editing.url} alt="" className="hidden size-16 rounded-card border-2 border-white object-cover shadow-e2 sm:block" />}
        actions={<><Button variant="outline" disabled={busy} onClick={() => setEditing(null)}>Cancelar</Button><Button isLoading={busy} disabled={!editAlt.trim()} onClick={() => editing && void run(() => mediaAdminApi.update(editing.id, { altText: editAlt.trim(), category: editCategory, reviewStatus: editStatus }).then(() => setEditing(null)), 'Imagen actualizada')}>Guardar cambios</Button></>}
      >
        <div className="grid gap-5 sm:grid-cols-[130px_1fr]">
          <div className="min-w-0 overflow-hidden rounded-card border border-line bg-surface-muted shadow-e1"><div className="aspect-square">{editing && <img src={editing.url} alt={editAlt} className="size-full object-cover" />}</div><p className="border-t border-line px-2 py-2 text-label-xs wrap-anywhere text-ink-muted">{editing?.originalName}</p></div>
          <div className="grid content-start gap-4"><Input label="Texto alternativo" value={editAlt} onChange={(event) => setEditAlt(event.target.value)} hint="Describe lo importante de la foto, sin comenzar con “imagen de”." /><Select id="edit-media-category" label="Categoría" value={editCategory} onChange={(event) => setEditCategory(event.target.value)}>{CATEGORIES.map((value) => <SelectOption key={value} value={value}>{value}</SelectOption>)}</Select></div>
        </div>
      </Modal>
      <Modal
        isOpen={replacing !== null}
        onClose={() => setReplacing(null)}
        title="Reemplazar referencias"
        description="Revisa el cambio antes de actualizar los usos de catálogo e inventario."
        icon={Link2}
        eyebrow={`${replacing ? replaceableUsageCount(replacing) : 0} usos vinculados`}
        maxWidth="md"
        disableBackdropClose
        actions={<><Button variant="outline" disabled={busy} onClick={() => setReplacing(null)}>Cancelar</Button><Button disabled={!replacementId} isLoading={busy} onClick={() => replacing && replacementId && void run(() => mediaAdminApi.replace(replacing.id, Number(replacementId)).then(() => setReplacing(null)), 'Referencias reemplazadas')}>Reemplazar referencias</Button></>}
      >
        <div className="grid gap-4">
          <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3 rounded-card border border-line bg-surface-muted/50 p-3">
            <div className="min-w-0"><p className="mb-2 text-label-xs font-bold uppercase tracking-[.08em] text-ink-muted">Imagen actual</p><div className="aspect-[4/3] overflow-hidden rounded-field bg-white">{replacing && <img src={replacing.url} alt={replacing.altText ?? ''} className="size-full object-cover" />}</div><p className="mt-2 text-xs font-semibold wrap-anywhere text-ink">{replacing?.altText || replacing?.originalName}</p></div>
            <div className="grid size-9 place-items-center rounded-full bg-white text-brand-700 shadow-e1"><ArchiveRestore className="size-4" /></div>
            <div className="min-w-0"><p className="mb-2 text-label-xs font-bold uppercase tracking-[.08em] text-ink-muted">Imagen nueva</p><div className="aspect-[4/3] overflow-hidden rounded-field border border-dashed border-line bg-white">{replacementAsset ? <img src={replacementAsset.url} alt={replacementAsset.altText ?? ''} className="size-full object-cover" /> : <span className="grid size-full place-items-center text-center text-xs text-ink-muted">Selecciona<br />un recurso</span>}</div><p className="mt-2 text-xs font-semibold wrap-anywhere text-ink">{replacementAsset?.altText || replacementAsset?.originalName || 'Sin seleccionar'}</p></div>
          </div>
          {/* El sustituto se busca en el servidor: casi nunca esta en la misma
              pagina que la imagen que se quiere jubilar. */}
          <Input label="Buscar el recurso nuevo" value={candidateQuery} onChange={(event) => { setCandidateQuery(event.target.value); setReplacementId(''); }} placeholder="Nombre o descripción" hint="Se listan las 50 coincidencias más recientes." />
          <Select id="replacement" label="Imagen nueva" wrapValue value={replacementId} onChange={(event) => setReplacementId(Number(event.target.value))}>
            <SelectOption value="">{candidates.length ? 'Selecciona un recurso' : 'Sin coincidencias'}</SelectOption>
            {candidates.map((asset) => <SelectOption key={asset.id} value={asset.id}>{asset.altText ?? asset.originalName}</SelectOption>)}
          </Select>
        </div>
      </Modal>
    </div>
  );
};

export default MediaLibraryPage;
