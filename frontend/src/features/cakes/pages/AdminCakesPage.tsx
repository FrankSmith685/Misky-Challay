import { useSearchParams } from 'react-router-dom';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CalendarDays, CheckCircle2, ChevronDown, ClipboardList, Factory, Info,
  MapPin, PackageCheck, RefreshCw, Settings2, Sparkles, WalletCards,
} from 'lucide-react';
import toast from '@components/mui/MuiToast';
import { Button } from '@components/ui/Button';
import { Card } from '@components/ui/Card';
import { Pagination } from '@components/ui/Pagination';
import { ResponsiveSectionNav } from '@components/ui/ResponsiveSectionNav';
import { AdminHeaderRefreshButton } from '@features/admin/components/AdminHeaderControls';
import { AdminPageHeader } from '@features/admin/components/AdminPageHeader';
import { AdminRecordBack } from '@features/admin/components/AdminRecordList';
import { focusAdminRecordView } from '@features/admin/utils/focusAdminRecordView';
import { useLiveRefresh } from '@services/realtime';
import { getApiErrorMessage } from '@services/api/client';
import { useActiveBranch } from '@features/admin/hooks/useActiveBranch';
import { BranchSelector } from '@features/admin/components/BranchSelector';
import { ModuleLoader, TableLoader } from '@components/common/PageLoader';
import { LoadError } from '@components/common/LoadError';
import { usePermissions } from '@hooks/usePermissions';
import { PERM } from '@constants/permissions';
import { formatDateOnly } from '@lib/format';
import {
  cakesApi, type CakeCommissionReport, type CakeConfiguration, type DesignRequest,
  type ProductionTask, type Station, type StationCapacity,
} from '../cakes.service';
import RecipeEditor from '../components/RecipeEditor';
import { CakeOverview } from '../components/CakeOverview';
import { CakeProductPicker } from '../components/CakeProductPicker';
import { CommissionManager } from '../components/CommissionManager';
import { CakeFinanceBoard } from '../components/CakeFinanceBoard';
import { ProductionSettings } from '../components/ProductionSettings';
import { CakeProductionBoard } from '../components/CakeProductionBoard';
import { CakeDesignBoard } from '../components/CakeDesignBoard';
import { CapacityProductReference } from '../components/CapacityProductReference';

type Tab = 'overview' | 'recipes' | 'capacity' | 'designs' | 'production' | 'finances' | 'commissions';
const TABS: Array<{ id: Tab; label: string; icon: typeof Settings2 }> = [
  { id: 'production', label: 'Producción', icon: ClipboardList },
  { id: 'designs', label: 'Diseños especiales', icon: Sparkles },
  { id: 'capacity', label: 'Capacidad', icon: CalendarDays },
  { id: 'overview', label: 'Productos y preparación', icon: Settings2 },
  { id: 'recipes', label: 'Recetas y tiempos', icon: PackageCheck },
  { id: 'finances', label: 'Costos y gastos', icon: WalletCards },
  { id: 'commissions', label: 'Comisiones', icon: WalletCards },
];
const TAB_GROUPS: Array<{ label: string; ids: Tab[] }> = [
  { label: 'Operación', ids: ['production', 'designs', 'capacity'] },
  { label: 'Productos', ids: ['overview', 'recipes'] },
  { label: 'Finanzas', ids: ['finances', 'commissions'] },
];

const TAB_SCOPE: Record<Tab, { label: string; detail: string }> = {
  overview: { label: 'Todos los productos', detail: 'La lista reúne los productos con preparación configurada, aunque pertenezcan a distintas categorías.' },
  recipes: { label: 'Un producto', detail: 'La receta y los tiempos pertenecen al producto y sus presentaciones. Esta configuración se comparte entre sucursales.' },
  capacity: { label: 'Sucursal y fecha', detail: 'Los productos por encargo que usan una misma etapa comparten sus minutos disponibles. La capacidad se planifica por sucursal, día y etapa.' },
  designs: { label: 'Por solicitud', detail: 'Cada solicitud tiene su propio producto y se atiende en la sucursal. Aplica a tortas que admiten cotización o adaptación a medida.' },
  production: { label: 'Por pedido', detail: 'Las tareas se organizan por pedido y etapa en la sucursal, con los productos que incluye cada pedido.' },
  finances: { label: 'Sucursal y período', detail: 'El informe reúne pedidos, gastos y pagos de la sucursal en el período elegido, incluidos los gastos compartidos.' },
  commissions: { label: 'Liquidación mensual global', detail: 'Agrupa los cobros de todas las sucursales en un único pago mensual, con créditos, transferencias previas y detalle por pedido.' },
};

const TAB_HELP: Record<Tab, { purpose: string; actions: string[]; result: string }> = {
  overview: {
    purpose: 'Define qué productos puedes ofrecer y cómo los compra el cliente.',
    actions: ['Crea una torta o completa un producto en borrador de Catálogo con perfil y receta.', 'Comprueba el modo de venta, el precio y la anticipación.', 'Clasifica sus insumos en Inventario y publica desde Catálogo cuando esté lista.'],
    result: 'El modo determina si el cliente compra una torta clásica, la personaliza o solicita una cotización.',
  },
  recipes: {
    purpose: 'Indica qué insumos consume cada presentación y cuánto tiempo requiere cada etapa.',
    actions: ['Elige una presentación y guarda su receta.', 'Ajusta los minutos base, por presentación y por opción.'],
    result: 'La receta conecta los pedidos con Inventario; los tiempos alimentan la capacidad y las tareas de cocina.',
  },
  capacity: {
    purpose: 'Planifica la capacidad compartida de la sucursal por día y etapa.',
    actions: ['Selecciona sucursal, día y estación.', 'Consulta los minutos ya comprometidos.', 'Guarda una capacidad igual o mayor que lo reservado y confirmado.'],
    result: 'Cada pedido ocupa minutos según los tiempos de sus productos. Los productos ya preparados se controlan por existencias.',
  },
  designs: {
    purpose: 'Convierte la idea del cliente en una cotización clara y aprobable.',
    actions: ['Revisa la solicitud, porciones, fecha y referencias.', 'Calcula materiales, mano de obra, empaque y minutos por etapa.', 'Envía precio, fecha de entrega, vigencia y condiciones.', 'El cliente acepta la propuesta antes de pagar.'],
    result: 'Al aceptar, la cotización se vincula al pedido y la operación puede planificar capacidad, producción e inventario.',
  },
  production: {
    purpose: 'Coordina las etapas de los productos encargados en la sucursal.',
    actions: ['Asigna una persona e inicia la tarea.', 'Registra materiales reales y completa control de calidad.', 'Marca la etapa como terminada o bloqueada según corresponda.'],
    result: 'El avance actualiza la operación y el consumo real corrige inventario y costos.',
  },
  finances: {
    purpose: 'Mide cuánto deja cada torta y mantiene conciliados sus gastos y pagos.',
    actions: ['Filtra la sucursal y el período que quieres revisar.', 'Compara ventas, materiales, gastos, tarifas y comisión.', 'Corrige los costos incompletos por pedido.', 'Registra gastos, pagos a proveedores y tarifas con su comprobante.'],
    result: 'El tablero muestra el margen de las tortas y el resultado operativo estimado con los movimientos registrados.',
  },
  commissions: {
    purpose: 'Paga la comisión acumulada en una sola liquidación cada mes.',
    actions: ['Revisa los cobros y créditos del período.', 'Consulta el cierre mensual y su vencimiento.', 'Vincula la tarjeta de la empresa o registra un pago verificado.'],
    result: 'Cada período conserva su historial y admite un único pago confirmado, con conciliación para evitar duplicados.',
  },
};

const STATIONS: Station[] = ['DESIGN', 'BAKING', 'COOLING', 'FILLING', 'DECORATING', 'QA', 'DISPATCH'];
const CAPACITY_PAGE_SIZE = 10;
const STATION_LABELS: Record<Station, string> = {
  DESIGN: 'Diseño', BAKING: 'Horneado', COOLING: 'Enfriado', FILLING: 'Relleno',
  DECORATING: 'Decoración', QA: 'Calidad', DISPATCH: 'Despacho',
};
const DEFAULT_STATION_CAPACITY: Record<Station, number> = { DESIGN: 120, BAKING: 180, COOLING: 180, FILLING: 180, DECORATING: 180, QA: 90, DISPATCH: 90 };
const capacityOrigin = (row: StationCapacity) => row.configurationSource === 'MANUAL' ? 'Ajustada manualmente'
  : row.configurationSource === 'DEFAULT' ? 'Valor automático restaurado'
    : row.configurationSource === 'BASE_VALUE' || (!row.configurationSource && row.capacityMinutes === DEFAULT_STATION_CAPACITY[row.station])
      ? 'Coincide con el valor base inicial' : 'Valor guardado';
const STATION_HELP: Record<Station, string> = {
  DESIGN: 'Revisión del diseño y preparación de referencias.',
  BAKING: 'Horneado de bizcochos y bases.',
  COOLING: 'Enfriado antes de rellenar o decorar.',
  FILLING: 'Relleno, armado y nivelado.',
  DECORATING: 'Cobertura, decoración y acabados.',
  QA: 'Control de calidad, empaque y revisión final.',
  DISPATCH: 'Preparación y entrega a reparto o recojo.',
};
const todayInLima = () => {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Lima', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date());
  const value = (type: string) => parts.find((part) => part.type === type)?.value ?? '';
  return `${value('year')}-${value('month')}-${value('day')}`;
};

const CakeAdminPage = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const linkedProductId = Number(searchParams.get('producto')) || null;
  const linkedTab = searchParams.get('seccion') ?? (searchParams.get('accion') === 'completar' ? 'overview' : null);
  const linkedRecipePanel = searchParams.get('panel') === 'timings' ? 'timings' : 'recipe';
  const linkedOrderNumber = searchParams.get('pedido') ?? '';
  const linkedTaskId = Number(searchParams.get('tarea')) || undefined;
  const linkedBranchId = Number(searchParams.get('branchId')) || null;
  const { can, canAny, isSuperAdmin } = usePermissions();
  const { branchId: selectedBranchId, branches, setBranchId, setGlobalScope, isLoadingBranches, branchesError, reloadBranches } = useActiveBranch({ allowAll: isSuperAdmin });
  const visibleTabs = TABS.filter(({ id }) => id === 'commissions'
    ? isSuperAdmin
    : id === 'finances'
      ? can(PERM.CAKE_FINANCE_READ)
      : id === 'overview'
        ? canAny(PERM.CATALOG_CUSTOMIZATION_WRITE, PERM.KITCHEN_READ)
        : id === 'designs'
          ? can(PERM.CATALOG_CUSTOMIZATION_WRITE)
          : id === 'capacity'
            ? canAny(PERM.KITCHEN_READ, PERM.GEO_READ)
            : id === 'production'
              ? can(PERM.KITCHEN_READ)
              : can(PERM.CATALOG_CUSTOMIZATION_WRITE));
  const linkedDestination = linkedTab && visibleTabs.some((entry) => entry.id === linkedTab)
    ? linkedTab as Tab
    : linkedProductId && visibleTabs.some((entry) => entry.id === 'recipes') ? 'recipes' : null;
  const defaultTab = (['production', 'overview'] as const).find((id) => visibleTabs.some((entry) => entry.id === id));
  const tab = linkedDestination ?? defaultTab ?? visibleTabs[0]?.id ?? 'overview';
  const selectedCakeId = linkedProductId;
  const recipePanel = linkedRecipePanel;
  const defaultProduction = tab === 'production' && !linkedTab && !linkedProductId && !linkedBranchId;
  const authorizedLinkedBranch = linkedBranchId && branches.some((branch) => branch.id === linkedBranchId) ? linkedBranchId : null;
  const branchId = authorizedLinkedBranch ?? selectedBranchId ?? (defaultProduction && !branchesError ? branches[0]?.id ?? null : null);
  const [config, setConfig] = useState<CakeConfiguration[]>([]);
  const [recipeListOpen, setRecipeListOpen] = useState(false);
  const recipeList = useRef<HTMLDivElement>(null);
  const recipeRecord = useRef<HTMLDivElement>(null);
  const [designs, setDesigns] = useState<DesignRequest[]>([]);
  const [capacities, setCapacities] = useState<StationCapacity[]>([]);
  const [tasks, setTasks] = useState<ProductionTask[]>([]);
  const [commissions, setCommissions] = useState<CakeCommissionReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [capacityDate, setCapacityDate] = useState(todayInLima);
  const [capacityStation, setCapacityStation] = useState<Station>('BAKING');
  const [capacityMinutes, setCapacityMinutes] = useState(480);
  const capacityDirty = useRef(false);
  const capacitySource = `${branchId}:${capacityDate}:${capacityStation}`;
  const previousCapacitySource = useRef(capacitySource);
  const sequence = useRef(0);
  const sourceKey = `${branchId}:${tab}`;
  const currentSource = useRef(sourceKey); currentSource.current = sourceKey;
  const loadedSourceRef = useRef('');
  const [loadedSource, setLoadedSource] = useState('');
  const needsBranch = tab !== 'overview' && tab !== 'recipes' && tab !== 'commissions';

  const selectSection = (next: Tab, productId?: number, panel?: 'recipe' | 'timings', nextBranchId?: number | null) => {
    setError('');
    if (next === 'recipes' && productId !== undefined) setRecipeListOpen(false);
    setSearchParams(current => {
      const params = new URLSearchParams(current);
      params.set('seccion', next);
      if (productId !== undefined) params.set('producto', String(productId));
      if (panel === 'timings') params.set('panel', panel);
      if (panel === 'recipe') params.delete('panel');
      if (nextBranchId === null) params.delete('branchId');
      else if (nextBranchId !== undefined) params.set('branchId', String(nextBranchId));
      params.delete('accion');
      return params;
    });
  };
  const selectBranch = (next: number | null) => {
    if (next === null) setGlobalScope(); else setBranchId(next);
    selectSection(tab, undefined, undefined, next);
  };

  useEffect(() => {
    if (previousCapacitySource.current !== capacitySource) { previousCapacitySource.current = capacitySource; capacityDirty.current = false; }
    if (capacityDirty.current) return;
    const existing = capacities.find((row) => row.workDate === capacityDate && row.station === capacityStation);
    setCapacityMinutes(existing?.capacityMinutes ?? DEFAULT_STATION_CAPACITY[capacityStation]);
  }, [capacities, capacityDate, capacityStation, capacitySource]);

  const load = useCallback(async (background = false) => {
    if (needsBranch && (!branchId || branchesError)) return;
    const request = ++sequence.current;
    const source = currentSource.current;
    const valid = () => request === sequence.current && source === currentSource.current;
    if (background && loadedSourceRef.current === source) setRefreshing(true);
    else setLoading(true);
    try {
      if (tab === 'overview' || tab === 'recipes') { const rows = await cakesApi.configuration(); if (valid()) setConfig(rows); }
      if (tab === 'designs' && branchId) { const rows = await cakesApi.designBoard(branchId); if (valid()) setDesigns(rows); }
      if (tab === 'capacity' && branchId) { const rows = await cakesApi.capacities(branchId); if (valid()) setCapacities(rows); }
      if (tab === 'production' && branchId) { const rows = await cakesApi.tasks(branchId); if (valid()) setTasks(rows); }
      if (tab === 'commissions') { const rows = await cakesApi.commissions(); if (valid()) setCommissions(rows); }
      if (valid()) { setError(''); loadedSourceRef.current = source; setLoadedSource(source); }
    } catch (cause) { if (valid()) setError(getApiErrorMessage(cause)); }
    finally { if (valid()) { setLoading(false); setRefreshing(false); } }
  }, [branchId, branchesError, needsBranch, tab]);
  useEffect(() => {
    if (!isLoadingBranches) void load();
    const cancelPendingReads = () => { sequence.current++; };
    return cancelPendingReads;
  }, [isLoadingBranches, load]);
  useLiveRefresh(['production', 'designs', 'availability', 'finance', 'catalog'], () => load(true), { enabled: !isLoadingBranches });

  const saveCapacity = async () => {
    if (!branchId || !can(PERM.GEO_WRITE)) return;
    try {
      await cakesApi.setCapacity({
        branchId, workDate: capacityDate, station: capacityStation, capacityMinutes,
      });
      capacityDirty.current = false;
      toast.success('Capacidad guardada para el día y la estación');
      await load();
    } catch (cause) {
      setError(getApiErrorMessage(cause));
    }
  };
  const restoreCapacity = async () => {
    if (!branchId || !can(PERM.GEO_WRITE)) return;
    try {
      await cakesApi.restoreCapacity({ branchId, workDate: capacityDate, station: capacityStation });
      toast.success('Capacidad automática restaurada');
      await load();
    } catch (cause) {
      setError(getApiErrorMessage(cause));
    }
  };

  const changeTask = async (task: ProductionTask, status: 'IN_PROGRESS' | 'BLOCKED' | 'DONE', incidentReason?: string) => {
    if (!branchId) return;
    await cakesApi.updateTask(task.id, { branchId, status, ...(incidentReason ? { incidentReason } : {}) });
    toast.success('Estado de la tarea actualizado');
    await load();
  };

  const selectedProduct = config.find((entry) => entry.product.id === selectedCakeId)?.product;
  const selectedProductIsReady = selectedProduct?.preparationMode === 'READY_STOCK';
  const help = tab === 'recipes' && selectedProductIsReady ? {
    purpose: 'Conecta cada presentación con las existencias de producto terminado que usará la venta.',
    actions: ['Registra el artículo como Producto terminado en Inventario y carga su saldo por sucursal.', 'Elige el artículo y la cantidad a descontar para cada presentación.', 'Guarda la conexión y vuelve a Catálogo para publicar.'],
    result: 'El pedido reserva las existencias disponibles y las descuenta al atenderse. El precio de venta se configura en Catálogo.',
  } : TAB_HELP[tab];
  const activeTab = TABS.find((item) => item.id === tab);
  const scopeHelp = tab === 'recipes' && selectedProductIsReady
    ? 'La conexión con Inventario y las reglas pertenecen al producto. Las existencias disponibles se controlan en cada sucursal.'
    : TAB_SCOPE[tab].detail;
  const scopeLocation = tab === 'commissions' ? 'Todas las sucursales'
    : needsBranch
    ? branches.find(branch => branch.id === branchId)?.name ?? 'Selecciona una sucursal'
    : 'Configuración compartida entre sucursales';
  const navigationGroups = TAB_GROUPS.map(({ label, ids }) => ({
    label,
    items: visibleTabs.filter(({ id }) => ids.includes(id)).map(({ id, ...item }) => ({ ...item, value: id })),
  })).filter(({ items }) => items.length > 0);

  const content = (() => {
    if (needsBranch && !branchId) {
      return <Card className="flex items-start gap-3 border-brand-200 bg-brand-50/60 p-4 text-sm text-brand-900">
        <MapPin aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-brand-700" />
        <div><p className="font-bold">Selecciona una sucursal para continuar</p><p className="mt-1 text-brand-800">Elige la sucursal de trabajo para consultar los datos de esta sección.</p></div>
      </Card>;
    }
    if (loadedSource !== sourceKey) {
      return !error && <TableLoader message={`Cargando ${activeTab?.label.toLowerCase()}…`} label={`Cargando ${activeTab?.label.toLowerCase()}`} />;
    }
    if (tab === 'overview') return <CakeOverview config={config} canCreate={can(PERM.CATALOG_PRODUCT_WRITE, PERM.CATALOG_CUSTOMIZATION_WRITE)} canEditRules={can(PERM.CATALOG_CUSTOMIZATION_WRITE)} canOpenCatalog={can(PERM.CATALOG_PRODUCT_READ)} onCreated={load} onRecipes={(productId, panel = 'recipe') => selectSection('recipes', productId, panel)} />;
    if (tab === 'recipes') {
      const productId = config.some((entry) => entry.product.id === selectedCakeId) ? selectedCakeId : null;
      return (
        <div className="grid min-w-0 gap-4">
          <div ref={recipeList} tabIndex={-1} className="focus:outline-none" hidden={productId !== null && !recipeListOpen}>
            <CakeProductPicker products={config} selectedId={productId} onSelect={(id) => {
              selectSection('recipes', id);
              focusAdminRecordView(recipeRecord);
            }} />
          </div>
          {productId !== null && (
            <div ref={recipeRecord} tabIndex={-1} role="region" aria-label="Ficha de preparación" className="min-w-0 focus:outline-none" hidden={recipeListOpen}>
              <div className="grid min-w-0 gap-3">
                <AdminRecordBack onClick={() => {
                  setRecipeListOpen(true);
                  focusAdminRecordView(recipeList);
                }}>Volver a productos</AdminRecordBack>
                <Card className="p-4">
                  <h2 className="wrap-anywhere text-base font-extrabold text-ink">{selectedProduct?.name}</h2>
                </Card>
                <div className="flex flex-wrap gap-2 rounded-card border border-line bg-white p-2 shadow-e1" role="tablist" aria-label="Herramientas de receta">
                  <Button role="tab" variant={recipePanel === 'recipe' ? 'primary' : 'ghost'} size="sm" aria-selected={recipePanel === 'recipe'} onClick={() => selectSection('recipes', productId, 'recipe')}>
                    {selectedProductIsReady ? 'Existencias para venta' : 'Receta e insumos'}
                  </Button>
                  <Button role="tab" variant={recipePanel === 'timings' ? 'primary' : 'ghost'} size="sm" aria-selected={recipePanel === 'timings'} onClick={() => selectSection('recipes', productId, 'timings')}>
                    Tiempos y reglas
                  </Button>
                </div>
                {recipePanel === 'recipe' ? <RecipeEditor selectedProductId={productId} branchId={branchId} branches={branches} /> : <ProductionSettings selectedProductId={productId} />}
              </div>
            </div>
          )}
        </div>
      );
    }
    if (tab === 'designs') return <CakeDesignBoard initialRequestId={Number(searchParams.get('solicitud')) || undefined} designs={designs} branchId={branchId} onRefresh={load} />;
    if (tab === 'capacity') return <fieldset className="min-w-0" disabled={!can(PERM.GEO_WRITE)}><CapacityBoard rows={capacities} date={capacityDate} station={capacityStation} minutes={capacityMinutes} onDate={setCapacityDate} onStation={setCapacityStation} onMinutes={(value) => { capacityDirty.current = value !== (capacities.find((row) => row.workDate === capacityDate && row.station === capacityStation)?.capacityMinutes ?? DEFAULT_STATION_CAPACITY[capacityStation]); setCapacityMinutes(value); }} onSave={() => void saveCapacity()} onRestore={() => void restoreCapacity()} /></fieldset>;
    if (tab === 'production') {
      return (
        <CakeProductionBoard
          tasks={tasks}
          branchId={branchId}
          initialOrderNumber={linkedOrderNumber || tasks.find((task) => task.id === linkedTaskId)?.order?.orderNumber || ''}
          initialTaskId={linkedTaskId}
          onStatus={changeTask}
          onRefresh={() => load(true)}
        />
      );
    }
    if (tab === 'commissions') return <CommissionManager report={commissions} onRefresh={load} />;
    return <CakeFinanceBoard branchId={branchId} />;
  })();

  const scope = tab === 'overview' ? (
    <details className="rounded-card border border-line bg-surface p-4">
      <summary className="cursor-pointer text-sm font-bold">Cómo configurar y publicar productos</summary>
      <div className="mt-3 grid gap-3 border-t border-line pt-3">
        <h2 className="text-sm font-bold">{help.purpose}</h2>
        <ol className="list-decimal space-y-1.5 pl-5 text-sm text-ink-muted">
          {help.actions.map((action) => <li key={action}>{action}</li>)}
        </ol>
        <p className="text-xs text-ink-muted">{help.result}</p>
      </div>
    </details>
  ) : (
    <Card role="region" aria-label="Alcance de la sección" shadow="e1" className="p-4">
      <div className="flex min-w-0 items-start gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-card bg-brand-50 text-brand-700 ring-1 ring-brand-100"><Info aria-hidden="true" className="size-4" /></span>
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-extrabold">{activeTab?.label}</h2>
          <p className="mt-1 text-xs font-semibold wrap-anywhere text-brand-800">{TAB_SCOPE[tab].label} · {scopeLocation}</p>
          <p className="mt-1 text-sm leading-relaxed text-ink-muted">{scopeHelp}</p>
          <p className="mt-1 text-xs leading-5 text-ink-muted">{help.result}</p>
        </div>
      </div>
      {tab === 'capacity' && selectedCakeId !== null && <CapacityProductReference productId={selectedCakeId} cachedProduct={selectedProduct}
        cachedConfiguration={config.find(entry => entry.product.id === selectedCakeId)} station={capacityStation} stationLabel={STATION_LABELS[capacityStation]} workDate={capacityDate}
        capacity={capacities.find(row => row.branchId === branchId && row.workDate === capacityDate && row.station === capacityStation)} capacityLoaded={loadedSource === sourceKey}
        canRead={canAny(PERM.CATALOG_CUSTOMIZATION_WRITE, PERM.KITCHEN_READ)}
        onOpen={visibleTabs.some(entry => entry.id === 'recipes') ? () => selectSection('recipes', undefined, 'timings') : undefined} />}
    </Card>
  );

  if (isLoadingBranches) return <ModuleLoader />;
  return (
    <div className="grid min-w-0 gap-4">
      <AdminPageHeader
        className="mb-0"
        eyebrow="Pastelería"
        title="Producción de pastelería"
        icon={Factory}
        scope={tab !== 'commissions' && (
          <BranchSelector
            fullWidth
            value={branchId}
            branches={branches}
            onChange={selectBranch}
            allowAll={isSuperAdmin}
            onSelectAll={() => selectBranch(null)}
            hasError={Boolean(branchesError)}
          />
        )}
        action={
          <AdminHeaderRefreshButton
            label="Actualizar sección"
            onClick={() => void load(true)}
            isLoading={!(needsBranch && !branchId) && (loading || refreshing)}
            disabled={needsBranch && (!branchId || Boolean(branchesError))}
          />
        }
      />
      {branchesError && <LoadError title="No pudimos cargar las sucursales" message={branchesError} onRetry={() => void reloadBranches()} />}
      <ResponsiveSectionNav
        variant="sidebar"
        label="Sección de trabajo"
        navigationLabel="Áreas de producción de tortas"
        value={tab}
        groups={navigationGroups}
        onChange={(value) => { if (value !== tab) selectSection(value as Tab); }}
      >
        <div className="grid min-w-0 gap-4">
          {tab !== 'production' && tab !== 'recipes' && scope}
          {error && <LoadError title="No pudimos actualizar esta sección" message={error} onRetry={() => void load(true)} />}
          <div className="min-w-0" key={sourceKey}>
            {!(needsBranch && branchesError) && content}
          </div>
          {(tab === 'production' || tab === 'recipes') && scope}
          <details className="group overflow-hidden rounded-card border border-line bg-surface shadow-e1">
            <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-2 px-4 py-2.5 text-sm font-bold">
              <span className="flex items-center gap-2"><CheckCircle2 aria-hidden="true" className="size-4 text-brand-700" /> Ruta del producto</span>
              <ChevronDown aria-hidden="true" className="size-4 text-ink-muted group-open:rotate-180" />
            </summary>
            <div className="grid gap-4 border-t border-line p-4">
              <ol className="list-decimal space-y-1.5 pl-5 text-sm text-ink-muted">
                <li><strong>Definir.</strong> Crea el borrador y elige cómo se vende.</li>
                <li><strong>Preparar.</strong> Completa receta, tiempos y revisión alimentaria.</li>
                <li><strong>Ofrecer.</strong> Publica en Catálogo y configura capacidad por sucursal.</li>
                <li><strong>Cumplir.</strong> Cotiza diseños, produce y registra costos.</li>
              </ol>
              <div>
                <h2 className="text-sm font-bold">Alcance de cada sección</h2>
                <p className="mt-1 text-sm leading-relaxed text-ink-muted">La categoría organiza el catálogo. El modo de preparación determina el flujo: por encargo usa receta, tiempos y capacidad; ya preparado usa existencias de producto terminado. Las solicitudes a medida dependen de la personalización que admite la torta.</p>
                <dl className="mt-3 grid gap-3 sm:grid-cols-2">
                  {visibleTabs.map(({ id, label }) => <div key={id} className="min-w-0 border-l-2 border-brand-200 pl-3"><dt className="text-sm font-bold">{label} <span className="font-normal text-brand-700">· {TAB_SCOPE[id].label}</span></dt><dd className="mt-1 text-xs leading-5 text-ink-muted">{TAB_SCOPE[id].detail}</dd></div>)}
                </dl>
              </div>
            </div>
          </details>
        </div>
      </ResponsiveSectionNav>
    </div>
  );
};

const CapacityBoard = ({ rows, date, station, minutes, onDate, onStation, onMinutes, onSave, onRestore }: {
  rows: StationCapacity[];
  date: string;
  station: Station;
  minutes: number;
  onDate: (value: string) => void;
  onStation: (value: Station) => void;
  onMinutes: (value: number) => void;
  onSave: () => void;
  onRestore: () => void;
}) => {
  const [page, setPage] = useState(1);
  const [scope, setScope] = useState<'selected' | 'upcoming'>('selected');
  const existing = rows.find((row) => row.workDate === date && row.station === station);
  const visibleRows = useMemo(() => scope === 'selected' ? rows.filter((row) => row.workDate === date) : rows, [date, rows, scope]);
  const totalPages = Math.max(1, Math.ceil(visibleRows.length / CAPACITY_PAGE_SIZE));
  const pageRows = visibleRows.slice((page - 1) * CAPACITY_PAGE_SIZE, page * CAPACITY_PAGE_SIZE);
  useEffect(() => { if (page > totalPages) setPage(totalPages); }, [page, totalPages]);
  const committed = (existing?.reservedMinutes ?? 0) + (existing?.confirmedMinutes ?? 0);
  const valid = Boolean(date) && Number.isInteger(minutes) && minutes >= committed && minutes <= 1440;
  const previewAvailable = Math.max(0, minutes - committed);
  const isClosed = minutes === 0;
  const savedCapacity = existing?.capacityMinutes ?? DEFAULT_STATION_CAPACITY[station];
  const dirty = minutes !== savedCapacity;
  return <section className="space-y-4">
    <Card className="border-brand-200 bg-brand-50/60 p-4"><div className="flex items-start gap-3"><span className="grid size-9 shrink-0 place-items-center rounded-card bg-white text-brand-700 shadow-sm"><Info className="size-4" /></span><div><h2 className="text-base font-black text-ink">¿Cómo se calcula la disponibilidad?</h2><p className="mt-1 text-sm leading-5 text-ink-muted">Cada etapa tiene una bolsa de minutos para todos los productos por encargo de la sucursal. Los pedidos ocupan parte de esa bolsa según los tiempos de sus productos.</p></div></div><div className="mt-4 grid gap-2 text-xs sm:grid-cols-2 lg:grid-cols-4"><div className="rounded-lg border border-brand-100 bg-white p-3"><strong className="text-ink">Capacidad planificada</strong><p className="mt-1 text-ink-muted">Total de minutos que ofreces en esta etapa y día. Este valor sí se puede editar.</p></div><div className="rounded-lg border border-brand-100 bg-white p-3"><strong className="text-ink">Reservado</strong><p className="mt-1 text-ink-muted">Minutos apartados temporalmente por pedidos en proceso de confirmación.</p></div><div className="rounded-lg border border-brand-100 bg-white p-3"><strong className="text-ink">Confirmado</strong><p className="mt-1 text-ink-muted">Minutos comprometidos por pedidos confirmados.</p></div><div className="rounded-lg border border-brand-100 bg-white p-3"><strong className="text-ink">Disponible</strong><p className="mt-1 text-ink-muted">Lo que queda para aceptar pedidos: planificada menos reservado y confirmado.</p></div></div><p className="mt-3 text-xs leading-5 text-ink-muted"><strong className="text-ink">Ejemplo:</strong> 180 min planificados − 30 min reservados − 60 min confirmados = <strong className="text-ink">90 min disponibles</strong>. Una presentación que requiere 30 min de esta etapa ocuparía 30 min de esa misma bolsa.</p></Card>
    <Card className="p-5">
      <h2 className="text-lg font-black">Planifica el trabajo de una etapa</h2>
      <p className="mt-1 text-sm text-ink-muted">Indica cuántos minutos puede trabajar tu equipo en esta etapa durante ese día, entre todos los pedidos. El tiempo que requiere cada torta se toma de Recetas y tiempos.</p>
      <p className="mt-2 rounded-field bg-brand-50 p-3 text-xs leading-5 text-brand-900">{existing ? `${capacityOrigin(existing)}: ${savedCapacity} min guardados.` : 'Esta etapa y fecha todavía no tienen capacidad guardada.'} Valor base inicial de {STATION_LABELS[station].toLowerCase()}: {existing?.defaultCapacityMinutes ?? DEFAULT_STATION_CAPACITY[station]} min. Ajusta la capacidad al trabajo disponible en tu sucursal; no copies aquí los minutos de la receta.</p>
      <div className="mt-5 grid gap-4 lg:grid-cols-3">
        <label className="text-sm font-bold">Día<input type="date" value={date} onChange={(event) => { onDate(event.target.value); setScope('selected'); setPage(1); }} className="mt-1 block w-full rounded-lg border border-line p-2 font-normal" /></label>
        <label className="text-sm font-bold">Etapa de producción<select value={station} onChange={(event) => onStation(event.target.value as Station)} className="mt-1 block w-full rounded-lg border border-line bg-white p-2 font-normal">{STATIONS.map((entry) => <option key={entry} value={entry}>{STATION_LABELS[entry]}</option>)}</select><span className="mt-1 block text-xs font-normal text-ink-muted">{STATION_HELP[station]}</span></label>
        <label className="text-sm font-bold">Capacidad planificada (minutos)<input type="number" min={committed} max="1440" value={minutes} disabled={isClosed} onChange={(event) => onMinutes(Number(event.target.value))} className="mt-1 block w-full rounded-lg border border-line p-2 font-normal disabled:cursor-not-allowed disabled:bg-surface-muted" /><span className="mt-1 block text-xs font-normal text-ink-muted">Máximo de minutos que ofreces para esta etapa ese día.</span></label>
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4 lg:col-span-3"><p className="text-xs leading-5 text-ink-muted">Los cambios se aplican a la etapa y fecha seleccionadas al guardarlos.</p><div className="flex flex-wrap gap-2"><Button leftIcon={<RefreshCw className="size-4" />} disabled={!valid || !dirty} onClick={onSave}>{isClosed ? 'Guardar cierre' : dirty ? 'Guardar cambios' : 'Guardar capacidad'}</Button><Button variant="outline" disabled={!existing || committed > 0 || dirty} onClick={onRestore}>Restaurar automático</Button>{dirty && <Button variant="ghost" onClick={() => onMinutes(savedCapacity)}>Descartar cambios</Button>}</div></div>
      </div>
      <label className="mt-4 flex items-start gap-3 rounded-xl border border-line bg-surface-muted/40 p-4 text-sm"><input type="checkbox" checked={isClosed} disabled={committed > 0} onChange={(event) => onMinutes(event.target.checked ? 0 : Math.max(committed, existing?.capacityMinutes || DEFAULT_STATION_CAPACITY[station], 1))} className="mt-0.5 size-4 accent-brand-600" /><span><strong>Cerrar esta etapa para nuevos pedidos</strong><span className="mt-1 block text-xs font-normal leading-5 text-ink-muted">Cero minutos bloquea pedidos nuevos en esta etapa. No puedes cerrarla si ya tiene minutos reservados o confirmados.</span></span></label>
      {dirty ? <div role="status" className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-900"><strong>Cambio pendiente:</strong> la tabla conserva la capacidad guardada de {savedCapacity} min. Guarda los cambios para aplicar {minutes} min.</div> : <p className={`mt-3 text-xs ${minutes < committed ? 'font-semibold text-red-700' : 'text-ink-muted'}`}>{existing ? `Capacidad guardada: ${savedCapacity} min. Ya comprometidos: ${committed} min (reservados ${existing.reservedMinutes} + confirmados ${existing.confirmedMinutes}).` : `Se muestra el valor base automático de ${savedCapacity} min para esta fecha.`} {minutes < committed && 'No puedes reducirla por debajo de lo comprometido.'}</p>}
      <div className="mt-5 flex items-center justify-between gap-3 border-t border-line pt-4"><p className="text-sm font-bold text-ink">Resumen de disponibilidad</p><p className="text-xs text-ink-muted">{dirty ? 'Vista previa del cambio' : 'Valores guardados'}</p></div>
      <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4"><div className={`rounded-xl border p-3 ${dirty ? 'border-amber-200 bg-amber-50' : 'border-line bg-white'}`}><p className="text-xs text-ink-muted">{dirty ? 'Nuevo plan' : 'Planificada'}</p><p className="mt-1 text-lg font-black text-ink">{minutes} min</p>{dirty && <p className="mt-1 text-label text-amber-800">Sin guardar</p>}</div><div className="rounded-xl border border-line bg-white p-3"><p className="text-xs text-ink-muted">Reservada</p><p className="mt-1 text-lg font-black text-amber-800">{existing?.reservedMinutes ?? 0} min</p></div><div className="rounded-xl border border-line bg-white p-3"><p className="text-xs text-ink-muted">Confirmada</p><p className="mt-1 text-lg font-black text-brand-800">{existing?.confirmedMinutes ?? 0} min</p></div><div className="rounded-xl border border-brand-200 bg-brand-50 p-3"><p className="text-xs text-brand-800">Disponible estimada</p><p className="mt-1 text-lg font-black text-brand-900">{previewAvailable} min</p>{dirty && <p className="mt-1 text-label text-brand-800">Al guardar</p>}</div></div>
      <div role="note" aria-label="Cálculo de disponibilidad" className="mt-3 rounded-card border border-brand-100 bg-brand-50/50 p-3 text-sm leading-6 text-ink">
        <p className="text-xs font-semibold text-brand-800">{STATION_LABELS[station]} · {date ? formatDateOnly(`${date}T12:00:00-05:00`) : 'Elige un día'} · Capacidad compartida</p>
        {valid ? <p className="mt-1">{minutes} min planificados − {existing?.reservedMinutes ?? 0} min reservados − {existing?.confirmedMinutes ?? 0} min confirmados = <strong>{previewAvailable} min disponibles</strong>.</p>
          : <p role="alert" className="mt-1 text-red-700">Elige una fecha y una capacidad entera entre {committed} y 1440 min para cubrir los minutos ya comprometidos.</p>}
        {dirty && <p className="mt-1 text-xs text-ink-muted">Esta cuenta es una vista previa; se aplica cuando guardes los cambios.</p>}
      </div>
      <details className="mt-3 text-xs leading-5 text-ink-muted"><summary className="min-h-8 cursor-pointer font-semibold text-brand-700">Qué hacen «Restaurar automático» y «Cerrar esta etapa»</summary><div className="mt-1 space-y-1"><p><strong>Restaurar automático:</strong> vuelve al valor base de {STATION_LABELS[station].toLowerCase()} ({DEFAULT_STATION_CAPACITY[station]} min), o a 0 si la sucursal está cerrada ese día.</p><p><strong>Cerrar esta etapa:</strong> prepara un cambio a 0 min para bloquear nuevos pedidos que necesiten esta etapa ese día. Pulsa «Guardar cierre» para aplicarlo. Ambas acciones requieren que no haya minutos reservados ni confirmados.</p></div></details>
    </Card>
    <Card className="p-0">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line bg-surface-muted/40 px-4 py-3"><div><p className="text-sm font-bold text-ink">Planificación de capacidad</p><p className="mt-0.5 text-xs text-ink-muted">La disponibilidad se calcula automáticamente con reservas y confirmaciones.</p></div><div className="flex rounded-lg border border-line bg-white p-1" role="group" aria-label="Alcance de la capacidad"><button type="button" onClick={() => { setScope('selected'); setPage(1); }} className={`rounded-md px-3 py-1.5 text-xs font-bold ${scope === 'selected' ? 'bg-brand-700 text-white' : 'text-ink-muted hover:bg-brand-50'}`}>Fecha seleccionada</button><button type="button" onClick={() => { setScope('upcoming'); setPage(1); }} className={`rounded-md px-3 py-1.5 text-xs font-bold ${scope === 'upcoming' ? 'bg-brand-700 text-white' : 'text-ink-muted hover:bg-brand-50'}`}>Próximos días</button></div></div>
      <div className="hidden overflow-x-auto md:block">
         <table className="w-full min-w-[640px] text-left text-sm"><caption className="sr-only">Capacidad planificada y disponibilidad por etapa</caption><thead className="bg-surface-muted text-xs uppercase text-ink-muted"><tr><th className="p-4">Fecha</th><th className="p-4">Etapa</th><th className="p-4">Planificada</th><th className="p-4">Reservada</th><th className="p-4">Confirmada</th><th className="p-4">Disponible</th></tr></thead><tbody>{pageRows.map((row) => <tr key={row.id} className="border-t border-line"><td className="p-4">{row.workDate}</td><td className="p-4 font-semibold">{STATION_LABELS[row.station]}</td><td className="p-4">{row.capacityMinutes} min</td><td className="p-4">{row.reservedMinutes} min</td><td className="p-4">{row.confirmedMinutes} min</td><td className="p-4 font-semibold">{Math.max(0, row.capacityMinutes - row.reservedMinutes - row.confirmedMinutes)} min</td></tr>)}</tbody></table>
      </div>
      <div className="grid gap-3 p-3 md:hidden">
        {pageRows.map((row) => <article key={row.id} className="rounded-xl border border-line bg-surface-muted/30 p-3">
          <div className="flex items-start justify-between gap-3"><div><p className="text-xs font-bold uppercase tracking-wide text-ink-muted">{row.workDate}</p><h3 className="mt-1 font-bold text-ink">{STATION_LABELS[row.station]}</h3></div><span className="rounded-full bg-brand-50 px-2.5 py-1 text-xs font-bold text-brand-800">{Math.max(0, row.capacityMinutes - row.reservedMinutes - row.confirmedMinutes)} min libres</span></div>
          <dl className="mt-3 grid grid-cols-2 gap-2 text-xs"><div><dt className="text-ink-muted">Planificada</dt><dd className="font-semibold">{row.capacityMinutes} min</dd></div><div><dt className="text-ink-muted">Reservada</dt><dd className="font-semibold">{row.reservedMinutes} min</dd></div><div><dt className="text-ink-muted">Confirmada</dt><dd className="font-semibold">{row.confirmedMinutes} min</dd></div><div><dt className="text-ink-muted">Disponible</dt><dd className="font-semibold">{Math.max(0, row.capacityMinutes - row.reservedMinutes - row.confirmedMinutes)} min</dd></div></dl>
        </article>)}
      </div>
      {!rows.length && <p className="p-5 text-sm text-ink-muted">No hay capacidad registrada para esta sucursal. El sistema generará la planificación base automáticamente.</p>}
      {rows.length > 0 && !visibleRows.length && <p className="p-5 text-sm text-ink-muted">No hay capacidad para la fecha seleccionada. Cambia a “Próximos días” o guarda una excepción para este día.</p>}
      {visibleRows.length > 0 && <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-4 py-3"><p className="text-xs text-ink-muted">Mostrando {(page - 1) * CAPACITY_PAGE_SIZE + 1}–{Math.min(page * CAPACITY_PAGE_SIZE, visibleRows.length)} de {visibleRows.length} registros</p><Pagination page={page} totalPages={totalPages} onChange={setPage} /></div>}
    </Card>
  </section>;
};

export default CakeAdminPage;
