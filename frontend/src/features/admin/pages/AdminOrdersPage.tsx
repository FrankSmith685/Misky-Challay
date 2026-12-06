import { Table, Tbody, Td, Th, Thead, Tr } from '@components/ui/Table';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { AlertTriangle, BarChart3, ChefHat, ChevronDown, CircleCheck, ClipboardList, Clock3, Eye, MapPin, ReceiptText, ShoppingBag, SlidersHorizontal, Store, Truck, WifiOff, XCircle } from 'lucide-react';
import toast from '@components/mui/MuiToast';
import { Card } from '@components/ui/Card';
import { Badge } from '@components/ui/Badge';
import { Button } from '@components/ui/Button';
import { Spinner } from '@components/ui/Spinner';
import { Pagination } from '@components/ui/Pagination';
import { ListToolbar, ListToolbarCheckbox, ListToolbarFilterGroup, ListToolbarSelect } from '@components/ui/ListToolbar';
import { Input } from '@components/ui/Input';
import { StickyActionBar } from '@components/ui/StickyActionBar';
import { useConfirm } from '@components/ui/ConfirmDialog';
import { ModuleLoader } from '@components/common/PageLoader';
import { AdminPageHeader } from '@features/admin/components/AdminPageHeader';
import { EmptyState } from '@components/common/EmptyState';
import { LoadError } from '@components/common/LoadError';
import { OrderStatusBadge } from '@features/orders/components/OrderStatusBadge';
import { ROUTES } from '@constants/routes';
import { getApiErrorMessage } from '@services/api/client';
import { useReceiptSettings } from '@services/businessInfo';
import { formatCurrency, formatDate, formatRelative } from '@lib/format';
import { cn } from '@lib/cn';
import { useDebounce } from '@hooks/useDebounce';
import { usePermissions } from '@hooks/usePermissions';
import { PERM } from '@constants/permissions';
import { adminApi } from '../services/admin.service';
import { usePolling } from '../hooks/usePolling';
import { useActiveBranch } from '../hooks/useActiveBranch';
import { BranchSelector } from '../components/BranchSelector';
import { KitchenStatusBadge } from '../components/StatusBadges';
import { OrderDetailPanel } from '../components/OrderDetailPanel';
import { OperationFlowGuide } from '../components/OperationFlowGuide';
import { OperationsMetricStrip } from '../components/OperationsMetricStrip';
import type { AdminOrderRow, AdminOrderStatus } from '../types';
import type { PaginationMeta } from '@/types/api';

const STATUS_FILTERS = [
  { value: '', label: 'Todos' },
  { value: 'PENDING_PAYMENT', label: 'Esperando pago' },
  { value: 'CONFIRMED,PREPARING,READY', label: 'En curso' },
  { value: 'OUT_FOR_DELIVERY', label: 'En camino' },
  { value: 'DELIVERED', label: 'Entregados' },
  { value: 'CANCELLED', label: 'Cancelados' },
  { value: 'REFUNDED', label: 'Devueltos' },
];

const PAYMENT_SUMMARY_LABELS: Record<string, string> = {
  NO_PAYMENT: 'Sin cobro',
  PENDING_PAYMENT: 'Pago pendiente',
  REVIEW: 'Yape/Plin por verificar',
  OBSERVED: 'Pago observado',
  PAID: 'Pagado',
  FAILED: 'Cobro fallido',
  REFUND_PENDING: 'Devolución pendiente',
};
const PAYMENT_REVIEW_STATES = new Set(['REVIEW', 'OBSERVED', 'REFUND_PENDING']);
const CLOSED_ORDER_STATES = new Set(['DELIVERED', 'CANCELLED', 'REFUNDED']);

type OrderPeriod = 'all' | '7' | '30' | 'custom';
const limaToday = (): string => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const shiftDate = (iso: string, days: number): string => {
  const date = new Date(`${iso}T12:00:00-05:00`);
  date.setDate(date.getDate() + days);
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima', year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
};

const STATUS_HELP = [
  ['Esperando pago', 'Revisa el cobro en Detalles. Cocina aún no debe prepararlo.'],
  ['En curso', 'Incluye confirmados, en preparación y listos. Abre Detalles para ver quién debe actuar.'],
  ['En camino', 'Reparto tiene la entrega; consulta su avance antes de responder al cliente.'],
  ['Entregados', 'La entrega terminó. Revisa el ticket, el cobro y el comprobante si aplica.'],
  ['Cancelados', 'Consulta el motivo y verifica si quedó una devolución pendiente.'],
] as const;

/**
 * Espejo de `ORDER_STATUS_FLOW` del backend, recortado a lo que acepta el endpoint.
 *
 * CONFIRMED no aparece a proposito: un pedido solo pasa a confirmado por un webhook
 * de pago con firma valida (RN-015). Y REFUNDED lo produce el reembolso, no un
 * cambio manual de estado. READY y OUT_FOR_DELIVERY tampoco son cancelables desde
 * este tablero: ya estan en entrega o recojo. Una incidencia excepcional se
 * gestiona desde Cocina/Reparto con su motivo operativo.
 *
 * Antes esta tabla no existia: teniendo `order.update_status` no se ofrecia NINGUNA
 * transicion hacia adelante, y "Cancelar" solo se pintaba en CONFIRMED o
 * PENDING_PAYMENT, asi que un pedido ya en preparacion no se podia ni cancelar.
 */
const CANCELLABLE_STATUSES = new Set<AdminOrderStatus>([
  'PENDING_PAYMENT',
  'CONFIRMED',
  'PREPARING',
]);

const nextStepCopy = (order: AdminOrderRow, internalOnly = false): string => {
  if (order.paymentSummary?.state === 'REFUND_PENDING') return 'Revisar la devolución del pago';
  if (order.status === 'PENDING_PAYMENT') return 'Revisar el cobro en Detalles; todavía no enviarlo a Cocina';
  if (order.status === 'CONFIRMED' && !order.kitchenTicket && order.cakeTasks?.length) {
    const pending = order.cakeTasks.filter((task) => task.status !== 'DONE');
    if (pending.some((task) => task.status === 'BLOCKED')) return 'Producción bloqueada; resolver la etapa antes de entregar';
    if (pending.some((task) => !task.assigned)) return 'Asignar responsables en Producción de tortas';
    if (pending.length) return `Producción planificada: siguiente etapa ${pending[0].workDate}`;
    return 'Producción terminada; revisar comanda de cierre y entrega';
  }
  if (order.status === 'CONFIRMED' && order.serviceMode === 'SCHEDULED' && order.scheduledAt) {
    return `Programado para ${formatDate(order.scheduledAt)}; entrará a Cocina al iniciar su preparación`;
  }
  if (order.status === 'CONFIRMED') return 'Cocina debe aceptar y comenzar';
  if (order.status === 'PREPARING') return 'Cocina debe marcarlo como listo';
  if (order.status === 'READY') {
    if (order.deliveryType === 'DELIVERY') return 'Reparto debe recogerlo';
    if (order.deliveryType === 'DINE_IN') return 'Servir, cobrar y liberar mesa en Salón';
    return 'Entregar en mostrador';
  }
  if (order.status === 'OUT_FOR_DELIVERY') return 'Confirmar entrega al cliente';
  if (order.status === 'DELIVERED') return internalOnly ? 'Ticket interno disponible' : order.invoiceStatus === 'ISSUED' ? 'Comprobante emitido y disponible' : 'Revisar emisión del comprobante';
  return order.status === 'CANCELLED' ? 'Pedido cerrado por cancelación' : 'Pedido cerrado';
};

const isAutomaticReadyOrder = (order: AdminOrderRow): boolean =>
  order.status === 'READY' && Boolean(order.kitchenTicket?.notes?.toLowerCase().includes('producto preparado'));

const ATTENTION_LABELS = {
  CLOSED: 'Cerrado',
  AUTOMATIC_READY: 'Listo para entregar',
  PRODUCTION_LATE: 'Producción atrasada',
  PRODUCTION_BLOCKED: 'Producción bloqueada',
  PRODUCTION_TODAY: 'Producción para hoy',
};

const attentionFor = (order: AdminOrderRow): { late: boolean; label: string } => {
  const kind = order.attention?.kind;
  const late = order.attention?.late ?? false;
  if (kind && kind !== 'SCHEDULED' && kind !== 'ELAPSED') {
    return { late, label: ATTENTION_LABELS[kind] };
  }
  if (kind === 'SCHEDULED' && order.scheduledAt) {
    return { late, label: `Programado ${formatDate(order.scheduledAt)}` };
  }
  const minutes = Math.max(0, Math.floor((Date.now() - new Date(order.placedAt).getTime()) / 60_000));
  return { late, label: minutes < 60 ? `Hace ${minutes} min` : formatRelative(order.placedAt) };
};

const displayPriority = (order: AdminOrderRow, late: boolean): number => {
  if (late) return 0;
  if (order.paymentSummary && PAYMENT_REVIEW_STATES.has(order.paymentSummary.state)) return 1;
  return CLOSED_ORDER_STATES.has(order.status) ? 3 : 2;
};

/** Tablero de pedidos en tiempo real (seccion 9.7). */
const AdminOrdersPage = () => {
  const { can, isSuperAdmin } = usePermissions();
  const navigate = useNavigate();
  const confirm = useConfirm();
  const canCancel = can(PERM.ORDER_CANCEL);
  const canManageInvoices = can(PERM.INVOICE_MANAGE);
  const receiptSettings = useReceiptSettings();
  const internalOnly = receiptSettings.mode === 'INTERNAL_ONLY';

  /**
   * Los filtros viven en la URL, no en `useState`: asi sobreviven a entrar en una
   * ficha y volver, y el enlace se le puede pasar a un companero ("mira estos").
   */
  const [params, setParams] = useSearchParams();
  // Conserva también cambios consecutivos antes de que termine la navegación.
  const latestParams = useRef(params);
  useEffect(() => { latestParams.current = params; }, [params]);
  const status = params.get('estado') ?? '';
  const requiresAttention = params.get('atencion') === '1';
  const page = Math.max(1, Number(params.get('pagina')) || 1);
  const urlSearch = params.get('q') ?? '';
  const sourceParam = params.get('origen');
  const source = sourceParam === 'WEB' || sourceParam === 'POS' ? sourceParam : undefined;
  const deliveryTypeParam = params.get('modalidad');
  const deliveryType = deliveryTypeParam === 'DELIVERY' || deliveryTypeParam === 'PICKUP' || deliveryTypeParam === 'DINE_IN'
    ? deliveryTypeParam
    : undefined;
  const today = limaToday();
  const periodParam = params.get('periodo');
  const period: OrderPeriod = periodParam === '7' || periodParam === '30' || periodParam === 'custom' ? periodParam : 'all';
  const customFrom = params.get('desde') ?? shiftDate(today, -29);
  const customTo = params.get('hasta') ?? today;
  const dateRange = useMemo(() => {
    if (period === '7') return { from: shiftDate(today, -6), to: today };
    if (period === '30') return { from: shiftDate(today, -29), to: today };
    if (period === 'custom') return { from: customFrom, to: customTo };
    return { from: undefined, to: undefined };
  }, [customFrom, customTo, period, today]);

  // El input necesita estado local para responder a cada tecla; la URL solo se
  // reescribe cuando el usuario deja de escribir.
  const [search, setSearch] = useState(urlSearch);
  const debouncedSearch = useDebounce(search, 400);
  const lastUrlSearch = useRef(urlSearch);
  const skipSearchWrite = useRef(false);

  const updateParams = useCallback(
    (changes: Record<string, string>, resetPage = true) => {
      const next = new URLSearchParams(latestParams.current);
      for (const [key, value] of Object.entries(changes)) {
        if (value) next.set(key, value);
        else next.delete(key);
      }
      if (resetPage) next.delete('pagina');
      latestParams.current = next;
      setParams(next, { replace: true });
    },
    [setParams],
  );

  useEffect(() => {
    if (lastUrlSearch.current === urlSearch) return;
    lastUrlSearch.current = urlSearch;
    skipSearchWrite.current = true;
    setSearch(urlSearch);
  }, [urlSearch]);
  useEffect(() => {
    if (skipSearchWrite.current) {
      skipSearchWrite.current = false;
      return;
    }
    if (debouncedSearch !== urlSearch) {
      lastUrlSearch.current = debouncedSearch;
      updateParams({ q: debouncedSearch });
    }
  }, [debouncedSearch, urlSearch, updateParams]);

  const { branchId, branches, setBranchId, setGlobalScope, isLoadingBranches, branchesError, reloadBranches } =
    useActiveBranch({ allowAll: isSuperAdmin });

  const fetcher = useCallback(
    (signal: AbortSignal) =>
      adminApi.orders(
        {
          branchId: branchId ?? undefined,
          status: status || undefined,
          search: urlSearch || undefined,
          source: source || undefined,
          deliveryType: deliveryType || undefined,
          requiresAttention: requiresAttention || undefined,
          from: dateRange.from,
          to: dateRange.to,
          page,
        },
        signal,
      ),
    [branchId, dateRange.from, dateRange.to, deliveryType, page, requiresAttention, source, status, urlSearch],
  );

  const { data, error, isLoading, lastSuccessAt, isStale, refresh } = usePolling<{
    rows: AdminOrderRow[];
    meta: PaginationMeta;
    summary?: { totalAmount: number; counts: Record<string, number>; paymentCounts: Record<string, number>; pendingPaymentAmount: number; pendingRefundAmount: number };
  }>(fetcher, 8000);

  // `usePolling` limpia `data` al cambiar de filtro, y sin esto la pantalla entera
  // volvia al spinner y dejaba al usuario sin los controles que acababa de tocar.
  const [hasLoadedOnce, setHasLoadedOnce] = useState(false);
  useEffect(() => {
    if (data) setHasLoadedOnce(true);
  }, [data]);

  const orders = useMemo(() => data?.rows ?? [], [data]);
  const meta = data?.meta ?? null;
  const summary = data?.summary;
  const activeBranchName = branches.find((branch) => branch.id === branchId)?.name ?? null;
  /** Filtro o pagina nuevos: hay peticion en vuelo y todavia no hay respuesta. */
  const isRefetching = data === null && hasLoadedOnce && error === null;
  const orderRows = orders.map((order) => ({ order, attention: attentionFor(order) }));
  const delayedOrders = orderRows.filter(({ attention }) => attention.late).map(({ order }) => order)
    .sort((a, b) => new Date(a.placedAt).getTime() - new Date(b.placedAt).getTime());
  const mobileRows = [...orderRows].sort((first, second) =>
    displayPriority(first.order, first.attention.late) - displayPriority(second.order, second.attention.late));
  const toAttend = summary?.counts.CONFIRMED ?? orders.filter((order) => order.status === 'CONFIRMED').length;
  const ready = summary?.counts.READY ?? orders.filter((order) => order.status === 'READY').length;
  const metrics = [
    { label: 'Por atender', value: toAttend, icon: Clock3, tone: 'accent' as const },
    { label: 'En cocina', value: summary?.counts.PREPARING ?? orders.filter((order) => order.status === 'PREPARING').length, icon: ChefHat, tone: 'brand' as const },
    { label: 'Listos', value: ready, icon: CircleCheck, tone: 'brand' as const },
    { label: 'En reparto', value: summary?.counts.OUT_FOR_DELIVERY ?? orders.filter((order) => order.status === 'OUT_FOR_DELIVERY').length, icon: Truck, tone: 'neutral' as const },
    { label: 'Alertas visibles', value: delayedOrders.length, icon: AlertTriangle, tone: delayedOrders.length ? 'danger' as const : 'neutral' as const },
    { label: 'Pagos pendientes', value: (summary?.paymentCounts.REVIEW ?? 0) + (summary?.paymentCounts.OBSERVED ?? 0), icon: ReceiptText, tone: 'accent' as const },
    { label: 'Devoluciones', value: summary?.paymentCounts.REFUND_PENDING ?? 0, icon: XCircle, tone: 'danger' as const },
    { label: 'Cancelados', value: summary?.counts.CANCELLED ?? 0, icon: XCircle, tone: 'neutral' as const },
    { label: 'Devueltos', value: summary?.counts.REFUNDED ?? 0, icon: CircleCheck, tone: 'brand' as const },
  ];

  // --- Seleccion para acciones masivas ---
  const [selected, setSelected] = useState<string[]>([]);
  const selectable = useMemo(
    () => orders.filter((order) => CANCELLABLE_STATUSES.has(order.status as AdminOrderStatus)),
    [orders],
  );
  // La seleccion no puede sobrevivir a un cambio de pagina o de filtro: cancelaria
  // pedidos que el usuario ya no tiene delante.
  useEffect(() => {
    setSelected([]);
  }, [branchId, dateRange.from, dateRange.to, deliveryType, page, requiresAttention, source, status, urlSearch]);
  useEffect(() => {
    const allowed = new Set(selectable.map((order) => order.orderNumber));
    setSelected((current) => current.every((number) => allowed.has(number))
      ? current : current.filter((number) => allowed.has(number)));
  }, [selectable]);

  const toggle = (orderNumber: string) =>
    setSelected((current) =>
      current.includes(orderNumber)
        ? current.filter((item) => item !== orderNumber)
        : [...current, orderNumber],
    );

  const allSelected = selectable.length > 0 && selected.length === selectable.length;
  const toggleAll = () =>
    setSelected(allSelected ? [] : selectable.map((order) => order.orderNumber));

  // --- Acciones ---
  const [busyOrder, setBusyOrder] = useState<string | null>(null);
  const [isBulkRunning, setIsBulkRunning] = useState(false);
  const detailOrder = params.get('pedido');
  const setDetailOrder = (orderNumber: string | null) => updateParams({ pedido: orderNumber ?? '' }, false);
  useEffect(() => {
    if (detailOrder) window.scrollTo({ top: 0, behavior: 'instant' });
  }, [detailOrder]);
  const [refundAttention, setRefundAttention] = useState<string[]>([]);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const filterCount = [status, source, deliveryType, period !== 'all', requiresAttention].filter(Boolean).length;
  const filtersActive = Boolean(urlSearch || filterCount);
  const clearFilters = () => {
    setSearch('');
    updateParams({ estado: '', q: '', origen: '', modalidad: '', periodo: '', desde: '', hasta: '', atencion: '' });
  };

  const cancelCopy = (count: number, selectedOrders: AdminOrderRow[] = []) => {
    const paymentWarning = selectedOrders.length ? 'Revisa los pagos de los pedidos seleccionados antes de cancelar. ' : '';
    return ({
    title: count === 1 ? 'Cancelar el pedido' : `Cancelar ${count} pedidos`,
    message:
      `Se libera el cupo de la franja, se restaura el stock que corresponda y se cierran las tareas de Cocina y Reparto. ${can(PERM.PAYMENT_REFUND) ? 'Se intentarán devolver los cobros online. Efectivo, Yape y Plin requieren entregar el dinero antes de registrar la devolución en Detalles.' : 'Los cobros confirmados quedarán pendientes para alguien con permiso de reembolsos.'} ${paymentWarning}${count > 1 ? 'El mismo motivo se aplicará a todos los pedidos seleccionados. ' : ''}La cancelación no se puede deshacer.`,
    confirmLabel: count === 1 ? 'Cancelar el pedido' : `Cancelar ${count} pedidos`,
    cancelLabel: 'Volver',
    tone: 'danger' as const,
    reasonLabel: 'Motivo (se guarda en el historial del pedido)',
    reasonHint: 'De 4 a 255 caracteres. Se guarda en el historial; revisa después si el cobro necesita devolución.',
    reasonRequired: true,
    reasonMinLength: 4,
    reasonMaxLength: 255,
    });
  };

  const changeStatus = async (order: AdminOrderRow, next: 'CANCELLED') => {
    let reason = '';

    if (next === 'CANCELLED') {
      // El motivo estaba HARDCODEADO ("Cancelado desde el panel") y no habia ni una
      // confirmacion: un toque cancelaba un pedido pagado.
      const answer = await confirm(cancelCopy(1, [order]));
      if (!answer.confirmed) return;
      reason = answer.reason;
    }

    setBusyOrder(order.orderNumber);
    try {
      const result = await adminApi.updateOrderStatus(
        order.orderNumber,
        next,
        reason || undefined,
      );
      // El servidor avisa aqui cuando queda un cobro sin devolver. Ese mensaje se
      // estaba tirando a la basura (`updateOrderStatus` devolvia `void`) y el dinero
      // se quedaba sin devolver en silencio. `refundPending` viaja en la respuesta;
      // El contrato incluye `refundPending` para no confundir cancelación con devolución.
      const pending = result.refundPending;
      if (pending) {
        setRefundAttention((current) => [...new Set([...current, order.orderNumber])]);
        toast.warning(result.message);
      }
      else toast.success(result.message);
      refresh();
    } catch (actionError) {
      toast.error(getApiErrorMessage(actionError));
    } finally {
      setBusyOrder(null);
    }
  };

  const cancelSelected = async () => {
    const answer = await confirm(cancelCopy(selected.length, orders.filter((order) => selected.includes(order.orderNumber))));
    if (!answer.confirmed) return;

    setIsBulkRunning(true);
    // Secuencial a proposito: cada cancelacion bloquea la fila del pedido y la de
    // su franja horaria, y lanzarlas a la vez solo produce esperas y reintentos.
    const failed: string[] = [];
    const pendingRefunds: string[] = [];
    for (const orderNumber of selected) {
      try {
        const result = await adminApi.updateOrderStatus(orderNumber, 'CANCELLED', answer.reason);
        if (result.refundPending) pendingRefunds.push(orderNumber);
      } catch (bulkError) {
        failed.push(`${orderNumber}: ${getApiErrorMessage(bulkError)}`);
      }
    }
    setIsBulkRunning(false);
    setSelected([]);
    refresh();
    if (pendingRefunds.length) setRefundAttention((current) => [...new Set([...current, ...pendingRefunds])]);

    const done = selected.length - failed.length;
    if (failed.length) toast.error(`${done} de ${selected.length} cancelados. ${failed[0]}`);
    else if (pendingRefunds.length) toast.warning(`${done} pedidos cancelados; ${pendingRefunds.length} requieren revisar su devolución.`);
    else toast.success(`${done} pedidos cancelados`);
  };

  const header = { className: 'mb-0', eyebrow: 'Operaciones', icon: ClipboardList, title: 'Gestión de pedidos' };

  const branchToolbar = (
    <BranchSelector
      fullWidth
      compact
      value={branchId}
      branches={branches}
      onChange={setBranchId}
      allowAll={isSuperAdmin}
      onSelectAll={setGlobalScope}
      isLoading={isLoadingBranches}
      hasError={Boolean(branchesError)}
      hint="Pedidos, pagos y entregas de esta sede."
    />
  );

  if (branchesError) {
    return (
      <div className="grid min-w-0 gap-4">
        <AdminPageHeader {...header} scope={branchToolbar} />
        <LoadError message={branchesError} onRetry={() => void reloadBranches()} />
      </div>
    );
  }

  if ((isLoading && !hasLoadedOnce) || isLoadingBranches) return <ModuleLoader />;

  if (detailOrder) {
    return (
      <div className="grid min-w-0 gap-4">
        <div className="min-w-0 max-w-sm">{branchToolbar}</div>
        <OrderDetailPanel
          orderNumber={detailOrder}
          presentation="page"
          onClose={() => setDetailOrder(null)}
          onChanged={() => refresh()}
        />
      </div>
    );
  }

  /** Celda de acciones: ficha + transiciones permitidas por el estado actual. */
  const rowActions = (order: AdminOrderRow) => {
    const cancellable = canCancel && CANCELLABLE_STATUSES.has(order.status as AdminOrderStatus);
    const kitchenActive = order.kitchenTicket
      && !isAutomaticReadyOrder(order)
      && !['DISPATCHED', 'CANCELLED'].includes(order.kitchenTicket.status);

    return (
      <div className="flex min-w-0 flex-wrap items-center gap-2 @min-[880px]:justify-end">
        <Button size="sm" variant={!internalOnly && canManageInvoices && order.status === 'DELIVERED' && order.invoiceStatus !== 'ISSUED' ? 'primary' : 'outline'} leftIcon={!internalOnly && canManageInvoices && order.status === 'DELIVERED' && order.invoiceStatus !== 'ISSUED' ? <ReceiptText className="size-4" /> : <Eye className="size-4" />} onClick={() => setDetailOrder(order.orderNumber)}>
          {!internalOnly && canManageInvoices && order.status === 'DELIVERED' && order.invoiceStatus !== 'ISSUED' ? 'Detalle y comprobante' : internalOnly && order.status === 'DELIVERED' ? 'Pedido y ticket' : 'Ver detalles'}
        </Button>

        {kitchenActive && (
          <Button
            size="sm"
            variant="outline"
            leftIcon={<ChefHat className="size-4" />}
            onClick={() => navigate(`${ROUTES.adminKitchen}?pedido=${encodeURIComponent(order.orderNumber)}&branchId=${order.branch?.id ?? ''}`)}
          >
            Ver en Cocina
          </Button>
        )}

        {order.paymentSummary && PAYMENT_REVIEW_STATES.has(order.paymentSummary.state) && (
          <Button size="sm" variant="outline" onClick={() => navigate(`${ROUTES.adminDirectPayments}?pedido=${encodeURIComponent(order.orderNumber)}`)}>
            Revisar pago
          </Button>
        )}

        {cancellable && <Button size="sm" variant="ghost" disabled={isBulkRunning || busyOrder !== null} onClick={() => void changeStatus(order, 'CANCELLED')} className="text-red-700">Cancelar</Button>}
      </div>
    );
  };

  const bulkLabel =
    selected.length === 1 ? '1 pedido seleccionado' : `${selected.length} pedidos seleccionados`;

  const toolbar = (
    <ListToolbar
      compact
      className="border-0 bg-transparent p-0 shadow-none"
      ariaLabel="Buscar y filtrar pedidos"
      beforeSearch={
        <div className="min-w-0 basis-full @min-[600px]:shrink-0 @min-[600px]:basis-[clamp(15rem,30%,22rem)]">
          {branchToolbar}
        </div>
      }
      search={{ label: 'Buscar pedidos', placeholder: 'Buscar pedidos', value: search, onChange: setSearch, className: 'basis-28 @min-[600px]:basis-36' }}
      hint={filtersOpen ? 'Busca por número, nombre o teléfono.' : undefined}
      onReset={filtersOpen && filtersActive ? clearFilters : undefined}
      filters={filtersOpen ? (
        <div id="orders-filters" className="grid w-full min-w-0 gap-4" data-ui-field-layout="stacked">
          <ListToolbarCheckbox
            label="Requieren atención"
            checked={requiresAttention}
            onChange={(checked) => updateParams({ atencion: checked ? '1' : '' })}
          />
          <ListToolbarFilterGroup
            label="Estado del pedido"
            options={STATUS_FILTERS}
            value={status}
            onChange={(value) => updateParams({ estado: value })}
            ariaLabel="Filtrar pedidos por estado"
          />
          <div className="grid min-w-0 grid-cols-[repeat(auto-fit,minmax(min(100%,224px),1fr))] gap-3">
            <ListToolbarSelect
              label="Origen"
              ariaLabel="Filtrar pedidos por origen"
              value={source ?? ''}
              onChange={(value) => updateParams({ origen: value })}
              options={[{ value: '', label: 'Todos los orígenes' }, { value: 'WEB', label: 'Web' }, { value: 'POS', label: 'POS / Salón' }]}
            />
            <ListToolbarSelect
              label="Modalidad"
              ariaLabel="Filtrar pedidos por modalidad"
              value={deliveryType ?? ''}
              onChange={(value) => updateParams({ modalidad: value })}
              options={[{ value: '', label: 'Todas las modalidades' }, { value: 'DELIVERY', label: 'Delivery' }, { value: 'PICKUP', label: 'Recojo' }, { value: 'DINE_IN', label: 'Salón' }]}
            />
            <ListToolbarSelect<OrderPeriod>
              label="Periodo"
              ariaLabel="Filtrar pedidos por periodo"
              value={period}
              onChange={(value) => updateParams({ periodo: value === 'all' ? '' : value, desde: value === 'custom' ? customFrom : '', hasta: value === 'custom' ? customTo : '' })}
              options={[{ value: 'all', label: 'Todo el historial' }, { value: '7', label: 'Últimos 7 días' }, { value: '30', label: 'Últimos 30 días' }, { value: 'custom', label: 'Periodo personalizado' }]}
            />
          </div>
          {period === 'custom' && (
            <div className="grid min-w-0 gap-3 sm:grid-cols-2">
              <Input label="Desde pedidos" type="date" value={customFrom} max={customTo} onChange={(event) => updateParams({ desde: event.target.value })} />
              <Input label="Hasta pedidos" type="date" value={customTo} min={customFrom} max={today} onChange={(event) => updateParams({ hasta: event.target.value })} />
            </div>
          )}
        </div>
      ) : undefined}
    >
      <Button
        size="sm"
        variant="outline"
        leftIcon={<SlidersHorizontal aria-hidden="true" className="size-4" />}
        aria-expanded={filtersOpen}
        aria-controls={filtersOpen ? 'orders-filters' : undefined}
        onClick={() => setFiltersOpen((current) => !current)}
        sx={{ minHeight: 44 }}
      >
        Filtros{filterCount > 0 && <Badge variant="brand" className="ml-1" aria-label={`${filterCount} activos`}>{filterCount}</Badge>}
      </Button>
    </ListToolbar>
  );

  return (
    <div className={cn('@container grid min-w-0 gap-3 sm:gap-4', selected.length > 0 && 'pb-24 xl:pb-0')}>
      <AdminPageHeader {...header} toolbar={toolbar} />
      <details className="group min-w-0 rounded-card border border-line bg-surface shadow-e1">
        <summary className="grid min-h-[44px] cursor-pointer list-none grid-cols-[minmax(0,1fr)_auto] items-center gap-2 rounded-card px-3 py-1 focus-visible:outline-2 focus-visible:outline-brand-600 [&::-webkit-details-marker]:hidden">
          <span className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-0.5">
            <span className="inline-flex items-center gap-2 text-sm font-bold text-ink">
              <BarChart3 aria-hidden="true" className="size-4 shrink-0 text-brand-700" />
              Resumen operativo
            </span>
            {meta && (
              <span className="text-xs tabular-nums text-ink-muted">
                <strong className="text-ink">{toAttend}</strong> por atender · <strong className="text-ink">{ready}</strong> {ready === 1 ? 'listo' : 'listos'}
              </span>
            )}
          </span>
          <span className="flex items-center gap-1.5">
            {delayedOrders.length > 0 && (
              <Badge variant="danger">{delayedOrders.length} {delayedOrders.length === 1 ? 'alerta' : 'alertas'}</Badge>
            )}
            <ChevronDown aria-hidden="true" className="size-4 shrink-0 text-ink-muted group-open:rotate-180" />
          </span>
        </summary>
        <div className="grid min-w-0 gap-3 border-t border-line p-3">
          {meta && (
            <p className="text-xs font-semibold wrap-anywhere text-ink-muted">
              {meta.total} {meta.total === 1 ? 'pedido' : 'pedidos'} en el filtro{summary ? ` · ${formatCurrency(summary.totalAmount)}` : ''}
            </p>
          )}
          <OperationsMetricStrip
            layout="grid"
            className="grid-cols-2 @min-[480px]:grid-cols-3 @min-[850px]:grid-cols-5 @min-[1250px]:grid-cols-9"
            metrics={metrics.map((metric) => metric.value ? metric : { ...metric, tone: 'neutral' })}
            ariaLabel="Estado operativo de pedidos"
          />
          {summary && (
            <p className="text-xs wrap-anywhere text-ink-muted">
              Pagos por atender {formatCurrency(summary.pendingPaymentAmount)} · Devoluciones pendientes {formatCurrency(summary.pendingRefundAmount)}
            </p>
          )}
          {delayedOrders.length > 0 && (
            <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-field border border-red-200 bg-red-50 p-2.5 text-xs text-red-800">
              <div className="min-w-0 flex-1 basis-36">
                <p className="font-semibold">{delayedOrders.length === 1 ? '1 pedido necesita seguimiento' : `${delayedOrders.length} pedidos necesitan seguimiento`}</p>
                <p className="mt-1 wrap-anywhere">{delayedOrders.slice(0, 4).map((order) => order.orderNumber).join(', ')}{delayedOrders.length > 4 ? '…' : ''}</p>
              </div>
              <Button size="sm" variant="outline" onClick={() => setDetailOrder(delayedOrders[0].orderNumber)}>Revisar el más antiguo</Button>
            </div>
          )}
        </div>
      </details>

      {refundAttention.length > 0 && (
        <div role="alert" className="flex flex-wrap items-center gap-3 rounded-card border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
          <AlertTriangle className="size-5 shrink-0" />
          <div className="min-w-0 flex-1"><strong>Revisar devolución pendiente</strong><p className="mt-1 text-xs">La cancelación se registró, pero el reembolso requiere seguimiento en {refundAttention.join(', ')}. Abre Detalles y revisa el cobro.</p></div>
          <Button size="sm" variant="outline" onClick={() => setDetailOrder(refundAttention[0])}>Abrir pedido</Button>
          <Button size="sm" variant="ghost" onClick={() => setRefundAttention([])}>Entendido</Button>
        </div>
      )}

      {/* Datos viejos: sin esta banda una red caida se pintaba como "No hay pedidos". */}
      {isStale && (
        <div
          role="status"
          className="flex flex-wrap items-center gap-3 rounded-card border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"
        >
          <WifiOff className="size-4 shrink-0" />
          <span className="min-w-0 flex-1">
            Sin conexión con el servidor. La lista es de{' '}
            {lastSuccessAt ? formatRelative(new Date(lastSuccessAt)) : 'antes'}.
          </span>
          <Button size="sm" variant="outline" onClick={() => refresh()}>
            Reintentar
          </Button>
        </div>
      )}

      {/* El fallo de carga se pintaba como "No hay pedidos": se ramifica ANTES de
          mirar la longitud de la lista. Y mientras se recarga por un filtro nuevo
          tampoco se afirma que no hay nada: todavia no se ha preguntado. */}
      {error && orders.length === 0 ? (
        <LoadError message={error} onRetry={() => refresh()} />
      ) : isRefetching ? (
        <div className="grid place-items-center rounded-card border border-line bg-surface py-16 shadow-e1">
          <Spinner />
        </div>
      ) : (
        <>
          <div className="hidden overflow-x-auto rounded-card border border-line bg-surface shadow-e1 @min-[880px]:block">
            <Table framed={false} className="w-full min-w-[860px] text-sm">
              <caption className="sr-only">
                Pedidos filtrados, con su estado, cocina, importe y acciones
              </caption>
              <Thead className="border-b border-line bg-surface-muted text-left text-xs uppercase tracking-wide text-ink-muted">
                <Tr>
                  {canCancel && (
                    <Th scope="col" className="w-10 p-3">
                      <input
                        type="checkbox"
                        aria-label="Seleccionar todos los pedidos cancelables"
                        className="size-4 accent-brand-600"
                        checked={allSelected}
                        disabled={selectable.length === 0 || isBulkRunning}
                        onChange={toggleAll}
                      />
                    </Th>
                  )}
                  <Th scope="col" className="p-3">Pedido</Th>
                  <Th scope="col" className="p-3">Estado</Th>
                  <Th scope="col" className="p-3">Cocina</Th>
                  <Th scope="col" className="p-3">Contenido</Th>
                  <Th scope="col" className="p-3">Total</Th>
                  <Th scope="col" className="p-3">Antigüedad</Th>
                  <Th scope="col" className="p-3 text-right">Acciones</Th>
                </Tr>
              </Thead>

              <Tbody>
                {orderRows.map(({ order, attention }) => (
                  <Tr key={order.id} className={cn('border-b border-l-4 border-b-line last:border-b-0', attention.late ? 'border-l-red-500 bg-red-50/35' : 'border-l-transparent')}>
                    {canCancel && (
                      <Td className="p-3">
                        <input
                          type="checkbox"
                          aria-label={`Seleccionar ${order.orderNumber}`}
                          className="size-4 accent-brand-600"
                          checked={selected.includes(order.orderNumber)}
                          disabled={isBulkRunning || !CANCELLABLE_STATUSES.has(order.status as AdminOrderStatus)}
                          onChange={() => toggle(order.orderNumber)}
                        />
                      </Td>
                    )}
                    <Td className="p-3">
                      <p className="flex flex-wrap items-center gap-1.5 font-mono font-extrabold text-ink">{order.orderNumber}{attention.late && <Badge variant="danger" className="font-sans">Prioridad</Badge>}</p>
                      <p className="text-xs text-ink-muted">
                        {order.deliveryType === 'DELIVERY' ? 'Delivery' : order.deliveryType === 'DINE_IN' ? 'Salón' : 'Recojo'}
                        {order.contactName ? ` · ${order.contactName}` : ''}
                      </p>
                      {order.source !== 'POS' && !order.customerContactJson && ['PENDING_PAYMENT', 'CONFIRMED', 'PREPARING', 'READY'].includes(order.status) && <p className="mt-1 text-xs font-semibold text-brand-700">Contacto inicial pendiente</p>}
                      <p className="mt-1 flex items-center gap-1 text-xs text-ink-muted">
                        {order.deliveryType === 'DELIVERY' ? <MapPin className="size-3" /> : <Store className="size-3" />}
                        {order.deliveryType === 'DELIVERY'
                          ? order.addressSnapshotJson?.districtName ?? order.addressSnapshotJson?.line1 ?? 'Destino sin distrito'
                          : order.deliveryType === 'DINE_IN'
                            ? `${order.diningTable?.code ?? 'Mesa'} · ${order.branch?.name ?? activeBranchName ?? 'Sucursal'}`
                            : order.branch?.name ?? activeBranchName ?? 'Sucursal de recojo'}
                      </p>
                    </Td>
                    <Td className="p-3">
                      <OrderStatusBadge status={order.status} />
                      <p className="mt-1.5 max-w-44 text-label font-medium leading-relaxed text-ink-muted">Siguiente: {nextStepCopy(order, internalOnly)}</p>
                    </Td>
                    <Td className="p-3">
                      {isAutomaticReadyOrder(order) ? (
                        <span className="inline-flex items-center rounded-pill bg-emerald-100 px-2 py-1 text-label-xs font-bold text-emerald-800">Automático</span>
                      ) : order.kitchenTicket ? (
                        <KitchenStatusBadge status={order.kitchenTicket.status} />
                      ) : (
                        <span className="text-xs text-ink-muted">—</span>
                      )}
                      {Boolean(order.cakeTasks?.length) && <p className="mt-1.5 text-xs font-semibold text-brand-700">Torta: {order.cakeTasks?.filter((task) => task.status === 'DONE').length}/{order.cakeTasks?.length} etapas</p>}
                    </Td>
                    <Td className="p-3 text-xs text-ink-muted">
                      <p className="font-bold text-ink">{order.items.reduce((total, item) => total + item.quantity, 0)} platos</p>
                      <p className="mt-1 line-clamp-2 max-w-56">{order.items.map((item) => `${item.quantity}× ${item.productNameSnapshot}`).join(', ')}</p>
                    </Td>
                    <Td className="p-3 font-medium"><p className="wrap-anywhere tabular-nums">{formatCurrency(order.grandTotal)}</p>{order.paymentSummary && <Badge className="mt-1" variant={PAYMENT_REVIEW_STATES.has(order.paymentSummary.state) ? 'warning' : 'neutral'}>{PAYMENT_SUMMARY_LABELS[order.paymentSummary.state] ?? order.paymentSummary.state}</Badge>}</Td>
                    <Td className="p-3 text-xs"><p className={attention.late ? 'font-bold text-red-700' : 'font-semibold text-ink'}>{attention.label}</p><p className="mt-1 text-label-xs text-ink-muted">{formatDate(order.placedAt)}</p></Td>
                    <Td className="p-3 text-right">{rowActions(order)}</Td>
                  </Tr>
                ))}
              </Tbody>
            </Table>

            {orders.length === 0 && (
              <EmptyState icon={ShoppingBag} title={filtersActive ? 'No hay pedidos con estos filtros' : 'Aún no hay pedidos'} description={filtersActive ? 'Prueba otro estado, nombre, teléfono o número de pedido.' : 'Los pedidos de clientes aparecerán aquí cuando se registren desde la web, Salón o Punto de venta.'} action={filtersActive ? <Button size="sm" variant="outline" onClick={clearFilters}>Mostrar todos</Button> : undefined} className="m-4" />
            )}
          </div>

          <div role="list" aria-label="Listado de pedidos" className="grid min-w-0 gap-3 @min-[880px]:hidden">
            {mobileRows.map(({ order, attention }) => (
              <Card key={order.id} role="listitem" shadow="none" className={cn('min-w-0 p-3', attention.late && 'border-red-200')}>
                <div className="flex min-w-0 items-start gap-2.5">
                  {canCancel && CANCELLABLE_STATUSES.has(order.status as AdminOrderStatus) && (
                    <input
                      type="checkbox"
                      aria-label={`Seleccionar ${order.orderNumber}`}
                      className="mt-1 size-4 shrink-0 accent-brand-600"
                      checked={selected.includes(order.orderNumber)}
                      disabled={isBulkRunning}
                      onChange={() => toggle(order.orderNumber)}
                    />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                      <h2 className="min-w-0 font-mono font-extrabold wrap-anywhere text-ink">{order.orderNumber}</h2>
                      <OrderStatusBadge status={order.status} />
                    </div>
                    <p className="mt-1 flex items-start gap-1 text-xs wrap-anywhere text-ink-muted">
                      <ShoppingBag aria-hidden="true" className="mt-0.5 size-3 shrink-0" />
                      {order.deliveryType === 'DELIVERY' ? 'Delivery' : order.deliveryType === 'DINE_IN' ? 'Salón' : 'Recojo'}
                      {order.contactName ? ` · ${order.contactName}` : ''}
                    </p>
                    {order.source !== 'POS' && !order.customerContactJson && ['PENDING_PAYMENT', 'CONFIRMED', 'PREPARING', 'READY'].includes(order.status) && <p className="mt-1 text-xs font-semibold text-brand-700">Contacto inicial pendiente</p>}
                    <p className="mt-1 flex items-start gap-1 text-xs wrap-anywhere text-ink-muted">
                      {order.deliveryType === 'DELIVERY' ? <MapPin aria-hidden="true" className="mt-0.5 size-3 shrink-0" /> : <Store aria-hidden="true" className="mt-0.5 size-3 shrink-0" />}
                      {order.deliveryType === 'DELIVERY'
                        ? order.addressSnapshotJson?.districtName ?? order.addressSnapshotJson?.line1 ?? 'Destino sin distrito'
                        : order.deliveryType === 'DINE_IN'
                          ? `${order.diningTable?.code ?? 'Mesa'} · ${order.branch?.name ?? activeBranchName ?? 'Sucursal'}`
                          : order.branch?.name ?? activeBranchName ?? 'Sucursal de recojo'}
                    </p>
                  </div>
                </div>
                {attention.late && (
                  <p className="mt-2 flex items-start gap-1.5 text-xs font-bold wrap-anywhere text-red-800">
                    <AlertTriangle aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
                    Necesita seguimiento · {attention.label}
                  </p>
                )}
                <div className="mt-2 rounded-field bg-brand-50/70 px-2.5 py-2">
                  <p className="text-xs font-semibold text-brand-700">Siguiente paso</p>
                  <p className="mt-0.5 text-sm font-bold wrap-anywhere text-ink">{nextStepCopy(order, internalOnly)}</p>
                  {isAutomaticReadyOrder(order)
                    ? <p className="mt-2 text-xs font-bold text-emerald-700">Producto preparado · sin paso por Cocina</p>
                    : order.kitchenTicket && <div className="mt-2"><KitchenStatusBadge status={order.kitchenTicket.status} /></div>}
                  {Boolean(order.cakeTasks?.length) && <p className="mt-2 text-xs font-bold text-brand-700">Producción de torta: {order.cakeTasks?.filter((task) => task.status === 'DONE').length}/{order.cakeTasks?.length} etapas</p>}
                </div>
                {order.items.length > 0 && (
                  <p className="mt-2 text-xs wrap-anywhere text-ink-muted">
                    {order.items.map((item) => `${item.quantity}× ${item.productNameSnapshot}`).join(', ')}
                  </p>
                )}
                <div className="mt-2 flex flex-wrap items-end justify-between gap-2 border-t border-line pt-2">
                  <div className="min-w-0">
                    {!attention.late && <p className="text-xs wrap-anywhere text-ink-muted">{attention.label}</p>}
                    <p className="text-base font-extrabold wrap-anywhere tabular-nums text-ink">{formatCurrency(order.grandTotal)}</p>
                    {order.paymentSummary && <Badge variant={PAYMENT_REVIEW_STATES.has(order.paymentSummary.state) ? 'warning' : 'neutral'}>{PAYMENT_SUMMARY_LABELS[order.paymentSummary.state] ?? order.paymentSummary.state}</Badge>}
                  </div>
                  {rowActions(order)}
                </div>
              </Card>
            ))}
            {orders.length === 0 && <EmptyState icon={ShoppingBag} title={filtersActive ? 'No hay pedidos con estos filtros' : 'Aún no hay pedidos'} description={filtersActive ? 'Prueba otro estado, nombre, teléfono o número de pedido.' : 'Los pedidos de clientes aparecerán aquí cuando se registren desde la web, Salón o Punto de venta.'} action={filtersActive ? <Button size="sm" variant="outline" onClick={clearFilters}>Mostrar todos</Button> : undefined} />}
          </div>

          {/* La lista se cortaba en 20 filas SIN AVISAR: el fetcher no mandaba
              `page` y descartaba el `meta` que el controlador si devolvia. */}
          {meta && meta.total > 0 && (
            <div className="flex flex-col items-center gap-2">
              <Pagination
                page={meta.page}
                totalPages={meta.totalPages}
                onChange={(next) => updateParams({ pagina: String(next) }, false)}
              />
              <p className="text-xs text-ink-muted">
                {orders.length} de {meta.total} pedidos
              </p>
            </div>
          )}
        </>
      )}

      <details className="group min-w-0 rounded-card border border-line bg-surface">
        <summary className="flex box-border min-h-[44px] cursor-pointer list-none items-center gap-2.5 rounded-card px-3 text-sm font-bold text-ink focus-visible:outline-2 focus-visible:outline-brand-600 [&::-webkit-details-marker]:hidden">
          <ClipboardList aria-hidden="true" className="size-4 shrink-0 text-brand-700" />
          Guía de pedidos
          <ChevronDown aria-hidden="true" className="ml-auto size-4 shrink-0 text-ink-muted group-open:rotate-180" />
        </summary>
        <div className="grid min-w-0 gap-3 border-t border-line p-3">
          <OperationFlowGuide stage="orders" branchName={activeBranchName} className="mb-0" />

          <Card className="border-brand-200 bg-brand-50/40 p-4 sm:p-5" shadow="e1">
            <h2 className="text-base font-black text-ink">Qué hacer en esta pantalla</h2>
            <p className="mt-1 text-sm text-ink-muted">Este es el seguimiento de pedidos de clientes. Las órdenes para comprar insumos se gestionan en Compras.</p>
            <div className="mt-4 grid gap-3 md:grid-cols-3">
              <div className="rounded-lg border border-brand-100 bg-white p-3">
                <strong className="text-sm text-ink">1. Encuentra el pedido</strong>
                <p className="mt-1 text-xs leading-5 text-ink-muted">Filtra por estado o busca su número, el nombre o el teléfono del cliente. Selecciona la cocina para acotar la lista.</p>
              </div>
              <div className="rounded-lg border border-brand-100 bg-white p-3">
                <strong className="text-sm text-ink">2. Abre Detalles</strong>
                <p className="mt-1 text-xs leading-5 text-ink-muted">Comprueba productos, indicaciones, contacto, pago, entrega e historial antes de responder o actuar.</p>
              </div>
              <div className="rounded-lg border border-brand-100 bg-white p-3">
                <strong className="text-sm text-ink">3. Sigue la siguiente etapa</strong>
                <p className="mt-1 text-xs leading-5 text-ink-muted">Cocina prepara; Reparto entrega a domicilio; Salón atiende mesas. Aquí puedes revisar incidencias, registrar datos del pedido y cancelar con un motivo si tu rol lo permite.</p>
              </div>
            </div>
            <div className="mt-3 flex flex-wrap gap-x-4 gap-y-2 text-xs font-bold text-brand-700">
              {(can(PERM.KITCHEN_READ) || can(PERM.KITCHEN_OPERATE)) && <Link className="hover:underline" to={ROUTES.adminKitchen}>Ir a Cocina →</Link>}
              {(can(PERM.DELIVERY_READ) || can(PERM.DELIVERY_ASSIGN) || can(PERM.DELIVERY_OPERATE)) && <Link className="hover:underline" to={ROUTES.adminDelivery}>Ir a Reparto →</Link>}
              {(can(PERM.DINING_READ) || can(PERM.DINING_OPERATE)) && <Link className="hover:underline" to={ROUTES.adminDining}>Ir a Salón →</Link>}
              {(can(PERM.REPORT_SALES_READ) || can(PERM.PAYMENT_VERIFY)) && <Link className="hover:underline" to={ROUTES.adminCash}>Ir a Caja →</Link>}
            </div>
            <details className="mt-4 rounded-lg border border-line bg-white px-3 py-2 text-sm">
              <summary className="cursor-pointer font-bold text-ink">Qué significa cada filtro de estado</summary>
              <dl className="mt-3 grid gap-2 sm:grid-cols-2">
                {STATUS_HELP.map(([label, meaning]) => <div key={label}><dt className="font-bold text-ink">{label}</dt><dd className="text-xs leading-5 text-ink-muted">{meaning}</dd></div>)}
              </dl>
            </details>
          </Card>
        </div>
      </details>

      {/* Acciones masivas: Soporte cancelaba cinco pedidos de uno en uno. */}
      {selected.length > 0 && (
        <>
          <div className="sticky bottom-4 z-20 mt-4 hidden items-center gap-3 rounded-card border border-line bg-surface px-4 py-3 shadow-e3 xl:flex">
            <p className="min-w-0 flex-1 text-sm font-medium text-ink">{bulkLabel} · se aplicará el mismo motivo de cancelación a todos</p>
            <Button variant="ghost" disabled={isBulkRunning} onClick={() => setSelected([])}>
              Quitar seleccion
            </Button>
            <Button
              variant="danger"
              isLoading={isBulkRunning}
              leftIcon={<XCircle className="size-4" />}
              onClick={() => void cancelSelected()}
            >
              Cancelar seleccionados
            </Button>
          </div>

          <StickyActionBar hideFrom="xl" maxWidth="6xl" label="Seleccion" value={bulkLabel}>
            <Button variant="outline" disabled={isBulkRunning} onClick={() => setSelected([])}>
              Quitar
            </Button>
            <Button
              variant="danger"
              isLoading={isBulkRunning}
              leftIcon={<XCircle className="size-4" />}
              onClick={() => void cancelSelected()}
            >
              Cancelar
            </Button>
          </StickyActionBar>
        </>
      )}

      <OrderDetailPanel
        orderNumber={detailOrder}
        onClose={() => setDetailOrder(null)}
        onChanged={() => refresh()}
      />
    </div>
  );
};

export default AdminOrdersPage;
