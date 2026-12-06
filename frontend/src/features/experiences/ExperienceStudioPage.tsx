import { useLiveRefresh } from '@services/realtime';
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { Link, useBeforeUnload, useBlocker, useSearchParams } from 'react-router-dom';
import { Checkbox, FormControlLabel } from '@mui/material';
import {
  ArrowLeft,
  ArrowUpRight,
  BarChart3,
  Box,
  Camera,
  CalendarClock,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ClipboardList,
  Clock3,
  Copy,
  Download,
  Eye,
  History,
  Layers3,
  MessageSquare,
  Package,
  Palette,
  Pause,
  QrCode,
  Rocket,
  RotateCcw,
  Save,
  Send,
  SlidersHorizontal,
  Video,
  X,
} from 'lucide-react';
import { AdminPageHeader } from '@features/admin/components/AdminPageHeader';
import { AdminHeaderRefreshButton } from '@features/admin/components/AdminHeaderControls';
import { OperationsMetricStrip } from '@features/admin/components/OperationsMetricStrip';
import { EmptyState } from '@components/common/EmptyState';
import { ROUTES } from '@constants/routes';
import { Badge } from '@components/ui/Badge';
import { Button } from '@components/ui/Button';
import { FormGrid, FormSection } from '@components/ui/FormSection';
import { ListToolbar, ListToolbarInput, ListToolbarSelect } from '@components/ui/ListToolbar';
import { Modal } from '@components/ui/Modal';
import { ResponsiveSectionNav } from '@components/ui/ResponsiveSectionNav';
import { ExperienceProgress, ExperienceStatus } from './ExperienceUI';
import { ExperienceLibrary } from './ExperienceLibrary';
import { ExperienceServiceEditor } from './ExperienceServiceEditor';
import { ArtifactTemplateEditor } from './ArtifactTemplateEditor';
import { Alert } from '@components/ui/Alert';
import { Input } from '@components/ui/Input';
import { usePermissions } from '@/hooks/usePermissions';
import { PERM } from '@constants/permissions';
import { getApiErrorMessage } from '@services/api/client';
import { formatCurrency, formatDate } from '@lib/format';
import toast from '@components/mui/MuiToast';
import {
  experiencesApi as api,
  demoScene,
  EXPERIENCE_LABELS,
  EXPERIENCE_EVENT_LABELS,
  type ExperiencePackage,
  type ExperienceTemplate,
  type ExperienceProject,
  type ProjectDetail,
  type ExperienceAsset,
} from './experiences.service';
import { SceneEditor } from './SceneEditor';
import { useExperienceMedia } from './useExperienceMedia';
import { ExperienceViewer } from './ExperienceViewer';
import { publicCakeWebOrigin } from '../cakes/utils/cakePreviewLinks';
import { useActiveBranch } from '@features/admin/hooks/useActiveBranch';
import { BranchSelector } from '@features/admin/components/BranchSelector';
import { toArtifactConfig } from './renzo-artifact/data/template';

const blankPackage: ExperiencePackage = {
  id: 0,
  version: 1,
  name: '',
  description: '',
  mode: 'AR',
  price: 0,
  validityDays: 90,
  revisionsIncluded: 1,
  minLeadHours: 48,
  paymentRequirement: 'FULL',
  isActive: false,
  templateId: null,
  sortOrder: 0,
};

const DEMO_STEPS = [
  { icon: Box, title: 'Escena 3D y saludo', description: 'Gira la escena y reproduce el saludo personalizado.' },
  { icon: QrCode, title: 'Tarjeta con QR', description: 'Descarga la tarjeta para compartirla o imprimirla con la fotografía completa.' },
  { icon: Camera, title: 'Realidad aumentada', description: 'Escanea el QR desde el celular y enfoca la tarjeta. La cámara requiere una página HTTPS.' },
];

function focusLibrarySection(ref: RefObject<HTMLElement>, block: ScrollLogicalPosition) {
  requestAnimationFrame(() => {
    ref.current?.scrollIntoView({ block, behavior: 'instant' });
    ref.current?.focus({ preventScroll: true });
  });
}

export default function ExperienceStudioPage() {
  const { can, isSuperAdmin } = usePermissions();
  const global = isSuperAdmin;
  const {
    branchId,
    branches,
    setBranchId,
    setGlobalScope,
    isLoadingBranches,
    branchesError,
  } = useActiveBranch({ allowAll: isSuperAdmin });
  const write = can(PERM.EXPERIENCE_WRITE);
  const publish = can(PERM.EXPERIENCE_PUBLISH);
  const [params, setParams] = useSearchParams();
  const requestedTab = params.get('tab') ?? 'projects';
  const tab = ['projects', 'demo', ...(global ? ['services', 'templates'] : [])].includes(
    requestedTab,
  )
    ? requestedTab
    : 'projects';
  const [{ projects, scope: loadedProjectScope, error: projectListError }, setProjectList] = useState<{
    projects: ExperienceProject[];
    scope: string;
    error: string;
  }>({ projects: [], scope: '', error: '' });
  const [config, setConfig] = useState<{
    packages: ExperiencePackage[];
    templates: ExperienceTemplate[];
    assets: ExperienceAsset[];
  }>({ packages: [], templates: [], assets: [] });
  const [detail, setDetail] = useState<ProjectDetail | null>(null);
  const [openProjectId, setOpenProjectId] = useState<number | null>(null);
  const [scene, setScene] = useState(demoScene);
  const [assigned, setAssigned] = useState('');
  const [pack, setPack] = useState<ExperiencePackage | null>(null);
  const [serviceSearch, setServiceSearch] = useState('');
  const [serviceEditorOpen, setServiceEditorOpen] = useState(false);
  const [template, setTemplate] = useState<ExperienceTemplate | null>(null);
  const [templateSearch, setTemplateSearch] = useState('');
  const [templateEditorOpen, setTemplateEditorOpen] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [editorBusy, setEditorBusy] = useState(false);
  const [preview, setPreview] = useState<{
    scene: typeof demoScene;
    base: string;
    url?: string;
    expiresAt?: string | null;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingProject, setLoadingProject] = useState(false);
  const [search, setSearch] = useState('');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const projectBranchId = isSuperAdmin ? branchId : null;
  const projectScope = `${projectBranchId ?? 'all'}:${fromDate}:${toDate}`;
  const projectLoadError = loadedProjectScope === projectScope ? projectListError : '';
  const loadSequence = useRef(0);
  const refreshSequence = useRef(0);
  const workList = useRef<HTMLDivElement>(null);
  const proposal = useRef<HTMLDivElement>(null);
  const serviceLibraryHeading = useRef<HTMLHeadingElement>(null);
  const serviceEditor = useRef<HTMLDivElement>(null);
  const templateLibraryHeading = useRef<HTMLHeadingElement>(null);
  const templateEditor = useRef<HTMLDivElement>(null);
  const [starts, setStarts] = useState('');
  const refresh = useCallback(async () => {
    const sequence = ++refreshSequence.current;
    setError('');
    try {
      const list = await api.projects({
        branchId: projectBranchId,
        from: fromDate,
        to: toDate,
        page: 1,
        pageSize: 100,
      }).catch((cause: unknown) => {
        if (sequence === refreshSequence.current) {
          setProjectList((current) => ({
            projects: current.scope === projectScope ? current.projects : [],
            scope: projectScope,
            error: getApiErrorMessage(cause),
          }));
        }
        return null;
      });
      if (list === null || sequence !== refreshSequence.current) return;
      setProjectList({ projects: list, scope: projectScope, error: '' });
      if (global) {
        const next = await api.config();
        if (sequence !== refreshSequence.current) return;
        setConfig(next);
      }
    } catch (e) {
      if (sequence === refreshSequence.current) setError(getApiErrorMessage(e));
    } finally {
      if (sequence === refreshSequence.current) setLoading(false);
    }
  }, [fromDate, global, projectBranchId, projectScope, toDate]);
  useEffect(() => {
    void refresh();
  }, [refresh]);
  useLiveRefresh(global ? ['experiences', 'catalog'] : ['experiences'], refresh);
  const load = async (id: number) => {
    const sequence = ++loadSequence.current;
    setLoadingProject(true);
    setError('');
    try {
      const d = await api.project(id);
      if (sequence !== loadSequence.current) return;
      setDetail(d);
      setScene(d.project.draftSceneJson ?? d.project.sceneJson);
      setAssigned(
        String(d.project.draftAssignedTo ?? d.project.assignedTo ?? ''),
      );
      setPreview(null);
    } catch (e) {
      if (sequence === loadSequence.current) setError(getApiErrorMessage(e));
    } finally {
      if (sequence === loadSequence.current) setLoadingProject(false);
    }
  };
  const openProject = (id: number) => {
    setOpenProjectId(id);
    setError('');
    if (detail?.project.id === id) {
      ++loadSequence.current;
      setLoadingProject(false);
    } else {
      void load(id);
    }
    focusLibrarySection(proposal, 'start');
  };
  const returnToWorkList = () => {
    if (loadingProject) {
      ++loadSequence.current;
      setLoadingProject(false);
    }
    setOpenProjectId(null);
    setPreview(null);
    setError('');
    if (params.has('proyecto')) {
      const next = new URLSearchParams(params);
      next.delete('proyecto');
      setParams(next, { replace: true, preventScrollReset: true });
    }
    focusLibrarySection(workList, 'start');
  };
  const appliedProject = useRef<number>();
  useEffect(() => {
    const id = Number(params.get('proyecto'));
    if (!id) {
      appliedProject.current = undefined;
      return;
    }
    const linkedBranchId = Number(params.get('branchId'));
    const waitingForBranch = isSuperAdmin && linkedBranchId > 0 && projectBranchId !== linkedBranchId;
    if (tab !== 'projects' || waitingForBranch || loadedProjectScope !== projectScope || appliedProject.current === id || !projects.some((project) => project.id === id)) {
      return;
    }
    appliedProject.current = id;
    openProject(id);
    // The link opens once; subsequent server refreshes preserve the scene draft.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isSuperAdmin, loadedProjectScope, params, projectBranchId, projectScope, projects, tab]);
  const run = async (task: () => Promise<unknown>, message: string) => {
    setBusy(true);
    setError('');
    try {
      await task();
      toast.success(message);
      await refresh();
    } catch (e) {
      setError(getApiErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const uploaded = (assets: ExperienceAsset[]) =>
    setConfig((old) => ({ ...old, assets: [...assets, ...old.assets] }));
  const media = useExperienceMedia(preview?.scene ?? null, preview?.base ?? '');
  const dirty = Boolean(
    detail &&
    (JSON.stringify(scene) !== JSON.stringify(detail.project.sceneJson) ||
      assigned !== (detail.project.assignedTo ? String(detail.project.assignedTo) : '')),
  );
  const refreshedProject = useRef<ExperienceProject | null>(null);
  const listedProject = tab === 'projects' && detail?.project.id === openProjectId
    ? projects.find((project) => project.id === openProjectId)
    : undefined;
  useEffect(() => {
    if (!listedProject || !detail || dirty || busy || editorBusy || loadingProject) return;
    if (refreshedProject.current === listedProject || listedProject.version < detail.project.version) return;
    const current = detail.project;
    const changed = listedProject.version !== current.version ||
      listedProject.status !== current.status ||
      listedProject.publicToken !== current.publicToken ||
      listedProject.expiresAt !== current.expiresAt;
    if (!changed) return;

    const sequence = loadSequence.current;
    let active = true;
    void api.project(listedProject.id).then((next) => {
      if (!active || sequence !== loadSequence.current) return;
      refreshedProject.current = listedProject;
      setDetail(next);
      setScene(next.project.sceneJson);
      setAssigned(String(next.project.assignedTo ?? ''));
    }).catch(() => { /* The next refresh can retry the read. */ });
    return () => { active = false; };
  }, [busy, detail, dirty, editorBusy, listedProject, loadingProject]);
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      dirty && !busy && currentLocation.pathname !== nextLocation.pathname,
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
  useEffect(() => {
    if (blocker.state !== 'blocked') return;
    if (window.confirm('Tienes cambios guardados como borrador. ¿Salir de todas formas?')) blocker.proceed();
    else blocker.reset();
  }, [blocker]);
  const draftFingerprint = useRef('');
  useEffect(() => {
    if (!detail || !write || !dirty || busy || editorBusy) return;
    const fingerprint = `${detail.project.id}:${detail.project.version}:${JSON.stringify(scene)}:${assigned}`;
    if (draftFingerprint.current === fingerprint) return;
    const timer = window.setTimeout(() => {
      draftFingerprint.current = fingerprint;
      void api
        .saveDraft(detail.project.id, {
          expectedVersion: detail.project.version,
          scene,
          assignedTo: assigned ? Number(assigned) : null,
        })
        .catch((cause) => setError(getApiErrorMessage(cause)));
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [assigned, busy, detail, dirty, editorBusy, scene, write]);
  const filteredProjects = projects.filter(
    (p) =>
      (statusFilter === 'ALL' || p.status === statusFilter) &&
      [p.order?.orderNumber, p.packageSnapshotJson.name]
        .join(' ')
        .toLocaleLowerCase('es')
        .includes(search.trim().toLocaleLowerCase('es')),
  );
  const filtersActive = Boolean(search.trim() || statusFilter !== 'ALL' || fromDate || toDate);
  const emptyProjectList = projects.length === 0 && !filtersActive;
  const clearFilters = () => {
    setSearch('');
    setStatusFilter('ALL');
    setFromDate('');
    setToDate('');
  };
  const activeArPackage = config.packages.find((item) => item.mode === 'AR' && item.isActive);
  const activeArTemplate = activeArPackage?.templateId
    ? config.templates.find((item) => item.id === activeArPackage.templateId && item.isActive)
    : undefined;
  const stableCampaignReady = Boolean(activeArPackage && activeArTemplate);
  const exportProjects = () => {
    const escape = (value: unknown) => `"${String(value ?? '').replaceAll('"', '""')}"`;
    const rows = [
      ['Pedido', 'Sucursal', 'Servicio', 'Estado', 'Versión', 'Inicio', 'Vencimiento'],
      ...filteredProjects.map((project) => [
        project.order?.orderNumber ?? project.orderId,
        project.order?.branch?.name ?? project.order?.branchId ?? '',
        project.packageSnapshotJson.name,
        EXPERIENCE_LABELS[project.status] ?? project.status,
        project.version,
        project.startsAt ?? '',
        project.expiresAt ?? '',
      ]),
    ];
    const blob = new Blob([rows.map((row) => row.map(escape).join(',')).join('\n')], {
      type: 'text/csv;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `experiencias-qr-${new Date().toISOString().slice(0, 10)}.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
  };
  const openSavedPreview = () => {
    if (detail)
      setPreview({
        scene: detail.project.sceneJson,
        base: '/experiences/admin/projects/' + detail.project.id,
        ...(detail.project.status === 'PUBLISHED'
          ? {
              url: publicCakeWebOrigin() + '/experiencias/' + detail.project.publicToken + '?camera=1',
              expiresAt: detail.project.expiresAt,
            }
          : {}),
      });
  };
  const idempotencyKey = () =>
    globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const saveProject = () => {
    if (detail)
      void run(async () => {
        const p = await api.saveProject(detail.project.id, {
          expectedVersion: detail.project.version,
          scene,
          assignedTo: assigned ? Number(assigned) : null,
        }, idempotencyKey());
        await load(p.id);
      }, 'Nueva versión guardada');
  };
  const projectAction = (action: 'REVIEW' | 'PUBLISH' | 'PAUSE') => {
    if (detail)
      void run(
        async () => {
          const reason =
            action === 'PAUSE'
              ? window.prompt('Indica el motivo de la pausa (opcional):') ?? undefined
              : undefined;
          await api.action(detail.project.id, {
            expectedVersion: detail.project.version,
            action,
            ...(reason?.trim() ? { reason: reason.trim() } : {}),
            ...(action === 'PUBLISH' && starts ? { startsAt: new Date(starts).toISOString() } : {}),
          }, idempotencyKey());
          await load(detail.project.id);
        },
        action === 'REVIEW'
          ? 'Propuesta enviada a revisión'
          : action === 'PAUSE'
            ? 'Publicación pausada'
            : 'Publicación guardada',
      );
  };
  const restoreVersion = (eventId: number) => {
    if (!detail || dirty) return;
    void run(
      async () => {
        await api.restore(
          detail.project.id,
          { expectedVersion: detail.project.version, eventId },
          idempotencyKey(),
        );
        await load(detail.project.id);
      },
      'Versión restaurada',
    );
  };
  const discardDraft = () => {
    if (!detail || !dirty) return;
    void run(
      async () => {
        await api.discardDraft(detail.project.id);
        await load(detail.project.id);
      },
      'Borrador descartado',
    );
  };
  const rotatePublicToken = () => {
    if (!detail || !window.confirm('Esto revocará el QR anterior. ¿Generar un enlace nuevo?')) return;
    void run(
      async () => {
        await api.rotateToken(
          detail.project.id,
          { expectedVersion: detail.project.version },
          idempotencyKey(),
        );
        await load(detail.project.id);
      },
      'Enlace QR renovado',
    );
  };
  const sections = [
    {
      label: 'Estudio',
      items: [
        { value: 'projects', label: 'Trabajos por pedido', icon: ClipboardList },
        { value: 'demo', label: 'Demostración', icon: Eye },
      ],
    },
    ...(global
      ? [{
        label: 'Configuración',
        items: [
          { value: 'services', label: 'Servicios y precios', icon: Package },
          { value: 'templates', label: 'Plantillas', icon: Layers3 },
        ],
      }]
      : []),
  ];
  const changeSection = (value: string) => {
    if (busy || editorBusy || value === tab) return;
    setParams({ tab: value });
    setPreview(null);
    setError('');
    window.scrollTo({ top: 0, behavior: 'instant' });
  };
  const now = Date.now();
  const published = projects.filter((project) => project.status === 'PUBLISHED' && (
    !project.expiresAt || new Date(project.expiresAt).getTime() > now
  ));
  const metrics = [
    { label: 'En creación', value: projects.filter((p) => ['DRAFT', 'IN_PROGRESS'].includes(p.status)).length, icon: Palette },
    { label: 'Por revisar', value: projects.filter((p) => p.status === 'AWAITING_APPROVAL').length, icon: MessageSquare },
    { label: 'Publicadas', value: published.length, icon: Rocket },
    { label: 'Por vencer', value: published.filter((p) => p.expiresAt && new Date(p.expiresAt).getTime() <= now + 7 * 86400000).length, icon: CalendarClock },
  ];
  const libraryServices = pack && !config.packages.some(({ id }) => id === pack.id)
    ? [pack, ...config.packages]
    : config.packages;
  const libraryTemplates = template && !config.templates.some(({ id }) => id === template.id)
    ? [template, ...config.templates]
    : config.templates;
  const openService = (next: ExperiencePackage) => {
    setPack(next);
    setServiceEditorOpen(true);
    focusLibrarySection(serviceEditor, 'start');
  };
  const returnToServiceLibrary = () => {
    setServiceEditorOpen(false);
    focusLibrarySection(serviceLibraryHeading, 'nearest');
  };
  const openTemplate = (next: ExperienceTemplate) => {
    setTemplate(next);
    setTemplateEditorOpen(true);
    setPreview(null);
    focusLibrarySection(templateEditor, 'start');
  };
  const returnToTemplateLibrary = () => {
    setTemplateEditorOpen(false);
    setPreview(null);
    focusLibrarySection(templateLibraryHeading, 'nearest');
  };

  const fabianExample = (
    <Button
      component="a"
      href={`${ROUTES.fabianCommunion}?vista=qr`}
      target="_blank"
      rel="noopener noreferrer"
      variant="outline"
      size="sm"
      leftIcon={<QrCode aria-hidden="true" size={15} />}
    >
      Recuerdo de Fabián
    </Button>
  );

  const workspace = (
    <div className="@container/experience-workspace grid min-w-0 gap-4">
      {(error || projectLoadError) && (
        <Alert variant="danger" title={error ? 'No se pudo completar la acción' : 'No se pudieron cargar los trabajos'}>
          {error || projectLoadError}
        </Alert>
      )}
      {loading && !projects.length && tab !== 'demo' ? (
        <div
          role="status"
          aria-label="Cargando el estudio"
          className="grid gap-4 lg:grid-cols-[280px_1fr]"
        >
          <div className="h-64 animate-pulse rounded-card bg-surface-muted" />
          <div className="h-96 animate-pulse rounded-card bg-brand-50" />
        </div>
      ) : (
        <>
          {tab === 'demo' && (
            <div className="grid min-w-0 grid-cols-1 gap-4">
              <FormSection
                title="Demostración"
                icon={Eye}
                description="Prueba gratuita del recorrido que verá el cliente."
                density="compact"
                headingLevel={2}
                className="shadow-e1"
              >
                <div className="grid min-w-0 items-start gap-4 @min-[700px]/experience-workspace:grid-cols-[minmax(0,1fr)_minmax(0,21rem)]">
                  <ul className="min-w-0 divide-y divide-line rounded-field border border-line">
                    {DEMO_STEPS.map(({ icon: Icon, title, description }) => (
                      <li key={title} className="flex items-start gap-2.5 px-3 py-2.5">
                        <span className="grid size-8 shrink-0 place-items-center rounded-field bg-brand-50 text-brand-700">
                          <Icon aria-hidden="true" size={15} />
                        </span>
                        <div className="min-w-0">
                          <h3 className="text-sm font-bold text-ink">{title}</h3>
                          <p className="mt-0.5 text-xs leading-relaxed text-ink-muted">{description}</p>
                        </div>
                      </li>
                    ))}
                  </ul>
                  <img
                    src="/experiences/demo-poster.svg"
                    alt="Vista del saludo animado de una torta"
                    width={960}
                    height={540}
                    className="h-auto w-full max-w-[21rem] rounded-card border border-line"
                  />
                </div>
                <div className="mt-4 border-t border-line pt-3">{fabianExample}</div>
              </FormSection>
              {global && (
                <FormSection title="Campaña AR" icon={QrCode} density="compact" headingLevel={2} className="shadow-e1">
                  <Badge variant={stableCampaignReady ? 'success' : 'warning'}>
                    {stableCampaignReady ? 'Lista' : 'Pendiente'}
                  </Badge>
                  <p className="mt-2 text-sm text-ink-muted">
                    {stableCampaignReady
                      ? 'La tarjeta de campaña tiene un servicio y una plantilla activos.'
                      : 'Configura el precio del servicio AR, asígnale una plantilla activa y habilítalo para la campaña.'}
                  </p>
                  {!stableCampaignReady && (
                    <div className="mt-2">
                      <Button size="sm" variant="outline" disabled={busy || editorBusy} onClick={() => changeSection('services')}>
                        Revisar configuración
                      </Button>
                    </div>
                  )}
                </FormSection>
              )}
            </div>
          )}
          {tab === 'projects' && openProjectId === null && emptyProjectList && !projectLoadError && (
            loadedProjectScope === projectScope ? (
              <FormSection
                id="experience-projects-empty"
                tabIndex={-1}
                title="Aún no hay trabajos QR"
                description={projectBranchId
                  ? 'Los pedidos de esta sucursal que incluyan una experiencia QR aparecerán aquí.'
                  : 'Los pedidos que incluyan una experiencia QR aparecerán aquí.'}
                icon={QrCode}
                density="compact"
                headingLevel={2}
                className="shadow-e1"
              >
                <div className="flex flex-wrap gap-2 @min-[600px]/experience-workspace:pl-12">
                  {global && (
                    <Button disabled={busy || editorBusy} onClick={() => changeSection('services')}>
                      Configurar servicio
                    </Button>
                  )}
                  <Button variant="outline" disabled={busy || editorBusy} onClick={() => changeSection('demo')}>
                    Explorar demostración
                  </Button>
                </div>
              </FormSection>
            ) : (
              <div role="status" aria-label="Cargando trabajos" className="h-32 animate-pulse rounded-card bg-brand-50" />
            )
          )}
          {tab === 'projects' && openProjectId === null && !emptyProjectList && (
            <div ref={workList} tabIndex={-1} className="grid min-w-0 grid-cols-1 gap-3 focus:outline-none">
              <FormSection title="Trabajos recientes" icon={ClipboardList} density="compact" headingLevel={2} className="min-w-0 shadow-e1 [&>[data-ui-form-section-header]]:mb-3">
                <ListToolbar
                  compact
                  ariaLabel="Buscar y filtrar trabajos"
                  className="border-0 bg-transparent p-0 shadow-none"
                  search={{ label: 'Buscar pedido', placeholder: 'N.º o servicio', value: search, onChange: setSearch, className: 'basis-24' }}
                  onReset={filtersOpen && filtersActive ? clearFilters : undefined}
                  filters={filtersOpen ? (
                    <div id="experience-work-filters" className="grid w-full min-w-0 gap-3 @min-[650px]/experience-workspace:grid-cols-3" data-ui-field-layout="stacked">
                      <ListToolbarSelect
                        label="Estado de trabajo"
                        value={statusFilter}
                        onChange={setStatusFilter}
                        options={[
                          { value: 'ALL', label: 'Todos los estados' },
                          ...Object.entries(EXPERIENCE_LABELS).map(([value, label]) => ({ value, label })),
                        ]}
                      />
                      <ListToolbarInput label="Desde" type="date" value={fromDate} max={toDate || undefined} onChange={setFromDate} />
                      <ListToolbarInput label="Hasta" type="date" value={toDate} min={fromDate || undefined} onChange={setToDate} />
                    </div>
                  ) : undefined}
                >
                  <Button
                    size="sm" variant="outline" leftIcon={<SlidersHorizontal aria-hidden="true" className="size-4" />}
                    aria-expanded={filtersOpen} aria-controls={filtersOpen ? 'experience-work-filters' : undefined}
                    onClick={() => setFiltersOpen((open) => !open)} sx={{ minHeight: 44 }}
                  >
                    Filtros
                  </Button>
                </ListToolbar>
                {filteredProjects.length ? (
                  <ul aria-label="Listado de trabajos" className="mt-3 min-w-0 divide-y divide-line rounded-field border border-line">
                    {filteredProjects.map((p) => (
                      <li key={p.id} className="min-w-0">
                        <button
                          type="button" onClick={() => openProject(p.id)}
                          disabled={busy || editorBusy || loadingProject}
                          className="grid min-h-16 w-full min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 rounded-field px-3 py-2.5 text-left text-ink hover:bg-brand-50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-600 disabled:opacity-60 @min-[650px]/experience-workspace:grid-cols-[minmax(0,1fr)_12rem_5.5rem]"
                        >
                          <span className="col-start-1 row-start-1 flex min-w-0 items-center gap-2.5">
                            <span className="grid size-8 shrink-0 place-items-center rounded-field bg-brand-50 text-brand-700">
                              <QrCode aria-hidden="true" size={15} />
                            </span>
                            <span className="grid min-w-0 gap-0.5">
                              <span className="wrap-anywhere text-sm font-bold">{p.order?.orderNumber ?? `Pedido ${p.orderId}`}</span>
                              <span className="wrap-anywhere text-xs text-ink-muted">{p.packageSnapshotJson.name}</span>
                              {p.order?.branch && <span className="wrap-anywhere text-xs text-ink-muted">{p.order.branch.name}</span>}
                            </span>
                          </span>
                          <span className="col-start-1 row-start-2 pl-[2.625rem] @min-[650px]/experience-workspace:col-start-2 @min-[650px]/experience-workspace:row-start-1 @min-[650px]/experience-workspace:pl-0">
                            <ExperienceStatus status={p.status} />
                          </span>
                          <span className="col-start-2 row-span-2 row-start-1 flex items-center justify-end gap-1.5 text-sm font-semibold text-brand-700 @min-[650px]/experience-workspace:col-start-3 @min-[650px]/experience-workspace:row-span-1">
                            <span className="hidden @min-[650px]/experience-workspace:inline">Ver ficha</span>
                            <ChevronRight aria-hidden="true" size={16} />
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <EmptyState
                    variant="inset" className="mt-3 py-5" icon={ClipboardList}
                    title="No hay trabajos que coincidan con los filtros."
                    action={!filtersOpen && (
                      <Button variant="outline" size="sm" onClick={clearFilters}>Limpiar filtros</Button>
                    )}
                  />
                )}
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-2.5">
                  <p role="status" className="text-xs text-ink-muted">
                    {filteredProjects.length} {filteredProjects.length === 1 ? 'trabajo' : 'trabajos'}
                    {filtersActive && ' en el filtro'}
                  </p>
                  <Button
                    size="sm" variant="ghost" leftIcon={<Download aria-hidden="true" className="size-4" />}
                    disabled={!filteredProjects.length || loading || busy || editorBusy} onClick={exportProjects}
                    sx={{ minHeight: 44 }}
                  >
                    Exportar CSV
                  </Button>
                </div>
              </FormSection>
              <details className="group min-w-0 rounded-card border border-line bg-surface shadow-e1">
                <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-card px-3 text-sm font-bold text-ink focus-visible:outline-2 focus-visible:outline-brand-600 [&::-webkit-details-marker]:hidden">
                  <span className="flex items-center gap-2"><BarChart3 aria-hidden="true" className="size-4 shrink-0 text-brand-700" />Resumen de trabajos</span>
                  <ChevronDown aria-hidden="true" className="size-4 shrink-0 text-ink-muted group-open:rotate-180" />
                </summary>
                <OperationsMetricStrip
                  layout="grid" metrics={metrics} ariaLabel="Indicadores de trabajos"
                  className="grid-cols-2 border-t border-line p-2.5 @min-[640px]/experience-workspace:grid-cols-4"
                />
              </details>
            </div>
          )}
          {tab === 'projects' && openProjectId !== null && (
            <div ref={proposal} tabIndex={-1} role="region" aria-label="Propuesta del pedido" className="grid min-w-0 grid-cols-1 gap-3 focus:outline-none">
              <Button
                size="sm" variant="outline" className="w-fit" leftIcon={<ArrowLeft aria-hidden="true" className="size-4" />}
                disabled={busy || editorBusy}
                onClick={returnToWorkList}
                sx={{ minHeight: 44 }}
              >
                Volver a trabajos
              </Button>
              {loadingProject ? (
                <div
                  role="status"
                  className="h-96 animate-pulse rounded-card bg-brand-50"
                  aria-label="Cargando propuesta"
                />
              ) : detail?.project.id === openProjectId ? (
                <div className="grid min-w-0 gap-4">
                  <FormSection
                    title={detail.order.orderNumber}
                    icon={QrCode}
                    description={`${detail.project.packageSnapshotJson.name} · Versión ${detail.project.version}`}
                    density="compact"
                    headingLevel={2}
                  >
                      <div className="mb-3"><ExperienceStatus status={detail.project.status} /></div>
                      <ExperienceProgress status={detail.project.status} />
                      <dl className="exp-detail-grid mt-3">
                        <div>
                          <dt>Pago del pedido</dt>
                          <dd className="inline-flex items-center gap-1.5">
                            {detail.order.balancePaidAt || detail.order.depositPaidAt ? (
                              <CheckCircle2 size={13} className="text-emerald-600" />
                            ) : (
                              <Clock3 size={13} />
                            )}
                            {detail.order.balancePaidAt
                              ? 'Total verificado'
                              : detail.order.depositPaidAt
                                ? 'Anticipo verificado'
                                : 'Pendiente'}
                          </dd>
                        </div>
                        <div>
                          <dt>Revisiones utilizadas</dt>
                          <dd>
                            {detail.project.revisionsUsed} de{' '}
                            {detail.project.packageSnapshotJson.revisionsIncluded}
                          </dd>
                        </div>
                        <div>
                          <dt>Vigencia contratada</dt>
                          <dd>{detail.project.packageSnapshotJson.validityDays} días</dd>
                        </div>
                      </dl>
                    <div className="mt-3 rounded-field border border-line bg-surface-muted p-3">
                      <p className="mb-1 text-label font-bold text-ink">La idea del cliente</p>
                      <p className="whitespace-pre-line break-words text-xs leading-relaxed text-ink-muted">
                        {detail.project.brief}
                      </p>
                    </div>
                  </FormSection>
                  {detail.project.customerFeedback && (
                    <Alert variant="warning" title="Comentario del cliente">
                      {detail.project.customerFeedback}
                    </Alert>
                  )}
                  <FormSection
                    icon={Palette}
                    title="Diseña la propuesta"
                    description="Prepara el contenido que revisará el cliente."
                    density="compact"
                    headingLevel={2}
                  >
                    <div className="mb-3 flex flex-wrap justify-end">
                      <Button
                        size="sm"
                        variant="outline"
                        leftIcon={<Eye size={14} />}
                        disabled={editorBusy}
                        onClick={openSavedPreview}
                      >
                        Ver versión guardada
                      </Button>
                    </div>
                    {write ? (
                      <>
                        <fieldset disabled={busy || editorBusy} className="min-w-0">
                          <SceneEditor
                            value={scene}
                            onChange={setScene}
                            assets={detail.assets ?? config.assets}
                            onUploaded={(assets) =>
                              setDetail((old) =>
                                old
                                  ? {
                                      ...old,
                                      assets: [...assets, ...(old.assets ?? config.assets)],
                                    }
                                  : old,
                              )
                            }
                            projectId={detail.project.id}
                            onBusyChange={setEditorBusy}
                          />
                          <div className="mt-6 border-t border-line pt-6">
                            <ListToolbarSelect
                              label="Responsable (opcional)"
                              value={assigned}
                              onChange={setAssigned}
                              options={[
                                { value: '', label: 'Sin asignar' },
                                ...(detail.staff ?? []).map((person) => ({ value: String(person.id), label: `${person.firstName} ${person.lastName}` })),
                              ]}
                            />
                          </div>
                        </fieldset>
                        <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-5">
                          <p className="flex items-center gap-1.5 text-label text-ink-muted">
                            {dirty ? (
                              <>
                                <span className="size-1.5 rounded-full bg-amber-600" />
                                Hay cambios sin guardar
                              </>
                            ) : (
                              <>
                                <Check size={13} className="text-emerald-600" />
                                Estás viendo la versión guardada
                              </>
                            )}
                          </p>
                          <div className="exp-primary-actions flex flex-wrap gap-2">
                            {dirty && (
                              <Button
                                variant="ghost"
                                leftIcon={<X size={15} />}
                                disabled={busy || editorBusy}
                                onClick={discardDraft}
                              >
                                Descartar borrador
                              </Button>
                            )}
                            <Button
                              leftIcon={<Save size={15} />}
                              isLoading={busy}
                              disabled={editorBusy}
                              onClick={saveProject}
                            >
                              Guardar versión
                            </Button>
                            <Button
                              variant="outline"
                              leftIcon={<Send size={15} />}
                              disabled={
                                busy ||
                                editorBusy ||
                                dirty ||
                                !['DRAFT', 'IN_PROGRESS'].includes(detail.project.status)
                              }
                              onClick={() => projectAction('REVIEW')}
                            >
                              Solicitar revisión del cliente
                            </Button>
                          </div>
                        </div>
                        <p className="mt-3 text-label leading-relaxed text-ink-muted">
                          Guarda los cambios antes de solicitar revisión. Una nueva versión necesita
                          otra aprobación del cliente.
                        </p>
                      </>
                    ) : (
                      <Alert variant="info">Tienes acceso de consulta a esta propuesta.</Alert>
                    )}
                  </FormSection>
                  {publish && (
                    <FormSection
                      icon={Rocket}
                      title="Publicación y vigencia"
                      description="Entrega el QR cuando la propuesta esté aprobada y el pago requerido esté verificado."
                      density="compact"
                      headingLevel={2}
                    >
                      <Input
                        label="Inicio programado (opcional, hora local)"
                        type="datetime-local"
                        value={starts}
                        onChange={(e) => setStarts(e.target.value)}
                      />
                      <div className="mt-5 flex flex-wrap gap-2">
                        <Button
                          leftIcon={<Rocket size={15} />}
                          disabled={
                            busy ||
                            editorBusy ||
                            dirty ||
                            (!['APPROVED', 'PAUSED', 'EXPIRED'].includes(detail.project.status) &&
                              !(
                                detail.project.status === 'PUBLISHED' &&
                                detail.project.expiresAt &&
                                new Date(detail.project.expiresAt).getTime() <= Date.now()
                              ))
                          }
                          onClick={() => projectAction('PUBLISH')}
                        >
                          {detail.project.status === 'PAUSED'
                            ? 'Reactivar y renovar vigencia'
                            : 'Publicar experiencia'}
                        </Button>
                        <Button
                          variant="outline"
                          leftIcon={<Pause size={15} />}
                          disabled={busy || editorBusy || detail.project.status !== 'PUBLISHED'}
                          onClick={() => projectAction('PAUSE')}
                        >
                          Pausar
                        </Button>
                        <Button
                          variant="ghost"
                          leftIcon={<QrCode size={15} />}
                          disabled={busy || editorBusy}
                          onClick={rotatePublicToken}
                        >
                          Renovar QR
                        </Button>
                      </div>
                      {detail.project.expiresAt ? (
                        <div className="mt-4 flex items-start gap-2 rounded-field border border-line bg-surface-muted p-3 text-xs leading-relaxed text-ink-muted">
                          <CalendarClock size={16} className="shrink-0 text-brand-600" />
                          <p>
                            {formatDate(detail.project.startsAt!)} –{' '}
                            {formatDate(detail.project.expiresAt)}. Pausar o renovar conserva el
                            mismo QR.
                          </p>
                        </div>
                      ) : (
                        <p className="mt-4 text-xs text-ink-muted">
                          La vigencia comienza en la fecha de publicación que elijas.
                        </p>
                      )}
                    </FormSection>
                  )}
                  <FormSection
                    icon={History}
                    title="Actividad del trabajo"
                    description="Cambios, revisiones y publicaciones en orden de registro."
                    density="compact"
                    headingLevel={2}
                  >
                    <ol className="exp-timeline">
                      {detail.history.map((h) => (
                        <li key={h.id}>
                          <span className="exp-timeline__dot">
                            <Check size={11} />
                          </span>
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-ink">
                              {EXPERIENCE_EVENT_LABELS[h.action] ?? h.action}
                              <span className="ml-2 font-normal text-ink-muted">v{h.version}</span>
                            </p>
                            <p className="mt-1 text-label-xs text-ink-muted">
                              {formatDate(h.createdAt)}
                            </p>
                            {h.note && (
                              <p className="mt-2 break-words text-xs leading-relaxed text-ink-muted">
                                {h.note}
                              </p>
                            )}
                            {write && h.snapshotJson && h.version < detail.project.version && (
                              <Button
                                size="sm"
                                variant="ghost"
                                leftIcon={<RotateCcw size={13} />}
                                className="mt-2"
                                disabled={busy || editorBusy || dirty}
                                onClick={() => restoreVersion(h.id)}
                              >
                                Restaurar esta versión
                              </Button>
                            )}
                          </div>
                        </li>
                      ))}
                    </ol>
                  </FormSection>
                </div>
              ) : (
                <EmptyState
                  icon={QrCode}
                  variant="inset"
                  title="No se pudo abrir la propuesta"
                  action={<Button variant="outline" onClick={() => void load(openProjectId)}>Reintentar</Button>}
                />
              )}
            </div>
          )}
          {tab === 'services' && global && (!serviceEditorOpen || !pack) && (
            <ExperienceLibrary
              kind="services"
              headingRef={serviceLibraryHeading}
              search={serviceSearch}
              onSearch={setServiceSearch}
              onCreate={() => openService({ ...blankPackage })}
              editable={write}
              busy={busy || editorBusy}
              items={libraryServices.map((item) => ({
                id: item.id,
                name: item.name,
                icon: item.mode === 'VIDEO' ? Video : Package,
                onOpen: () => openService(pack?.id === item.id ? pack : item),
                summary: item.id ? (
                  <>
                    <span className="whitespace-nowrap text-xs font-semibold tabular-nums text-ink-muted">
                      {Number(item.price) > 0 ? formatCurrency(item.price) : 'Sin precio'}
                    </span>
                    <Badge variant={item.isActive ? 'brand' : 'neutral'}>{item.isActive ? 'Activo' : 'Borrador'}</Badge>
                  </>
                ) : <Badge variant="warning">Sin guardar</Badge>,
              }))}
            />
          )}
          {tab === 'services' && global && serviceEditorOpen && pack && (
            <div ref={serviceEditor} tabIndex={-1} role="region" aria-label="Editor de servicio" className="grid min-w-0 grid-cols-1 gap-3 focus:outline-none">
              <div>
                <Button
                  variant="outline"
                  size="sm"
                  leftIcon={<ArrowLeft aria-hidden="true" size={16} />}
                  disabled={busy || editorBusy}
                  sx={{ minHeight: 44 }}
                  onClick={returnToServiceLibrary}
                >
                  Volver a servicios
                </Button>
              </div>
              <ExperienceServiceEditor
                value={pack}
                templates={config.templates}
                onChange={setPack}
                editable={write}
                busy={busy}
                onSave={() =>
                  void run(async () => {
                    setPack(
                      await api.savePackage({
                        ...pack,
                        id: pack.id || undefined,
                        expectedVersion: pack.version,
                      }),
                    );
                  }, 'Servicio guardado')
                }
              />
            </div>
          )}
          {tab === 'templates' && global && (!templateEditorOpen || !template) && (
            <ExperienceLibrary
              kind="templates"
              headingRef={templateLibraryHeading}
              search={templateSearch}
              onSearch={setTemplateSearch}
              onCreate={() => openTemplate({
                id: 0,
                version: 1,
                name: 'Nueva plantilla',
                isActive: true,
                sceneJson: demoScene,
                artifactSlug: null,
                artifactJson: null,
              })}
              editable={write}
              busy={busy || editorBusy}
              items={libraryTemplates.map((item) => ({
                id: item.id,
                name: item.name,
                icon: Palette,
                onOpen: () => openTemplate(template?.id === item.id ? template : item),
                summary: item.id ? (
                  <>
                    <span className="text-xs text-ink-muted">Versión {item.version}</span>
                    <Badge variant={item.isActive ? 'brand' : 'neutral'}>{item.isActive ? 'Disponible' : 'Inactiva'}</Badge>
                  </>
                ) : <Badge variant="warning">Sin guardar</Badge>,
              }))}
            />
          )}
          {tab === 'templates' && global && templateEditorOpen && template && (
            <div ref={templateEditor} tabIndex={-1} role="region" aria-label="Editor de plantilla" className="grid min-w-0 grid-cols-1 gap-3 focus:outline-none">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  leftIcon={<ArrowLeft aria-hidden="true" size={16} />}
                  disabled={busy || editorBusy}
                  sx={{ minHeight: 44 }}
                  onClick={returnToTemplateLibrary}
                >
                  Volver a plantillas
                </Button>
                {write && template.id > 0 && (
                  <Button
                    variant="outline"
                    size="sm"
                    aria-label="Duplicar plantilla"
                    leftIcon={<Copy aria-hidden="true" size={15} />}
                    disabled={busy || editorBusy}
                    sx={{ minHeight: 44 }}
                    onClick={() => openTemplate({
                      ...template,
                      id: 0,
                      version: 1,
                      name: `${template.name} copia`,
                      isActive: false,
                      artifactSlug: template.artifactSlug ? `${template.artifactSlug}-copia` : null,
                    })}
                  >
                    Duplicar
                  </Button>
                )}
              </div>
              <FormSection
                icon={Palette}
                title={template.id ? `Editar ${template.name.trim() || 'plantilla'}` : 'Nueva plantilla'}
                description="Los cambios se aplican a nuevos trabajos; cada pedido conserva su propia propuesta."
                density="compact"
                headingLevel={2}
              >
                <div className="mb-3 flex flex-wrap items-center gap-2">
                  {template.id ? (
                    <>
                      <span className="text-xs text-ink-muted">Versión {template.version}</span>
                      <Badge variant={template.isActive ? 'brand' : 'neutral'}>{template.isActive ? 'Disponible' : 'Inactiva'}</Badge>
                    </>
                  ) : <Badge variant="warning">Sin guardar</Badge>}
                </div>
                <FormGrid maxColumns={2}>
                  <Input
                    label="Nombre de plantilla"
                    value={template.name}
                    disabled={!write || busy || editorBusy}
                    onChange={(e) => setTemplate({ ...template, name: e.target.value })}
                  />
                  <Input
                    label="Slug público (opcional)"
                    value={template.artifactSlug ?? ''}
                    disabled={!write || busy || editorBusy}
                    hint="Actívalo para gestionar una experiencia pública de video con tarjeta y QR."
                    onChange={(e) => setTemplate({
                      ...template,
                      artifactSlug: e.target.value.trim().toLowerCase().replace(/[^a-z0-9-]/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '') || null,
                      artifactJson: e.target.value.trim() ? (template.artifactJson ?? toArtifactConfig()) : null,
                    })}
                  />
                </FormGrid>
                <div className="mt-6">
                  {write ? (
                    <fieldset disabled={busy || editorBusy} className="min-w-0">
                      {template.artifactSlug ? (
                        <ArtifactTemplateEditor
                          value={template.artifactJson ?? toArtifactConfig()}
                          onChange={(artifactJson) => setTemplate({ ...template, artifactJson })}
                          assets={config.assets}
                          onUploaded={uploaded}
                          onBusyChange={setEditorBusy}
                        />
                      ) : (
                        <SceneEditor
                          value={template.sceneJson}
                          onChange={(sceneJson) => setTemplate({ ...template, sceneJson })}
                          assets={config.assets}
                          onUploaded={uploaded}
                          onBusyChange={setEditorBusy}
                        />
                      )}
                      <FormControlLabel
                        className="mt-5"
                        control={
                          <Checkbox
                            checked={template.isActive}
                            onChange={(e) =>
                              setTemplate({ ...template, isActive: e.target.checked })
                            }
                          />
                        }
                        label="Disponible para nuevos servicios"
                      />
                    </fieldset>
                  ) : (
                    <p className="text-sm text-ink-muted">
                      Puedes consultar y previsualizar esta plantilla.
                    </p>
                  )}
                </div>
                <div className="mt-6 flex flex-wrap justify-end gap-2 border-t border-line pt-5">
                  <Button
                    variant="outline"
                    leftIcon={<Eye size={15} />}
                    disabled={editorBusy}
                    onClick={() =>
                      setPreview({ scene: template.sceneJson, base: '/experiences/admin' })
                    }
                  >
                    Previsualizar plantilla
                  </Button>
                  {template.artifactSlug && (
                    <Button
                      component="a"
                      target="_blank"
                      rel="noopener noreferrer"
                      variant="outline"
                      leftIcon={<ArrowUpRight size={15} />}
                      href={template.artifactSlug === 'renzo'
                        ? '/experiencias/renzo'
                        : template.artifactJson?.kind === 'AUDIO'
                          ? `/experiencias/audio/${template.artifactSlug}`
                          : `/experiencias/plantillas/${template.artifactSlug}`}
                    >
                      Abrir experiencia pública
                    </Button>
                  )}
                  {write && (
                    <Button
                      leftIcon={<Save size={15} />}
                      isLoading={busy}
                      disabled={editorBusy}
                      onClick={() =>
                        void run(async () => {
                          setTemplate(
                            await api.saveTemplate({
                              ...template,
                              id: template.id || undefined,
                              expectedVersion: template.version,
                              artifactSlug: template.artifactSlug ?? null,
                              artifactJson: template.artifactSlug ? (template.artifactJson ?? toArtifactConfig()) : null,
                            }),
                          );
                        }, 'Plantilla guardada')
                      }
                    >
                      Guardar plantilla
                    </Button>
                  )}
                </div>
              </FormSection>
            </div>
          )}
        </>
      )}
    </div>
  );

  return (
    <div className="grid min-w-0 gap-3 sm:gap-4">
      <AdminPageHeader
        className="mb-0"
        eyebrow="Estudio creativo"
        title="Experiencias QR"
        icon={QrCode}
        scope={tab === 'projects' && openProjectId === null && isSuperAdmin && (
          <BranchSelector
            fullWidth
            value={branchId}
            branches={branches}
            onChange={setBranchId}
            allowAll
            onSelectAll={setGlobalScope}
            isLoading={isLoadingBranches}
            hasError={Boolean(branchesError)}
            disabled={loading || busy || editorBusy}
          />
        )}
        action={
          <>
            {tab === 'demo' ? (
              <Button
                component={Link}
                to="/experiencias/demo"
                target="_blank"
                rel="noopener noreferrer"
                size="sm"
                leftIcon={<ArrowUpRight aria-hidden="true" size={16} />}
                sx={{ minHeight: 44 }}
              >
                Abrir demostración
              </Button>
            ) : fabianExample}
            <AdminHeaderRefreshButton
              isLoading={loading}
              disabled={busy || editorBusy}
              onClick={() => {
                setLoading(true);
                void refresh();
              }}
            />
          </>
        }
      />
      <ResponsiveSectionNav
        variant="sidebar"
        navigationLabel="Secciones de experiencias QR"
        label="Sección de experiencias"
        groups={sections}
        value={tab}
        disabled={busy || editorBusy}
        onChange={changeSection}
      >
        {workspace}
      </ResponsiveSectionNav>
      <Modal
        isOpen={Boolean(preview)}
        onClose={() => setPreview(null)}
        title="Vista previa privada"
        icon={Eye}
        maxWidth="lg"
        density="compact"
        contentLayout="sections"
      >
        {media.loading ? (
          <p role="status" className="py-12 text-center text-sm text-ink-muted">
            Cargando archivos…
          </p>
        ) : media.error ? (
          <Alert variant="danger">{media.error}</Alert>
        ) : preview && (
          <ExperienceViewer
            scene={preview.scene}
            media={media.media}
            mode={preview.scene.content === 'VIDEO' ? 'VIDEO' : 'AR'}
            url={preview.url}
            expiresAt={preview.expiresAt}
          />
        )}
      </Modal>
    </div>
  );
}
