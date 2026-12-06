import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { Link, useBeforeUnload, useBlocker, useSearchParams } from 'react-router-dom';
import {
  ArrowDown,
  ArrowUp,
  BookOpen,
  CalendarClock,
  Download,
  Eye,
  Globe,
  History,
  Image,
  LayoutTemplate,
  Link2,
  ListOrdered,
  MoreHorizontal,
  Plus,
  RefreshCw,
  Save,
  Search,
  Sparkles,
  Star,
  Trash2,
  Upload,
} from 'lucide-react';
import toast from '@components/mui/MuiToast';
import { AdminPageHeader } from '@features/admin/components/AdminPageHeader';
import { ModuleLoader, TableLoader } from '@components/common/PageLoader';
import { LoadError } from '@components/common/LoadError';
import { Alert } from '@components/ui/Alert';
import { Badge } from '@components/ui/Badge';
import { Button } from '@components/ui/Button';
import { Dropdown } from '@components/ui/Dropdown';
import { FormGrid, FormSection, FormStack } from '@components/ui/FormSection';
import { Input } from '@components/ui/Input';
import { Textarea } from '@components/ui/Textarea';
import { Switch } from '@components/ui/Switch';
import { Select, SelectOption } from '@components/ui/Select';
import { Modal } from '@components/ui/Modal';
import { ResponsiveSectionNav } from '@components/ui/ResponsiveSectionNav';
import { useConfirm } from '@components/ui/ConfirmDialog';
import { ROUTES } from '@constants/routes';
import { cn } from '@lib/cn';
import { toDateTimeLocal } from '@lib/format';
import { getApiErrorMessage } from '@services/api/client';
import { HomeEditorial } from '@features/home/components/HomeLearningContent';
import { catalogApi } from '@features/catalog/services/catalog.service';
import type { Product } from '@features/catalog/types';
import { useStorefront } from '@features/home/content/StorefrontContext';
import { storefrontApi, type StorefrontAdminState, type StorefrontHistoryEntry, type StorefrontState } from '@features/home/content/storefront.service';
import { storefrontSchema, type StorefrontContent } from '@features/home/content/storefront.schema';
import { MediaPicker } from '../components/MediaPicker';
import { CustomCakeImageSettings } from '../components/CustomCakeImageSettings';

const TABS = [
  { id: 'sections', label: 'Secciones y orden', icon: ListOrdered, group: 'Portada' },
  { id: 'hero', label: 'Presentación', icon: LayoutTemplate, group: 'Portada' },
  { id: 'benefits', label: 'Beneficios', icon: Sparkles, group: 'Portada' },
  { id: 'links', label: 'Enlaces y destinos', icon: Link2, group: 'Portada' },
  { id: 'featured', label: 'Destacados', icon: Star, group: 'Portada' },
  { id: 'abc', label: 'El ABC del pedido', icon: BookOpen, group: 'Guía y servicios' },
  { id: 'walkthrough', label: 'Personalizador', icon: Image, group: 'Guía y servicios' },
  { id: 'choices', label: 'Opciones de compra', icon: LayoutTemplate, group: 'Guía y servicios' },
  { id: 'extras', label: 'Otros servicios', icon: LayoutTemplate, group: 'Guía y servicios' },
  { id: 'faqs', label: 'Preguntas frecuentes', icon: BookOpen, group: 'Guía y servicios' },
  { id: 'guide', label: 'Guía completa', icon: BookOpen, group: 'Guía y servicios' },
  { id: 'seo', label: 'Buscadores y enlaces', icon: Search, group: 'Visibilidad' },
] as const;
const SECTION_GROUPS = ['Portada', 'Guía y servicios', 'Visibilidad'].map((label) => ({
  label,
  items: TABS.filter((tab) => tab.group === label).map(({ id, label: name, icon }) => ({ value: id, label: name, icon })),
}));
const PAGE_HEADER = { className: 'mb-0', eyebrow: 'Contenido y ayuda', title: 'Contenido del inicio', icon: LayoutTemplate };
type TabId = (typeof TABS)[number]['id'];
type LinkAction = StorefrontContent['quickLinks'][number]['action'];
type Copy = { title: string; description: string; label?: string };
const FIELD_LABELS: Record<string, string> = {
  sections: 'Secciones',
  hero: 'Presentación',
  abc: 'ABC del pedido',
  walkthrough: 'Personalizador',
  choices: 'Opciones de compra',
  extras: 'Otros servicios',
  faqs: 'Preguntas frecuentes',
  guide: 'Guía',
  seo: 'Buscadores',
  benefits: 'Beneficios',
  quickLinks: 'Enlaces rápidos',
  featuredProductIds: 'Productos destacados',
  title: 'Título',
  description: 'Descripción',
  imageUrl: 'Imagen',
  imageAlt: 'Descripción de imagen',
  label: 'Texto del enlace',
  videoUrl: 'Video',
  question: 'Pregunta',
  answer: 'Respuesta',
  steps: 'Pasos',
  homeTitle: 'Título SEO del inicio',
  homeDescription: 'Descripción SEO del inicio',
  guideTitle: 'Título SEO de la guía',
  guideDescription: 'Descripción SEO de la guía',
  socialImageUrl: 'Imagen para compartir',
};
const CopyFields = ({
  value,
  onChange,
}: {
  value: Copy;
  onChange: (patch: Partial<Copy>) => void;
}) => (
  <FormStack>
    <Input
      label="Título"
      value={value.title}
      maxLength={100}
      required
      onChange={(e) => onChange({ title: e.target.value })}
    />
    <Textarea
      label="Descripción"
      value={value.description}
      maxLength={700}
      rows={3}
      required
      onChange={(e) => onChange({ description: e.target.value })}
    />
    {value.label !== undefined && (
      <Input
        label="Texto del enlace"
        value={value.label}
        maxLength={60}
        required
        onChange={(e) => onChange({ label: e.target.value })}
      />
    )}
  </FormStack>
);

const HomeContentPage = () => {
  const { replace } = useStorefront();
  const confirm = useConfirm();
  const [params, setParams] = useSearchParams();
  const requested = params.get('tab');
  const tab: TabId = TABS.find((item) => item.id === requested)?.id ?? 'sections';
  const [saved, setSaved] = useState<StorefrontState | null>(null);
  const [draft, setDraft] = useState<StorefrontContent | null>(null);
  const [savedContent, setSavedContent] = useState<string | null>(null);
  const [draftStatus, setDraftStatus] = useState<'DRAFT' | 'SCHEDULED' | null>(null);
  const [publishAt, setPublishAt] = useState('');
  const [savedPublishAt, setSavedPublishAt] = useState('');
  const [history, setHistory] = useState<StorefrontHistoryEntry[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [products, setProducts] = useState<Product[]>([]);
  const importInput = useRef<HTMLInputElement>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [issues, setIssues] = useState<string[]>([]);
  const [preview, setPreview] = useState(false);
  const [scheduleValue, setScheduleValue] = useState<string | null>(null);
  const errorSummary = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!error) return;
    errorSummary.current?.scrollIntoView({ block: 'center' });
    errorSummary.current?.focus({ preventScroll: true });
  }, [error]);
  const dirty = Boolean((draft && savedContent && JSON.stringify(draft) !== savedContent) || publishAt !== savedPublishAt);
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      dirty && !saving && currentLocation.pathname !== nextLocation.pathname,
  );
  useBeforeUnload(
    useCallback(
      (event: BeforeUnloadEvent) => {
        if (dirty) {
          event.preventDefault();
          event.returnValue = '';
        }
      },
      [dirty],
    ),
  );

  const applyEditorState = useCallback(({ published, draft: storedDraft }: StorefrontAdminState) => {
    const content = storedDraft?.content ?? published.content;
    const scheduledAt = toDateTimeLocal(storedDraft?.publishAt);
    setSaved(published);
    setDraft(structuredClone(content));
    setSavedContent(JSON.stringify(content));
    setDraftStatus(storedDraft?.status ?? null);
    setPublishAt(scheduledAt);
    setSavedPublishAt(scheduledAt);
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    setIssues([]);
    try {
      const state = await storefrontApi.getAdmin();
      applyEditorState(state);
      replace(state.published);
    } catch (cause) {
      setError(getApiErrorMessage(cause));
    } finally {
      setLoading(false);
    }
  }, [applyEditorState, replace]);
  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => {
    if (tab !== 'featured' || products.length > 0) return;
    void catalogApi.getProducts({ sort: 'RECOMMENDED' }).then(setProducts).catch(() => setProducts([]));
  }, [products.length, tab]);

  const update = (mutate: (content: StorefrontContent) => void) =>
    setDraft((current) => {
      if (!current) return current;
      const next = structuredClone(current);
      mutate(next);
      return next;
    });
  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (!draft || !saved || saving || !dirty) return;
    const parsed = storefrontSchema.safeParse(draft);
    if (!parsed.success) {
      const first = String(parsed.error.issues[0]?.path[0]);
      if (TABS.some((item) => item.id === first)) setParams({ tab: first }, { replace: true });
      setIssues(
        parsed.error.issues.map(
          (issue) =>
            `${issue.path.map((part) => (typeof part === 'number' ? `Elemento ${part + 1}` : (FIELD_LABELS[part] ?? 'Campo'))).join(' → ')}: ${issue.message}`,
        ),
      );
      setError('Revisa los campos indicados antes de publicar.');
      return;
    }
    setSaving(true);
    setError(null);
    setIssues([]);
    try {
      const state = await storefrontApi.saveDraft({
        content: parsed.data,
        version: saved.version,
        publishAt: publishAt ? new Date(publishAt).toISOString() : null,
      });
      applyEditorState(state);
      toast.success(publishAt ? 'Borrador guardado y publicación programada.' : 'Borrador guardado. Publícalo cuando lo hayas revisado.');
    } catch (cause) {
      setError(getApiErrorMessage(cause));
    } finally {
      setSaving(false);
    }
  };
  const publish = async () => {
    if (!draft || saving || dirty || !draftStatus) return;
    setSaving(true);
    setError(null);
    try {
      const state = await storefrontApi.publishDraft(crypto.randomUUID());
      applyEditorState({ published: state, draft: null });
      replace(state);
      toast.success('Contenido publicado. La portada y la guía ya están actualizadas.');
    } catch (cause) {
      setError(getApiErrorMessage(cause));
    } finally {
      setSaving(false);
    }
  };
  const discard = async () => {
    if (!(await confirm({ title: 'Descartar borrador', message: 'Se eliminará el borrador guardado y se conservará la versión publicada.', confirmLabel: 'Descartar borrador' })).confirmed) return;
    setSaving(true);
    try {
      const state = await storefrontApi.discardDraft();
      applyEditorState(state);
      replace(state.published);
      toast.success('Borrador descartado.');
    } catch (cause) { setError(getApiErrorMessage(cause)); }
    finally { setSaving(false); }
  };
  const loadHistory = async () => {
    setHistoryLoading(true);
    try { setHistory(await storefrontApi.history(30)); }
    catch (cause) { setError(getApiErrorMessage(cause)); }
    finally { setHistoryLoading(false); }
  };
  const rollback = async (entry: StorefrontHistoryEntry) => {
    if (!(await confirm({ title: 'Restaurar versión', message: 'Se publicará una nueva versión con el contenido seleccionado.', confirmLabel: 'Restaurar y publicar' })).confirmed) return;
    setSaving(true);
    try {
      const state = await storefrontApi.rollback(entry.id, crypto.randomUUID());
      applyEditorState({ published: state, draft: null });
      replace(state);
      toast.success('Versión restaurada y publicada.');
      await loadHistory();
    } catch (cause) { setError(getApiErrorMessage(cause)); }
    finally { setSaving(false); }
  };
  const exportContent = () => {
    if (!draft) return;
    const blob = new Blob([JSON.stringify(draft, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `misky-portada-v${saved?.version ?? 'borrador'}.json`;
    anchor.click();
    URL.revokeObjectURL(url);
  };
  const importContent = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      const parsed = storefrontSchema.safeParse(JSON.parse(await file.text()));
      if (!parsed.success) throw new Error('El archivo no coincide con el esquema de contenido de la portada.');
      setDraft(structuredClone(parsed.data));
      setError(null);
      toast.success('Contenido importado como borrador local. Guárdalo para persistirlo.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudo importar el contenido.');
    }
  };
  const reload = async () => {
    if (
      dirty &&
      !(
        await confirm({
          title: 'Recargar contenido guardado',
          message: 'Se perderán los cambios que todavía no has guardado.',
          confirmLabel: 'Descartar y recargar',
        })
      ).confirmed
    )
      return;
    await load();
  };
  const moveSection = (index: number, delta: number) =>
    update((next) => {
      const target = index + delta;
      if (target < 0 || target >= next.sections.length) return;
      [next.sections[index], next.sections[target]] = [next.sections[target], next.sections[index]];
    });

  const moveHeroSlide = (index: number, delta: number) =>
    update((next) => {
      const target = index + delta;
      if (target < 0 || target >= next.hero.slides.length) return;
      [next.hero.slides[index], next.hero.slides[target]] = [next.hero.slides[target], next.hero.slides[index]];
    });

  if (loading) return <div className="grid min-w-0 gap-3"><AdminPageHeader {...PAGE_HEADER} /><ModuleLoader /></div>;
  if (!draft || !saved)
    return (
      <div className="grid min-w-0 gap-3">
        <AdminPageHeader {...PAGE_HEADER} />
        <LoadError title="No pudimos cargar el contenido del inicio" message={error ?? 'Reintenta la consulta.'} onRetry={() => void load()} />
      </div>
    );

  const statusLabel = dirty ? 'Cambios sin guardar'
    : draftStatus === 'SCHEDULED' ? 'Publicación programada'
      : draftStatus === 'DRAFT' ? 'Borrador guardado' : 'Contenido publicado';

  return (
    <div className="grid min-w-0 gap-3 sm:gap-4">
      <AdminPageHeader
        {...PAGE_HEADER}
        action={
          <>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setPreview(true)}
              leftIcon={<Eye aria-hidden="true" className="size-4" />}
            >
              Vista previa
            </Button>
            <Button
              component={Link}
              to={ROUTES.home}
              variant="outline"
              size="sm"
              leftIcon={<Globe aria-hidden="true" className="size-4" />}
            >
              Ver inicio
            </Button>
          </>
        }
        toolbar={
          <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
            <div role="status" className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
              <Badge variant={dirty ? 'warning' : draftStatus ? 'brand' : 'neutral'}>{statusLabel}</Badge>
              <span className="text-xs text-ink-muted">Versión {saved.version}</span>
              {draftStatus === 'SCHEDULED' && savedPublishAt && (
                <span className="text-xs text-ink-muted">
                  {new Date(savedPublishAt).toLocaleString('es-PE', { dateStyle: 'medium', timeStyle: 'short' })}
                </span>
              )}
              {!draftStatus && saved.updatedAt && (
                <time dateTime={saved.updatedAt} className="hidden text-xs text-ink-muted min-[600px]:inline">
                  Publicado el {new Date(saved.updatedAt).toLocaleString('es-PE', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Lima' })}
                </time>
              )}
            </div>
            <Dropdown
              trigger={<><MoreHorizontal aria-hidden="true" className="size-4" /><span className="sr-only min-[480px]:not-sr-only min-[480px]:ml-1.5">Más acciones</span></>}
              align="right"
              className="[&>button]:min-w-11 [&>button]:px-3"
              disabled={saving}
              items={[
                { label: 'Programar publicación', icon: CalendarClock, onClick: () => setScheduleValue(publishAt) },
                { label: 'Historial', icon: History, onClick: () => { setHistoryOpen(true); void loadHistory(); } },
                { label: 'Recargar', icon: RefreshCw, onClick: () => void reload() },
                { label: 'Exportar JSON', icon: Download, onClick: exportContent },
                { label: 'Importar JSON', icon: Upload, onClick: () => importInput.current?.click() },
                ...(draftStatus ? [{ label: 'Descartar borrador', icon: Trash2, danger: true, onClick: () => void discard() }] : []),
              ]}
            />
            <input ref={importInput} type="file" accept="application/json,.json" className="hidden" onChange={(event) => void importContent(event)} />
          </div>
        }
      />
      {error && (
        <div className="outline-none" ref={errorSummary} tabIndex={-1}>
          <Alert variant="danger" title={error}>
            {issues.length > 0 && (
              <ul className="mt-2 list-inside list-disc text-sm">
                {issues.slice(0, 8).map((issue) => (
                  <li key={issue}>{issue}</li>
                ))}
              </ul>
            )}
          </Alert>
        </div>
      )}
      <ResponsiveSectionNav
        variant="sidebar"
        navigationLabel="Editar contenido"
        label="Sección del contenido"
        value={tab}
        groups={SECTION_GROUPS}
        onChange={(value) => {
          if (value === tab) return;
          setParams({ tab: value }, { replace: true });
          window.scrollTo({ top: 0, behavior: 'instant' });
        }}
      >
        <form id="home-content-form" onSubmit={(event) => void save(event)} className="@container min-w-0">
          <fieldset disabled={saving} className="min-w-0 space-y-4">
            {tab === 'sections' && (
              <FormSection
                title="Secciones de la portada"
                description="Usa las flechas para ordenar los bloques y el interruptor para mostrar cada uno."
                icon={ListOrdered}
                density="compact"
              >
                <p className="mb-4 text-xs leading-relaxed text-ink-muted">
                  La presentación siempre va primero. La guía de compra conserva su enlace si ocultas un bloque.
                </p>
                <div className="space-y-4">
                  {draft.sections.map((section, i) => (
                    <article
                      key={section.id}
                      className="rounded-card border border-line bg-surface-muted/40 p-4 sm:p-5"
                    >
                      <div className="mb-5 flex items-center justify-between gap-3">
                        <span className="text-xs font-bold uppercase tracking-wide text-brand-700">
                          {i + 1}.{' '}
                          {section.id === 'contact'
                            ? 'Ayuda y contacto'
                            : (TABS.find((item) => item.id === section.id)?.label ??
                              (section.id === 'featured'
                                ? 'Productos destacados'
                                : 'Preguntas frecuentes'))}
                        </span>
                        <div className="flex gap-2">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            aria-label={`Subir ${section.title}`}
                            disabled={i === 0}
                            onClick={() => moveSection(i, -1)}
                          >
                            <ArrowUp className="size-4" />
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            aria-label={`Bajar ${section.title}`}
                            disabled={i === draft.sections.length - 1}
                            onClick={() => moveSection(i, 1)}
                          >
                            <ArrowDown className="size-4" />
                          </Button>
                        </div>
                      </div>
                      <FormStack>
                        <Switch
                          label={`Mostrar ${section.title}`}
                          checked={section.enabled}
                          onChange={(enabled) =>
                            update((next) => {
                              next.sections[i].enabled = enabled;
                            })
                          }
                        />
                        <Input
                          label="Encabezado de la sección"
                          value={section.title}
                          maxLength={120}
                          required
                          onChange={(e) =>
                            update((next) => {
                              next.sections[i].title = e.target.value;
                            })
                          }
                        />
                        <Textarea
                          label="Introducción de la sección"
                          value={section.description}
                          rows={2}
                          maxLength={500}
                          required
                          onChange={(e) =>
                            update((next) => {
                              next.sections[i].description = e.target.value;
                            })
                          }
                        />
                      </FormStack>
                    </article>
                  ))}
                </div>
              </FormSection>
            )}
            {tab === 'hero' && (
              <FormSection density="compact"
                title="Presentación principal"
                description="Explica qué ofreces y ayuda al cliente a elegir su primer paso."
                icon={LayoutTemplate}
              >
                <FormStack>
                  <Input
                    label="Texto superior"
                    value={draft.hero.eyebrow}
                    maxLength={70}
                    required
                    onChange={(e) =>
                      update((next) => {
                        next.hero.eyebrow = e.target.value;
                      })
                    }
                  />
                  <Input
                    label="Título de la promoción"
                    value={draft.hero.title}
                    maxLength={130}
                    required
                    onChange={(e) =>
                      update((next) => {
                        next.hero.title = e.target.value;
                      })
                    }
                  />
                  <Textarea
                    label="Descripción principal"
                    value={draft.hero.description}
                    rows={3}
                    maxLength={500}
                    required
                    onChange={(e) =>
                      update((next) => {
                        next.hero.description = e.target.value;
                      })
                    }
                  />
                  <FormGrid>
                    <Input
                      label="Botón para personalizar"
                      value={draft.hero.primaryLabel}
                      maxLength={60}
                      required
                      onChange={(e) =>
                        update((next) => {
                          next.hero.primaryLabel = e.target.value;
                        })
                      }
                    />
                    <Input
                      label="Botón del catálogo"
                      value={draft.hero.secondaryLabel}
                      maxLength={60}
                      required
                      onChange={(e) =>
                        update((next) => {
                          next.hero.secondaryLabel = e.target.value;
                        })
                      }
                    />
                  </FormGrid>
                  <FormGrid>
                    <Select
                      label="Destino del botón principal"
                      value={draft.hero.primaryAction}
                      onChange={(e) => update((next) => { next.hero.primaryAction = e.target.value as typeof next.hero.primaryAction; })}
                    >
                      <SelectOption value="custom">Personalizador</SelectOption>
                      <SelectOption value="catalog">Catálogo</SelectOption>
                      <SelectOption value="business">Empresas</SelectOption>
                      <SelectOption value="guide">Guía</SelectOption>
                    </Select>
                    <Select
                      label="Destino del botón secundario"
                      value={draft.hero.secondaryAction}
                      onChange={(e) => update((next) => { next.hero.secondaryAction = e.target.value as typeof next.hero.secondaryAction; })}
                    >
                      <SelectOption value="catalog">Catálogo</SelectOption>
                      <SelectOption value="custom">Personalizador</SelectOption>
                      <SelectOption value="coverage">Cobertura</SelectOption>
                      <SelectOption value="guide">Guía</SelectOption>
                    </Select>
                  </FormGrid>
                  <MediaPicker
                    label="Imagen de presentación"
                    category="marketing"
                    layout="stacked"
                    aspect={16 / 9}
                    hint="Usa una imagen panorámica 16:9 para conservar el encuadre en desktop y móvil."
                    value={draft.hero.imageUrl}
                    altText={draft.hero.imageAlt}
                    onChange={({ url, altText }) =>
                      update((next) => {
                        next.hero.imageUrl = url;
                        next.hero.imageAlt = altText;
                      })
                    }
                  />
                  <Input
                    label="Descripción accesible de la imagen principal"
                    value={draft.hero.imageAlt}
                    maxLength={180}
                    required
                    onChange={(e) =>
                      update((next) => {
                        next.hero.imageAlt = e.target.value;
                      })
                    }
                  />
                  <div className="space-y-4 border-t border-line pt-5">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div><p className="text-sm font-semibold text-ink">Promociones del carrusel</p><p className="text-xs text-ink-muted">Ordena, oculta o elimina las imágenes. Máximo 4 promociones adicionales.</p></div>
                      <Button type="button" variant="outline" size="sm" disabled={draft.hero.slides.length >= 4} onClick={() => update((next) => { next.hero.slides.push({ enabled: true, eyebrow: '', title: '', description: '', imageUrl: next.hero.imageUrl, imageAlt: next.hero.imageAlt }); })}><Plus className="mr-1 size-4" />Agregar promoción</Button>
                    </div>
                    {draft.hero.slides.map((slide, i) => (
                      <article key={i} className="space-y-4 rounded-card border border-line bg-surface-muted/40 p-4">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div>
                            <span className="text-xs font-bold uppercase tracking-wide text-brand-700">Promoción {i + 1}</span>
                            <p className="mt-1 text-xs text-ink-muted">{slide.enabled === false ? 'Oculta en la portada' : 'Visible en la portada'}</p>
                          </div>
                          <div className="flex items-center gap-1">
                            <Button type="button" variant="ghost" size="sm" aria-label={`Subir promoción ${i + 1}`} title="Subir" disabled={i === 0} onClick={() => moveHeroSlide(i, -1)}><ArrowUp className="size-4" /></Button>
                            <Button type="button" variant="ghost" size="sm" aria-label={`Bajar promoción ${i + 1}`} title="Bajar" disabled={i === draft.hero.slides.length - 1} onClick={() => moveHeroSlide(i, 1)}><ArrowDown className="size-4" /></Button>
                            <Button type="button" variant="ghost" size="sm" aria-label={`Eliminar promoción ${i + 1}`} title="Eliminar" disabled={draft.hero.slides.length <= 1} onClick={() => update((next) => { next.hero.slides.splice(i, 1); })}><Trash2 className="size-4" /></Button>
                          </div>
                        </div>
                        <Switch
                          checked={slide.enabled !== false}
                          label={slide.enabled === false ? 'Promoción pausada' : 'Promoción activa'}
                          description="Puedes ocultarla sin perder sus textos ni su imagen."
                          onChange={(enabled) => update((next) => { next.hero.slides[i].enabled = enabled; })}
                        />
                        <Input label="Texto superior" value={slide.eyebrow} maxLength={70} required onChange={(e) => update((next) => { next.hero.slides[i].eyebrow = e.target.value; })} />
                        <Input label="Título" value={slide.title} maxLength={130} required onChange={(e) => update((next) => { next.hero.slides[i].title = e.target.value; })} />
                        <Textarea label="Descripción" value={slide.description} maxLength={500} rows={2} required onChange={(e) => update((next) => { next.hero.slides[i].description = e.target.value; })} />
                        <MediaPicker label="Imagen" category="marketing" layout="stacked" aspect={16 / 9} hint="Formato recomendado: banner panorámico 16:9 para desktop y móvil." value={slide.imageUrl} altText={slide.imageAlt} onChange={({ url, altText }) => update((next) => { next.hero.slides[i].imageUrl = url; next.hero.slides[i].imageAlt = altText; })} />
                        <Input label="Texto alternativo" value={slide.imageAlt} maxLength={180} required onChange={(e) => update((next) => { next.hero.slides[i].imageAlt = e.target.value; })} />
                      </article>
                    ))}
                  </div>
                </FormStack>
              </FormSection>
            )}
            {tab === 'benefits' && (
              <FormSection density="compact" title="Beneficios de la portada" description="Edita los tres mensajes de valor que aparecen bajo el carrusel." icon={Sparkles}>
                <FormStack>
                  {draft.benefits.map((benefit, i) => (
                    <article key={i} className="space-y-4 rounded-card border border-line bg-surface-muted/40 p-4">
                      <p className="text-xs font-bold uppercase tracking-wide text-brand-700">Beneficio {i + 1}</p>
                      <Select label="Icono" value={benefit.icon ?? 'cake'} onChange={(e) => update((next) => { next.benefits[i].icon = e.target.value as typeof next.benefits[number]['icon']; })}>
                        <SelectOption value="cake">Torta</SelectOption><SelectOption value="flame">Precio</SelectOption><SelectOption value="calendar">Calendario</SelectOption><SelectOption value="map-pin">Ubicación</SelectOption><SelectOption value="chef-hat">Chef</SelectOption><SelectOption value="truck">Entrega</SelectOption>
                      </Select>
                      <Input label="Título" value={benefit.title} maxLength={100} required onChange={(e) => update((next) => { next.benefits[i].title = e.target.value; })} />
                      <Textarea label="Descripción" value={benefit.description} maxLength={400} rows={2} required onChange={(e) => update((next) => { next.benefits[i].description = e.target.value; })} />
                    </article>
                  ))}
                </FormStack>
              </FormSection>
            )}
            {tab === 'links' && (
              <FormSection density="compact" title="Enlaces y destinos" description="Los destinos se eligen de una lista segura de rutas internas y WhatsApp." icon={Link2}>
                <FormStack>
                  {draft.quickLinks.map((item, i) => (
                    <article key={item.id} className="space-y-4 rounded-card border border-line bg-surface-muted/40 p-4">
                      <Input label={`Enlace ${i + 1}`} value={item.label} maxLength={60} required onChange={(e) => update((next) => { next.quickLinks[i].label = e.target.value; })} />
                      <Select label="Destino" value={item.action} onChange={(e) => update((next) => { next.quickLinks[i].action = e.target.value as typeof next.quickLinks[number]['action']; })}>
                        <SelectOption value="catalog">Catálogo</SelectOption><SelectOption value="custom">Personalizador</SelectOption><SelectOption value="business">Empresas</SelectOption><SelectOption value="plans">Cajas mensuales</SelectOption><SelectOption value="experiences">Experiencias QR</SelectOption><SelectOption value="coverage">Cobertura</SelectOption><SelectOption value="guide">Guía</SelectOption><SelectOption value="orders">Mis pedidos</SelectOption><SelectOption value="whatsapp">WhatsApp</SelectOption>
                      </Select>
                    </article>
                  ))}
                </FormStack>
              </FormSection>
            )}
            {tab === 'featured' && (
              <FormSection density="compact" title="Productos destacados" description="Selecciona hasta 12 productos publicados. Se mostrarán en el orden elegido; si no eliges ninguno se usan los más vendidos." icon={Star}>
                <FormStack>
                  <div className="grid gap-3 sm:grid-cols-2">
                    {products.map((product) => {
                      const checked = draft.featuredProductIds.includes(product.id);
                      return <label key={product.id} className="flex items-start gap-3 rounded-card border border-line p-3 text-sm"><input type="checkbox" checked={checked} onChange={() => update((next) => { next.featuredProductIds = checked ? next.featuredProductIds.filter((id) => id !== product.id) : [...next.featuredProductIds, product.id].slice(0, 12); })} /><span><strong className="block">{product.name}</strong><span className="text-xs text-ink-muted">{product.isAvailable ? 'Disponible' : 'No disponible'}</span></span></label>;
                    })}
                  </div>
                  {products.length === 0 && <Alert title="No se pudieron cargar los productos">Recarga la página para elegir productos publicados.</Alert>}
                  <p className="text-xs text-ink-muted">Seleccionados: {draft.featuredProductIds.length}/12. El catálogo seguirá verificando disponibilidad por sucursal.</p>
                </FormStack>
              </FormSection>
            )}
            {tab === 'abc' &&
              draft.abc.map((step, i) => (
                <FormSection density="compact" key={i} title={`${['A', 'B', 'C'][i]}. ${step.title}`}>
                  <CopyFields
                    value={step}
                    onChange={(patch) =>
                      update((next) => {
                        Object.assign(next.abc[i], patch);
                      })
                    }
                  />
                </FormSection>
              ))}
            {tab === 'walkthrough' &&
              draft.walkthrough.map((step, i) => (
                <FormSection density="compact"
                  key={i}
                  title={`0${i + 1}. ${step.title}`}
                  description="Utiliza una captura clara del personalizador. El texto alternativo describe su contenido."
                >
                  <FormStack>
                    <CopyFields
                      value={step}
                      onChange={(patch) =>
                        update((next) => {
                          Object.assign(next.walkthrough[i], patch);
                        })
                      }
                    />
                    <MediaPicker
                      label={`Captura del paso ${i + 1}`}
                      category="marketing"
                      layout="stacked"
                      value={step.imageUrl}
                      altText={step.imageAlt}
                      onChange={({ url, altText }) =>
                        update((next) => {
                          next.walkthrough[i].imageUrl = url;
                          next.walkthrough[i].imageAlt = altText;
                        })
                      }
                    />
                    <Input
                      label={`Descripción accesible de la captura ${i + 1}`}
                      value={step.imageAlt}
                      maxLength={180}
                      required
                      onChange={(e) =>
                        update((next) => {
                          next.walkthrough[i].imageAlt = e.target.value;
                        })
                      }
                    />
                  </FormStack>
                </FormSection>
              ))}
            {(tab === 'choices' || tab === 'extras') &&
              draft[tab].map((item, i) => (
                <FormSection density="compact"
                  key={i}
                  title={item.title}
                  description={
                    tab === 'choices'
                      ? [
                          'Destino: catálogo',
                          'Destino: personalizador de tortas',
                          'Destino: para empresas',
                        ][i]
                      : ['Destino: cajas mensuales', 'Destino: experiencias QR'][i]
                  }
                >
                  {(item.action ?? (tab === 'choices' ? ['catalog', 'custom', 'business'][i] : ['plans', 'experiences'][i])) === 'custom' && <CustomCakeImageSettings />}
                  <CopyFields
                    value={item}
                    onChange={(patch) =>
                      update((next) => {
                        Object.assign(next[tab][i], patch);
                      })
                    }
                  />
                  <Select
                    label="Destino del enlace"
                    value={item.action ?? (tab === 'choices' ? ['catalog', 'custom', 'business'][i] : ['plans', 'experiences'][i])}
                    onChange={(e) => update((next) => { next[tab][i].action = e.target.value as LinkAction; })}
                  >
                    <SelectOption value="catalog">Catálogo</SelectOption><SelectOption value="custom">Personalizador</SelectOption><SelectOption value="business">Empresas</SelectOption><SelectOption value="plans">Cajas mensuales</SelectOption><SelectOption value="experiences">Experiencias QR</SelectOption><SelectOption value="guide">Guía</SelectOption><SelectOption value="orders">Mis pedidos</SelectOption>
                  </Select>
                </FormSection>
              ))}
            {tab === 'faqs' && (
              <FormSection density="compact"
                title="Preguntas frecuentes"
                description="Se comparten entre el inicio y la guía. Mantén las respuestas alineadas con tus condiciones reales de compra."
                icon={BookOpen}
              >
                <FormStack>
                  {draft.faqs.map((faq, i) => (
                    <article
                      key={faq.id}
                      className="space-y-5 rounded-card border border-line bg-surface-muted/40 p-4 sm:p-5"
                    >
                      <div className="flex items-center justify-between gap-3">
                        <span className="text-sm font-semibold">Pregunta {i + 1}</span>
                        <Button
                          type="button"
                          variant="ghost"
                          aria-label={`Eliminar pregunta ${i + 1}`}
                          disabled={draft.faqs.length === 1}
                          onClick={() =>
                            update((next) => {
                              next.faqs.splice(i, 1);
                            })
                          }
                        >
                          <Trash2 className="size-4" />
                        </Button>
                      </div>
                      <Input
                        label={`Pregunta ${i + 1}`}
                        value={faq.question}
                        required
                        maxLength={180}
                        onChange={(e) =>
                          update((next) => {
                            next.faqs[i].question = e.target.value;
                          })
                        }
                      />
                      <Textarea
                        label={`Respuesta ${i + 1}`}
                        value={faq.answer}
                        required
                        maxLength={1400}
                        rows={4}
                        onChange={(e) =>
                          update((next) => {
                            next.faqs[i].answer = e.target.value;
                          })
                        }
                      />
                    </article>
                  ))}
                  <Button
                    type="button"
                    variant="outline"
                    disabled={draft.faqs.length >= 20}
                    onClick={() =>
                      update((next) => {
                        next.faqs.push({ id: crypto.randomUUID(), question: '', answer: '' });
                      })
                    }
                  >
                    <Plus className="mr-2 size-4" />
                    Agregar pregunta
                  </Button>
                </FormStack>
              </FormSection>
            )}
            {tab === 'guide' && (
              <>
                <FormSection density="compact"
                  title="Guía de compra"
                  description="Disponible sin iniciar sesión en /como-hacer-tu-pedido. Puedes agregar un enlace a un video propio, si lo tienes."
                >
                  <FormStack>
                    <Input
                      label="Título de la guía"
                      value={draft.guide.title}
                      maxLength={130}
                      required
                      onChange={(e) =>
                        update((next) => {
                          next.guide.title = e.target.value;
                        })
                      }
                    />
                    <Textarea
                      label="Introducción de la guía"
                      value={draft.guide.description}
                      maxLength={500}
                      rows={3}
                      required
                      onChange={(e) =>
                        update((next) => {
                          next.guide.description = e.target.value;
                        })
                      }
                    />
                    <Input
                      label="Video explicativo (opcional, HTTPS)"
                      value={draft.guide.videoUrl}
                      type="url"
                      maxLength={700}
                      onChange={(e) =>
                        update((next) => {
                          next.guide.videoUrl = e.target.value;
                        })
                      }
                    />
                  </FormStack>
                </FormSection>
                {draft.guide.steps.map((step, i) => (
                  <FormSection density="compact" key={i} title={`Paso ${i + 1}`}>
                    <FormStack>
                      <CopyFields
                        value={step}
                        onChange={(patch) =>
                          update((next) => {
                            Object.assign(next.guide.steps[i], patch);
                          })
                        }
                      />
                      <Select
                        label="Destino del enlace"
                        value={step.action}
                        onChange={(e) =>
                          update((next) => {
                            next.guide.steps[i].action = e.target.value as typeof step.action;
                          })
                        }
                      >
                        {Object.entries({
                          catalog: 'Catálogo',
                          custom: 'Crea tu torta',
                          cart: 'Carrito',
                          coverage: 'Zonas de entrega',
                          orders: 'Mis pedidos',
                        }).map(([id, label]) => (
                          <SelectOption key={id} value={id}>
                            {label}
                          </SelectOption>
                        ))}
                      </Select>
                    </FormStack>
                  </FormSection>
                ))}
              </>
            )}
            {tab === 'seo' && (
              <>
                <FormSection density="compact"
                  title="Buscadores y enlaces compartidos"
                  description="Escribe títulos y descripciones útiles. Evita repetir palabras clave o prometer cobertura que no ofreces."
                  icon={Search}
                >
                  <FormStack>
                    <Input
                      label="Título SEO del inicio"
                      value={draft.seo.homeTitle}
                      maxLength={80}
                      required
                      hint={`${draft.seo.homeTitle.length}/80 caracteres`}
                      onChange={(e) =>
                        update((next) => {
                          next.seo.homeTitle = e.target.value;
                        })
                      }
                    />
                    <Textarea
                      label="Descripción SEO del inicio"
                      value={draft.seo.homeDescription}
                      minLength={50}
                      maxLength={180}
                      rows={3}
                      required
                      hint={`${draft.seo.homeDescription.length}/180 caracteres`}
                      onChange={(e) =>
                        update((next) => {
                          next.seo.homeDescription = e.target.value;
                        })
                      }
                    />
                    <Input
                      label="Título SEO de la guía"
                      value={draft.seo.guideTitle}
                      maxLength={80}
                      required
                      onChange={(e) =>
                        update((next) => {
                          next.seo.guideTitle = e.target.value;
                        })
                      }
                    />
                    <Textarea
                      label="Descripción SEO de la guía"
                      value={draft.seo.guideDescription}
                      minLength={50}
                      maxLength={180}
                      rows={3}
                      required
                      onChange={(e) =>
                        update((next) => {
                          next.seo.guideDescription = e.target.value;
                        })
                      }
                    />
                    <MediaPicker
                      label="Imagen para compartir enlaces"
                      category="marketing"
                      layout="stacked"
                      value={draft.seo.socialImageUrl}
                      onChange={({ url }) =>
                        update((next) => {
                          next.seo.socialImageUrl = url;
                        })
                      }
                    />
                  </FormStack>
                </FormSection>
                <Alert title="Publicación e indexación">
                  El sitemap está en /sitemap.xml. La indexación depende de publicar el sitio en un
                  dominio accesible y de los buscadores. No se incluyen cuentas, pagos ni enlaces
                  privados de experiencias.
                </Alert>
              </>
            )}
          </fieldset>
          <div
            role="group"
            aria-label="Acciones de publicación"
            className={cn(
              'z-10 mt-4 grid min-w-0 grid-cols-2 gap-2 rounded-card border border-line bg-surface p-2.5 sm:flex sm:justify-end',
              (dirty || draftStatus || saving) && 'sticky bottom-[max(0.5rem,env(safe-area-inset-bottom))] shadow-e2',
            )}
          >
            <Button type="submit" size="sm" variant={dirty ? 'primary' : 'outline'} disabled={!dirty} isLoading={saving} sx={{ minHeight: 44, whiteSpace: 'normal' }} leftIcon={<Save aria-hidden="true" className="size-4 shrink-0" />}>Guardar borrador</Button>
            <Button type="button" size="sm" variant={!dirty && draftStatus ? 'primary' : 'outline'} disabled={dirty || !draftStatus || saving} onClick={() => void publish()} sx={{ minHeight: 44, whiteSpace: 'normal' }}>Publicar ahora</Button>
          </div>
        </form>
      </ResponsiveSectionNav>
      <Modal
        isOpen={scheduleValue !== null}
        onClose={() => setScheduleValue(null)}
        title="Programar publicación"
        description="La fecha se aplica al guardar el borrador."
        icon={CalendarClock}
        maxWidth="sm"
        density="compact"
        actions={
          <>
            <Button type="button" variant="outline" onClick={() => setScheduleValue(null)}>Cancelar</Button>
            <Button type="button" onClick={() => { setPublishAt(scheduleValue ?? ''); setScheduleValue(null); }}>Aplicar fecha</Button>
          </>
        }
      >
        <Input
          label="Fecha y hora de publicación"
          type="datetime-local"
          value={scheduleValue ?? ''}
          hint="Deja el campo vacío para publicar manualmente."
          onChange={(event) => setScheduleValue(event.target.value)}
        />
      </Modal>
      <Modal
        isOpen={preview}
        onClose={() => setPreview(false)}
        title="Vista previa de la portada"
        description="Incluye los cambios sin publicar. Los enlaces de esta vista previa no navegan."
        maxWidth="xl"
      >
        <div
          className="overflow-hidden border border-line"
          onClickCapture={(event) => {
            if ((event.target as HTMLElement).closest('a')) event.preventDefault();
          }}
        >
          <HomeEditorial content={draft} preview />
        </div>
      </Modal>
      <Modal isOpen={historyOpen} onClose={() => setHistoryOpen(false)} title="Historial de publicaciones" description="Cada restauración crea una nueva versión auditada." maxWidth="lg">
        {historyLoading ? <TableLoader /> : history.length === 0 ? <p className="text-sm text-ink-muted">Todavía no hay publicaciones registradas.</p> : (
          <div className="space-y-3">
            {history.map((entry) => (
              <article key={entry.id} className="flex flex-col gap-3 rounded-card border border-line p-4 sm:flex-row sm:items-center sm:justify-between">
                <div><p className="text-sm font-semibold text-ink">{entry.action}</p><p className="text-xs text-ink-muted">{new Intl.DateTimeFormat('es-PE', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(entry.createdAt))} · Versión {entry.after?.version ?? '—'}</p></div>
                <Button type="button" variant="outline" size="sm" disabled={saving || !entry.after} onClick={() => void rollback(entry)}>Restaurar</Button>
              </article>
            ))}
          </div>
        )}
      </Modal>
      <Modal
        isOpen={blocker.state === 'blocked'}
        onClose={() => {
          if (blocker.state === 'blocked') blocker.reset();
        }}
        title="Tienes cambios sin guardar"
        actions={
          <>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                if (blocker.state === 'blocked') blocker.reset();
              }}
            >
              Seguir editando
            </Button>
            <Button
              type="button"
              onClick={() => {
                if (blocker.state === 'blocked') blocker.proceed();
              }}
            >
              Salir sin guardar
            </Button>
          </>
        }
      >
        <p className="text-sm leading-7 text-ink-muted">
          Guarda el borrador para continuar editándolo más adelante.
        </p>
      </Modal>
    </div>
  );
};
export default HomeContentPage;
