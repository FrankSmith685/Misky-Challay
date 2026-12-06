import { OrderCakeReference } from '@features/cakes/components/OrderCakeReference';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useTheme } from '@mui/material/styles';
import { AlertTriangle, Banknote, Bell, BellOff, CalendarClock, CheckCircle2, ChevronDown, Clock, Download, Maximize2, Minimize2, MonitorUp, PauseCircle, PlayCircle, Printer, Radio, RefreshCw, Store, Utensils, WifiOff, Zap } from 'lucide-react';
import { useAppSelector } from '@app/hooks';
import toast from '@components/mui/MuiToast';
import { Badge } from '@components/ui/Badge';
import { Button } from '@components/ui/Button';
import { Card } from '@components/ui/Card';
import { FormSection } from '@components/ui/FormSection';
import { ResponsiveSectionNav } from '@components/ui/ResponsiveSectionNav';
import { Select, SelectOption } from '@components/ui/Select';
import { useConfirm } from '@components/ui/ConfirmDialog';
import { ModuleLoader } from '@components/common/PageLoader';
import { AdminHeaderRefreshButton } from '@features/admin/components/AdminHeaderControls';
import { AdminPageHeader } from '@features/admin/components/AdminPageHeader';
import { EmptyState } from '@components/common/EmptyState';
import { LoadError } from '@components/common/LoadError';
import { getApiErrorMessage } from '@services/api/client';
import { usePermissions } from '@hooks/usePermissions';
import { PERM } from '@constants/permissions';
import { ROUTES } from '@constants/routes';
import { formatDate, formatRelative, formatTime } from '@lib/format';
import { cn } from '@lib/cn';
import { adminApi } from '../services/admin.service';
import { CakeThemeReference } from '@features/cakes/components/CakeThemeBanner';
import { usePolling } from '../hooks/usePolling';
import { useActiveBranch } from '../hooks/useActiveBranch';
import { BranchSelector } from '../components/BranchSelector';
import { OperationFlowGuide } from '../components/OperationFlowGuide';
import { OperationsMetricStrip } from '../components/OperationsMetricStrip';
import type { AdminOrderDetail, KitchenBoard, KitchenTicket, ScheduledKitchenOrder, TicketStatus } from '../types';
import { useKitchenRealtime } from '../hooks/useKitchenRealtime';
import { useKdsDevice } from '../hooks/useKdsDevice';
import { useKitchenPush } from '../hooks/useKitchenPush';
import { useNewOrderAlert } from '../hooks/useNewOrderAlert';
import { printKitchenTicket } from '../utils/kitchenPrint';
import { printInternalReceiptWindow } from '../utils/internalReceiptPrint';
import { useReceiptSettings } from '@services/businessInfo';

type KitchenAdvanceStatus = 'ACCEPTED' | 'PREPARING' | 'READY' | 'DISPATCHED';
type KitchenAssignment = { station?: string | null; assignedTo?: number | null };
type KitchenSection = 'commands' | 'scheduled' | 'equipment';
const STATIONS = ['GENERAL', 'HORNO', 'DECORACION', 'FRIO', 'DESPACHO'] as const;

const NEXT_STEP: Partial<Record<TicketStatus, { status: KitchenAdvanceStatus; label: string }>> = {
  QUEUED: { status: 'ACCEPTED', label: 'Aceptar' },
  ACCEPTED: { status: 'PREPARING', label: 'Empezar a preparar' },
  PREPARING: { status: 'READY', label: 'Marcar listo' },
  READY: { status: 'DISPATCHED', label: 'Despachar' },
};

const PREPARATION_COLUMNS: Array<{ status: TicketStatus; title: string }> = [
  { status: 'QUEUED', title: 'En cola' },
  { status: 'ACCEPTED', title: 'Aceptadas' },
  { status: 'PREPARING', title: 'En preparación' },
];

const isAutomaticReadyTicket = (ticket: Pick<KitchenTicket, 'status' | 'notes'>): boolean =>
  ticket.status === 'READY' && ticket.notes?.startsWith('Producto preparado validado') === true;

const stepHelp = (ticket: KitchenTicket): string => {
  if (isAutomaticReadyTicket(ticket)) return 'Producto preparado validado y listo. No requiere preparacion en Cocina; Reparto, Recojo o Salon debe completar la entrega.';
  if (ticket.productionOnly && ['QUEUED', 'ACCEPTED', 'PREPARING'].includes(ticket.status)) {
    return ticket.productionReady
      ? 'Producción completada. Revisa el pedido y confirma que está listo para entregar.'
      : 'La elaboración continúa en Producción de pastelería. Completa las etapas y Calidad para dejarlo listo.';
  }
  if (ticket.status === 'QUEUED') return 'Aceptar confirma que esta cocina se encargará del pedido. Todavía no se consumen insumos.';
  if (ticket.status === 'ACCEPTED' && ticket.productionReady) return 'La torta ya está producida. Prepara los demás productos antes de marcar el pedido completo como listo.';
  if (ticket.status === 'ACCEPTED') return 'Al empezar, el inventario registra el consumo de insumos. Verifica productos, cambios, notas antes.';
  if (ticket.status === 'PREPARING') return 'Marca listo solo cuando todo esté terminado. El pedido quedará disponible para Reparto, Salón o mostrador según su tipo.';
  if (ticket.order?.deliveryType === 'PICKUP') return 'Entrega el pedido en mostrador antes de confirmar: esta acción lo marca como entregado.';
  if (ticket.status === 'ON_HOLD') return 'El pedido esta detenido por una incidencia. Resuelve el motivo y reanuda el estado anterior.';
  return ticket.order?.deliveryType === 'DINE_IN'
    ? 'Cocina terminó. Salón debe servir, cobrar si corresponde y cerrar la mesa.'
    : 'Cocina terminó. Reparto confirma el retiro y continúa la entrega.';
};

const PAGE_TITLE = 'Tablero de cocina | Misky Challay';
const AUTO_PRINT_KEY = 'verde-bowl.admin.kitchen-auto-print';
const KDS_MODE_KEY = 'verde-bowl.admin.kitchen-kds-mode';
const ESCALATE_AFTER_MS = 2 * 60_000;
const CRITICAL_AFTER_MS = 5 * 60_000;

const TicketCard = ({
  ticket,
  onAdvance,
  onCancel,
  onHold,
  onResume,
  onAssign,
  currentUserId,
  isBusy,
  canOperate,
  canCancel,
  isFresh,
  isTarget,
  waitingMinutes,
  onPrint,
  actionError,
  canSeeOrders,
  canSeeInventory,
  canSeeCakes,
  canSeeDelivery,
  canSeeDining,
  isHandoff = false,
}: {
  ticket: KitchenTicket;
  onAdvance: (ticket: KitchenTicket, status: KitchenAdvanceStatus) => void;
  onCancel: (ticket: KitchenTicket) => void;
  onHold: (ticket: KitchenTicket) => void;
  onResume: (ticket: KitchenTicket) => void;
  onAssign: (ticket: KitchenTicket, input: KitchenAssignment) => void;
  currentUserId: number | null;
  isBusy: boolean;
  canOperate: boolean;
  canCancel: boolean;
  isFresh: boolean;
  isTarget: boolean;
  waitingMinutes: number;
  onPrint: (ticket: KitchenTicket) => void;
  actionError: string | null;
  canSeeOrders: boolean;
  canSeeInventory: boolean;
  canSeeCakes: boolean;
  canSeeDelivery: boolean;
  canSeeDining: boolean;
  isHandoff?: boolean;
}) => {
  const next = ticket.status === 'READY' && ticket.order?.deliveryType !== 'PICKUP'
    ? undefined
    : ['ACCEPTED', 'PREPARING'].includes(ticket.status) && ticket.productionOnly
      ? ticket.productionReady ? { status: 'READY' as const, label: 'Marcar listo' } : undefined
    : NEXT_STEP[ticket.status];
  const assignable = ['QUEUED', 'ACCEPTED', 'PREPARING'].includes(ticket.status);

  return (
    <Card
      id={`kitchen-ticket-${ticket.id}`}
      shadow="e1"
      className={cn(
        'min-w-0 transition-shadow hover:shadow-e2',
        isHandoff ? 'overflow-hidden border-brand-200 bg-white p-0' : 'p-3.5',
        ticket.isLate && 'border-red-300 bg-red-50',
        ticket.status === 'QUEUED' && waitingMinutes >= 2 && 'border-accent-400 bg-accent-50/70',
        ticket.status === 'QUEUED' && waitingMinutes >= CRITICAL_AFTER_MS / 60_000 && 'border-red-400 bg-red-50 ring-2 ring-red-200',
        (isFresh || isTarget) && 'border-brand-500 ring-2 ring-brand-200',
      )}
    >
      <div className={cn('flex items-start justify-between gap-2', isHandoff && 'border-b border-brand-100 bg-gradient-to-r from-brand-50 via-white to-white px-4 py-4 sm:px-5')}>
        <div className="min-w-0">
          {isHandoff && <p className="mb-1 text-[11px] font-black uppercase tracking-[.14em] text-brand-700">Pedido listo</p>}
        <div className="flex flex-wrap items-center gap-2">
          <h4 className="text-base font-extrabold wrap-anywhere">{ticket.order?.orderNumber ?? `Comanda ${ticket.id}`}</h4>
          {isFresh && <Badge variant="solid">Nuevo</Badge>}
          {isTarget && <Badge variant="brand">Buscado</Badge>}
          {isHandoff && <Badge variant={isAutomaticReadyTicket(ticket) ? 'success' : 'brand'}>{isAutomaticReadyTicket(ticket) ? 'Listo automáticamente' : 'Listo para entrega'}</Badge>}
        </div>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <button type="button" onClick={() => onPrint(ticket)} disabled={!ticket.order} title="Imprimir comanda de cocina" className="grid size-10 place-items-center rounded-field text-ink-muted transition hover:bg-brand-50 hover:text-brand-700 disabled:opacity-40" aria-label={`Imprimir comanda ${ticket.order?.orderNumber ?? ''}`}><Printer aria-hidden="true" className="size-4" /></button>
        </div>
      </div>

      <div className={cn(isHandoff && 'px-4 pb-4 sm:px-5')}>
      <div className={cn(isHandoff && 'min-w-0')}>

      {ticket.status === 'QUEUED' && waitingMinutes >= 2 && (
          <p className={cn('mt-2 flex items-center gap-1.5 rounded-field px-2 py-1.5 text-xs font-black', waitingMinutes >= CRITICAL_AFTER_MS / 60_000 ? 'bg-red-600 text-white' : 'bg-accent-400/20 text-accent-700')}>
          <Bell className="size-3.5" /> Sin aceptar hace {waitingMinutes} min
        </p>
      )}

      <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1 text-xs text-ink-muted">
        <p>
          {ticket.order?.deliveryType === 'DELIVERY'
            ? 'Delivery'
            : ticket.order?.deliveryType === 'DINE_IN'
              ? `Salón · ${ticket.order.diningTable?.code ?? 'Mesa'}`
              : 'Recojo'}
          {ticket.order?.contactName ? ` · ${ticket.order.contactName}` : ''}
        </p>
        <span className={cn('inline-flex items-center gap-1', ticket.isLate && 'font-semibold text-red-700')} title="Hora objetivo del pedido">
          <Clock aria-hidden="true" className="size-3.5" /> Meta {formatTime(ticket.targetAt)}
        </span>
      </div>
      {ticket.status === 'ON_HOLD' && ticket.incidentReason && <p className="mt-2 rounded-card border border-red-200 bg-red-50 p-2 text-sm font-semibold text-red-800"><AlertTriangle className="mr-1 inline size-4" />{ticket.incidentReason}</p>}
      {ticket.productionTasks && ticket.productionTasks.length > 0 && <p className={cn('mt-2 rounded-card border p-2 text-xs font-semibold', ticket.productionReady ? 'border-brand-200 bg-brand-50 text-brand-800' : 'border-accent-200 bg-accent-50 text-accent-800')}>{ticket.productionReady ? 'Producción completada' : `Producción: ${ticket.productionTasks.filter((task) => task.status === 'DONE').length}/${ticket.productionTasks.length} etapas completas`}{ticket.productionTasks.some((task) => task.status !== 'DONE' && !task.assigned) ? ' · hay etapas sin responsable' : ''}</p>}

      <div className="flex flex-wrap gap-1.5 not-empty:mt-2">
        {ticket.order?.serviceMode === 'SCHEDULED' && (
          <Badge variant="warning">
            <CalendarClock className="size-3" /> Programado {ticket.order.scheduledAt ? formatTime(ticket.order.scheduledAt) : ''}
          </Badge>
        )}
        {ticket.order?.paymentDueOnDelivery && (
          <Badge variant="warning">
            <Banknote className="size-3" />{' '}
            {ticket.order.deliveryType === 'DELIVERY'
              ? 'Cobrar al entregar'
              : ticket.order.deliveryType === 'DINE_IN'
                ? 'Cobrar en Salon'
                : 'Cobrar en mostrador'}
          </Badge>
        )}
      </div>

      {ticket.notes && (
        <p className={cn('mt-2 flex items-start gap-1.5 rounded-card border p-2 text-sm font-medium', isAutomaticReadyTicket(ticket) ? 'border-brand-200 bg-brand-50 text-brand-800' : 'border-accent-200 bg-accent-400/15 text-accent-700')}>
          {isAutomaticReadyTicket(ticket) ? <CheckCircle2 className="mt-0.5 size-4 shrink-0" /> : <AlertTriangle className="mt-0.5 size-4 shrink-0" />}
          {ticket.notes}
        </p>
      )}

      <ul className={cn('mt-3 space-y-3 border-t border-line pt-3', isHandoff && 'grid gap-2 sm:space-y-0', isHandoff && ticket.order?.items.length !== 1 && 'sm:grid-cols-2')}>
        {ticket.order?.items.map((item) => (
          <li key={item.id} className={cn('text-sm', isHandoff && 'rounded-card border border-line bg-surface-muted/60 p-3')}>
            <p className="font-semibold text-ink">
              {item.quantity}x {item.name}
            </p>

            {item.description && (
              <p className="mt-1 text-xs leading-relaxed text-ink-muted">{item.description}</p>
            )}
            {item.themeSnapshotJson && <CakeThemeReference theme={item.themeSnapshotJson} />}
            <OrderCakeReference orderNumber={ticket.order!.orderNumber} itemId={item.id} images={item.designImages} hasReference={false} />


            {item.customizations.length > 0 && (
              <ul className="mt-1 pl-3 text-sm text-ink">
                {item.customizations.map((customization, index) => (
                  <li key={`${customization.option}-${index}`}>
                    {customization.group}: {customization.option}
                    {customization.quantity > 1 ? ` x${customization.quantity}` : ''}
                  </li>
                ))}
              </ul>
            )}

            {item.specialInstructions && (
              <p className="mt-1 border-l-2 border-accent-400 pl-2 text-sm text-ink">
                {item.specialInstructions}
              </p>
            )}
          </li>
        ))}
      </ul>

      {ticket.order?.notes && (
        <p className="mt-3 rounded-card border border-accent-300 bg-accent-50 p-2 text-sm text-ink">
          <strong className="font-semibold text-accent-700">Nota del cliente:</strong>{' '}
          {ticket.order.notes}
        </p>
      )}

      {ticket.status === 'READY' && ticket.order?.deliveryType !== 'PICKUP' && (
        <p className="mt-3 rounded-card border border-brand-200 bg-brand-50 p-2 text-sm font-semibold text-brand-800">
          {ticket.order?.deliveryType === 'DELIVERY'
            ? 'Esperando que Reparto confirme el retiro.'
            : 'Salón ya puede servir, cobrar si corresponde y cerrar esta mesa.'}
        </p>
      )}

      {ticket.status !== 'QUEUED' && !isAutomaticReadyTicket(ticket) && <p className="mt-3 rounded-field bg-surface-muted px-3 py-2 text-xs leading-5 text-ink-muted">{stepHelp(ticket)}</p>}
      <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs font-semibold">
        {canSeeOrders && ticket.order && <Link className="text-brand-700 hover:underline" to={`${ROUTES.adminOrders}?q=${encodeURIComponent(ticket.order.orderNumber)}`}>Ver pedido completo →</Link>}
        {ticket.status === 'READY' && ticket.order?.deliveryType === 'DELIVERY' && canSeeDelivery && <Link className="text-brand-700 hover:underline" to={ROUTES.adminDelivery}>Abrir Reparto →</Link>}
        {ticket.status === 'READY' && ticket.order?.deliveryType === 'DINE_IN' && canSeeDining && <Link className="text-brand-700 hover:underline" to={ROUTES.adminDining}>Abrir Salón →</Link>}
      </div>

      </div>
      <div className={cn(isHandoff && 'mt-4')}>
        {isHandoff && (
          <div className="mb-3 rounded-card border border-brand-200 bg-brand-50/70 p-3">
            <p className="text-[11px] font-black uppercase tracking-[.14em] text-brand-700">Siguiente paso</p>
            <p className="mt-1 text-sm font-bold leading-5 text-brand-900">
              {ticket.order?.deliveryType === 'PICKUP'
                ? 'Entrega el pedido en mostrador al cliente.'
                : ticket.order?.deliveryType === 'DELIVERY'
                  ? 'Reparto debe confirmar el retiro.'
                  : 'Salón puede servir y cerrar la mesa.'}
            </p>
          </div>
        )}

      {actionError && (
        <div role="alert" className="mt-3 rounded-field border border-red-200 bg-red-50 p-3 text-xs leading-5 text-red-800">
          <strong>No se cambió el estado.</strong> {actionError}
          {ticket.status === 'ACCEPTED' && /insumo|stock|inventario|receta/i.test(actionError) && canSeeInventory && <Link className="mt-1 block font-bold underline" to={ROUTES.adminInventory}>Revisar insumos en Inventario →</Link>}
          {['ACCEPTED', 'PREPARING'].includes(ticket.status) && /torta|calidad|producci[oó]n/i.test(actionError) && canSeeCakes && <Link className="mt-1 block font-bold underline" to={`${ROUTES.adminCakes}?seccion=production&pedido=${encodeURIComponent(ticket.order?.orderNumber ?? '')}`}>Abrir Producción de pastelería →</Link>}
        </div>
      )}

      {canOperate && (
        <div className={cn('mt-4 grid gap-2', isHandoff && 'mt-0 border-t border-line bg-surface-muted/40 py-4 sm:flex sm:flex-wrap sm:items-center sm:px-5')}>
          {ticket.productionOnly && !ticket.productionReady && ['ACCEPTED', 'PREPARING'].includes(ticket.status) && canSeeCakes && (
            <Button component={Link} to={`${ROUTES.adminCakes}?seccion=production&pedido=${encodeURIComponent(ticket.order?.orderNumber ?? '')}`} size="lg">Continuar Producción</Button>
          )}
          {next && (
            <Button className={isHandoff ? 'sm:min-w-[260px]' : undefined} size="lg" disabled={isBusy} onClick={() => onAdvance(ticket, next.status)}>
              {next.status === 'DISPATCHED'
                ? 'Confirmar entrega en mostrador'
                : next.status === 'READY'
                  ? ticket.order?.deliveryType === 'DELIVERY'
                    ? 'Marcar listo para reparto'
                    : ticket.order?.deliveryType === 'DINE_IN'
                      ? 'Marcar listo para Salón'
                      : 'Marcar listo para recojo'
                  : next.label}
            </Button>
          )}

          {ticket.status === 'ON_HOLD' && <Button size="lg" disabled={isBusy} onClick={() => onResume(ticket)} leftIcon={<PlayCircle className="size-4" />}>Reanudar ticket</Button>}

          {assignable && (
            <details className="group rounded-card border border-line bg-surface-muted/50">
              <summary className="flex min-h-10 cursor-pointer items-center justify-between gap-2 px-3 py-2 text-sm font-semibold">
                <span>Gestión de comanda</span>
                <ChevronDown aria-hidden="true" className="size-4 group-open:rotate-180" />
              </summary>
              <div className="grid gap-2 border-t border-line p-3" data-ui-field-layout="stacked">
                {ticket.status === 'QUEUED' && <p className="text-xs leading-5 text-ink-muted">{stepHelp(ticket)}</p>}
                <Select label="Estación de cocina" value={ticket.station ?? 'GENERAL'} disabled={isBusy} onChange={(event) => onAssign(ticket, { station: event.target.value })}>
                  {STATIONS.map((station) => <SelectOption key={station} value={station}>{station}</SelectOption>)}
                </Select>
                {ticket.assignedName && ticket.assignedTo !== currentUserId && <p className="text-xs text-ink-muted">Responsable {ticket.assignedName}</p>}
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="ghost" disabled={isBusy || ticket.assignedTo === currentUserId} onClick={() => onAssign(ticket, { assignedTo: currentUserId })}>{ticket.assignedTo === currentUserId ? 'Asignado a ti' : 'Tomar ticket'}</Button>
                  <Button size="sm" variant="outline" disabled={isBusy} onClick={() => onHold(ticket)} leftIcon={<PauseCircle className="size-4" />}>Registrar incidencia</Button>
                </div>
              </div>
            </details>
          )}
          {!assignable && ticket.status !== 'ON_HOLD' && <Button size="sm" variant="outline" disabled={isBusy} onClick={() => onHold(ticket)} leftIcon={<PauseCircle className="size-4" />}>Registrar incidencia</Button>}

          {canCancel && (
            <div className={cn('border-t border-line pt-2', isHandoff && 'sm:ml-auto sm:border-l sm:border-t-0 sm:pl-3 sm:pt-0')}>
              <Button
                variant="ghost"
                className="w-full"
                sx={{ color: 'error.main' }}
                disabled={isBusy}
                onClick={() => onCancel(ticket)}
              >
                Cancelar el pedido
              </Button>
            </div>
          )}
        </div>
      )}
      </div>
      </div>
    </Card>
  );
};

const ScheduledOrderCard = ({ order, isTarget, branchId }: { order: ScheduledKitchenOrder; isTarget: boolean; branchId: number }) => {
  const today = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Lima', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
  const datePart = (type: string) => today.find((part) => part.type === type)?.value ?? '';
  const todayKey = `${datePart('year')}-${datePart('month')}-${datePart('day')}`;
  const pendingTasks = (order.productionTasks ?? []).filter((task) => task.status !== 'DONE');
  const overdueTasks = pendingTasks.filter((task) => task.workDate < todayKey);
  const dueTasks = pendingTasks.filter((task) => task.workDate === todayKey);
  return (
  <Card
    id={`kitchen-scheduled-${order.id}`}
    shadow="e1"
    className={cn('min-w-0 p-3.5', isTarget && 'border-brand-400 ring-2 ring-brand-200')}
  >
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div className="min-w-0">
        <h3 className="font-extrabold wrap-anywhere">{order.orderNumber}</h3>
        <p className="mt-1 text-xs text-ink-muted">
          {order.deliveryType === 'DELIVERY' ? 'Delivery' : order.deliveryType === 'DINE_IN' ? `Salón · ${order.diningTable?.code ?? 'Mesa'}` : 'Recojo'}
          {order.contactName ? ` · ${order.contactName}` : ''}
        </p>
      </div>
      <Badge variant="warning"><CalendarClock className="size-3" /> Programado</Badge>
    </div>
    <p className="mt-3 text-sm font-bold text-brand-800">Entrega {formatDate(order.scheduledAt)}</p>
    <p className="mt-1 text-xs font-semibold text-ink-muted">
      Comanda de cierre prevista: {formatDate(order.releaseAt)}.
    </p>
    {order.productionTasks && order.productionTasks.length > 0 && <div className="mt-3 rounded-lg border border-accent-200 bg-white p-3 text-xs text-ink">
      <p className="font-bold">Producción: {order.productionTasks.length - pendingTasks.length} de {order.productionTasks.length} etapas terminadas</p>
      <p className={`mt-1 ${overdueTasks.length ? 'font-bold text-red-700' : dueTasks.length ? 'font-bold text-amber-800' : 'text-ink-muted'}`}>{overdueTasks.length ? `${overdueTasks.length} etapa(s) atrasada(s)` : dueTasks.length ? `${dueTasks.length} etapa(s) para hoy` : 'Próxima etapa según el calendario'}</p>
      {pendingTasks.some((task) => !task.assigned) && <p className="mt-1 font-semibold text-amber-800">Hay etapas sin responsable.</p>}
      <Link className="mt-2 inline-block font-bold text-brand-700 underline" to={`${ROUTES.adminCakes}?seccion=production&pedido=${encodeURIComponent(order.orderNumber)}&branchId=${branchId}`}>Abrir plan de producción →</Link>
    </div>}
    <ul className="mt-3 space-y-1 border-t border-accent-200 pt-3 text-sm text-ink">
      {order.items.map((item) => (
        <li key={item.id}>
          <strong>{item.quantity}x</strong> {item.name}
          {item.customizations.length > 0 && <span className="block pl-3 text-xs text-ink-muted">{item.customizations.map((customization) => `${customization.group}: ${customization.option}${customization.quantity > 1 ? ` x${customization.quantity}` : ''}`).join(' · ')}</span>}
          {item.themeSnapshotJson && <CakeThemeReference theme={item.themeSnapshotJson} />}
          <OrderCakeReference orderNumber={order.orderNumber} itemId={item.id} images={item.designImages} hasReference={false} />

          {item.specialInstructions && <span className="block pl-3 text-xs text-accent-800">Indicación: {item.specialInstructions}</span>}
        </li>
      ))}
    </ul>
    {order.notes && <p className="mt-3 rounded-field bg-white p-2 text-xs text-ink"><strong>Nota:</strong> {order.notes}</p>}
  </Card>
  );
};

const KitchenPage = () => {
  const theme = useTheme();
  const currentUserId = useAppSelector((state) => state.auth.user?.id ?? null);
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedOrderNumber = searchParams.get('pedido');
  const requestedBranchId = Number(searchParams.get('branchId')) || null;
  const [busyId, setBusyId] = useState<number | null>(null);
  const [actionError, setActionError] = useState<{ ticketId: number; message: string } | null>(null);
  const [cancelFeedback, setCancelFeedback] = useState<{ orderNumber: string; message: string; pending: boolean } | null>(null);
  const [section, setSection] = useState<KitchenSection>('commands');
  const receiptSettings = useReceiptSettings();
  const [autoPrint, setAutoPrint] = useState(() => {
    const stored = localStorage.getItem(AUTO_PRINT_KEY);
    return stored === null ? true : stored === 'on';
  });
  const [devicePanelOpen, setDevicePanelOpen] = useState(false);

  useEffect(() => {
    if (localStorage.getItem(AUTO_PRINT_KEY) === null) {
      setAutoPrint(receiptSettings.autoPrintKitchenTicket);
    }
  }, [receiptSettings.autoPrintKitchenTicket]);
  const [kdsMode, setKdsMode] = useState(
    () => searchParams.get('kds') === '1' || localStorage.getItem(KDS_MODE_KEY) === 'on',
  );
  // Reloj propio del aviso de datos viejos: sin el, "hace N s" se congelaba en el
  // segundo en que cayo la red, que es justo cuando hay que saber cuanto ha pasado.
  const [now, setNow] = useState(() => Date.now());
  const {
    branchId, branches, setBranchId, isLoadingBranches, branchesError, reloadBranches,
  } = useActiveBranch();
  const appliedBranchParam = useRef<number | null>(null);

  useEffect(() => {
    if (!requestedBranchId) {
      appliedBranchParam.current = null;
      return;
    }
    if (appliedBranchParam.current === requestedBranchId) return;
    if (branches.some((branch) => branch.id === requestedBranchId)) {
      appliedBranchParam.current = requestedBranchId;
      if (requestedBranchId !== branchId) setBranchId(requestedBranchId);
    }
  }, [branchId, branches, requestedBranchId, setBranchId]);

  const changeBranch = (nextBranchId: number) => {
    setSection('commands');
    setBranchId(nextBranchId);
    // El pedido del enlace pertenecía a otra cocina; no conservar una búsqueda
    // que haría parecer que desapareció al cambiar de sucursal.
    setSearchParams((current) => {
      const next = new URLSearchParams(current);
      next.delete('pedido');
      next.delete('branchId');
      return next;
    }, { replace: true });
  };
  const { can } = usePermissions();
  const confirm = useConfirm();
  const device = useKdsDevice();
  const { notify: notifyDevice } = device;
  const remotePush = useKitchenPush(branchId);
  const escalationSeen = useRef(new Set<number>());

  const canOperate = can(PERM.KITCHEN_OPERATE);
  // Cancelar arrastra el pedido a CANCELLED: el servidor exige los dos permisos.
  const canCancel = canOperate && can(PERM.ORDER_CANCEL);

  useEffect(() => {
    setActionError(null);
    setCancelFeedback(null);
  }, [branchId]);

  const fetcher = useCallback(
    (signal: AbortSignal): Promise<KitchenBoard> => branchId
      ? adminApi.kitchenBoard(branchId, signal)
      : Promise.resolve({ tickets: [], scheduled: [], stats: { queued: 0, preparing: 0, ready: 0, late: 0, scheduled: 0, incidents: 0, escalated: 0, acceptedAvgMinutes: 0, prepAvgMinutes: 0 } }),
    [branchId],
  );
  const { data, error, isLoading, lastSuccessAt, isStale, refresh } = usePolling<KitchenBoard>(fetcher, 30_000);
  const handleRealtimeEvent = useCallback(() => refresh(), [refresh]);
  const realtime = useKitchenRealtime(branchId, handleRealtimeEvent);
  const printTicket = useCallback((ticket: KitchenTicket) => {
    printKitchenTicket(ticket);
    void adminApi.recordKitchenPrint(ticket.id).catch(() => undefined);
  }, []);
  const handleIncoming = useCallback((incoming: KitchenTicket[]) => {
    incoming.forEach((ticket) => {
      if (autoPrint) printTicket(ticket);
      void notifyDevice({
        title: `Nuevo pedido ${ticket.order?.orderNumber ?? ''}`.trim(),
        body: `${ticket.order?.deliveryType === 'DINE_IN' ? `Mesa ${ticket.order.diningTable?.code ?? ''}` : ticket.order?.deliveryType === 'PICKUP' ? 'Recojo en local' : 'Delivery'} · ${ticket.order?.items.length ?? 0} productos esperando aceptación`,
        tag: `kitchen-ticket-${ticket.id}`,
      });
    });
  }, [autoPrint, notifyDevice, printTicket]);
  const { isEnabled: isAlertOn, toggle: toggleAlert, freshIds, ring } = useNewOrderAlert(data, handleIncoming);

  const queuedCount = data?.stats.queued ?? 0;
  const tickets = data?.tickets ?? [];
  const preparationColumns = PREPARATION_COLUMNS.map((column) => ({
    ...column,
    tickets: tickets.filter((ticket) => ticket.status === column.status),
  })).filter((column) => column.tickets.length > 0);
  const preparationCount = preparationColumns.reduce((total, column) => total + column.tickets.length, 0);
  const handoffTickets = tickets.filter((ticket) => ticket.status === 'READY');
  const incidentTickets = tickets.filter((ticket) => ticket.status === 'ON_HOLD');
  const scheduledOrders = data?.scheduled ?? [];
  const requestedTicket = requestedOrderNumber
    ? tickets.find((ticket) => ticket.order?.orderNumber === requestedOrderNumber) ?? null
    : null;
  const requestedScheduled = requestedOrderNumber
    ? scheduledOrders.find((order) => order.orderNumber === requestedOrderNumber) ?? null
    : null;
  const requestedOrderMissing = Boolean(
    requestedOrderNumber && !isLoading && data && !requestedTicket && !requestedScheduled,
  );
  const [requestedOrderDetail, setRequestedOrderDetail] = useState<AdminOrderDetail | null | undefined>(undefined);
  useEffect(() => {
    if (!requestedOrderMissing || !requestedOrderNumber) {
      setRequestedOrderDetail(null);
      return;
    }

    const controller = new AbortController();
    setRequestedOrderDetail(undefined);
    void adminApi.orderDetail(requestedOrderNumber, controller.signal)
      .then((detail) => setRequestedOrderDetail(detail))
      .catch(() => {
        if (!controller.signal.aborted) setRequestedOrderDetail(null);
      });
    return () => controller.abort();
  }, [requestedOrderMissing, requestedOrderNumber]);
  const requestedIsAutomaticReady = requestedOrderDetail?.kitchenTicket?.notes
    ?.toLowerCase()
    .includes('producto preparado') === true;
  const requestedIsClosed = requestedOrderDetail?.status === 'DELIVERED'
    || requestedOrderDetail?.status === 'CANCELLED'
    || requestedOrderDetail?.status === 'REFUNDED'
    || requestedOrderDetail?.kitchenTicket?.status === 'DISPATCHED'
    || requestedOrderDetail?.kitchenTicket?.status === 'CANCELLED';
  const attentionTickets = tickets.filter(
    (ticket) => ticket.status === 'QUEUED' && now - new Date(ticket.createdAt).getTime() >= ESCALATE_AFTER_MS,
  );
  const targetId = requestedTicket ? `kitchen-ticket-${requestedTicket.id}`
    : requestedScheduled ? `kitchen-scheduled-${requestedScheduled.id}` : null;
  const targetSection = requestedScheduled ? 'scheduled' : requestedTicket ? 'commands' : null;

  useEffect(() => {
    if (!targetId || !targetSection) return;
    if (!kdsMode) setSection(targetSection);
    const timer = window.setTimeout(() => {
      document.getElementById(targetId)?.scrollIntoView({
        behavior: 'instant',
        block: 'center',
      });
    }, 100);
    return () => window.clearTimeout(timer);
  }, [kdsMode, requestedTicket?.status, targetId, targetSection]);

  // Contador en la pestana: la tablet de cocina comparte navegador con el resto
  // del panel y el pedido nuevo tiene que verse desde otra pestana.
  useEffect(() => {
    document.title = queuedCount > 0 ? `(${queuedCount}) ${PAGE_TITLE}` : PAGE_TITLE;
  }, [queuedCount]);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    attentionTickets.forEach((ticket) => {
      if (escalationSeen.current.has(ticket.id)) return;
      escalationSeen.current.add(ticket.id);
      ring();
      void notifyDevice({
        title: 'Pedido sin aceptar',
        body: `${ticket.order?.orderNumber ?? `Ticket ${ticket.id}`} lleva más de 2 minutos esperando.`,
        tag: `kitchen-escalation-${ticket.id}`,
      });
    });
  }, [attentionTickets, notifyDevice, ring]);

  useEffect(() => {
    document.body.classList.toggle('kds-active', kdsMode);
    return () => document.body.classList.remove('kds-active');
  }, [kdsMode]);

  const toggleKdsMode = () => {
    const next = !kdsMode;
    setKdsMode(next);
    localStorage.setItem(KDS_MODE_KEY, next ? 'on' : 'off');
    const nextParams = new URLSearchParams(searchParams);
    if (next) nextParams.set('kds', '1'); else nextParams.delete('kds');
    setSearchParams(nextParams, { replace: true });
  };

  const toggleAutoPrint = () => {
    const next = !autoPrint;
    setAutoPrint(next);
    localStorage.setItem(AUTO_PRINT_KEY, next ? 'on' : 'off');
    toast.success(next ? 'Impresión automática activada' : 'Impresión automática desactivada');
  };

  const runTicketAction = async (ticket: KitchenTicket, status: KitchenAdvanceStatus) => {
    const printWindow = status === 'READY' && receiptSettings.autoPrintCustomerTicket && ticket.order?.orderNumber
      ? window.open('', '_blank', 'popup,width=420,height=760')
      : null;
    setBusyId(ticket.id);
    setActionError(null);
    try {
      await adminApi.advanceTicket(ticket.id, status);
      refresh();
      toast.success(status === 'ACCEPTED' ? 'Comanda aceptada.' : status === 'PREPARING' ? 'Preparación iniciada; insumos consumidos.' : status === 'READY' ? 'Pedido listo. Continúa el equipo de entrega correspondiente.' : 'Pedido entregado en mostrador.');

      // El estado ya cambió en el servidor. Un fallo de impresión no debe mostrar
      // "acción fallida" ni invitar a repetir una transición irreversible.
      if (status === 'READY' && receiptSettings.autoPrintCustomerTicket && ticket.order?.orderNumber) {
        if (!printWindow) toast.warning('El pedido quedó listo, pero el navegador bloqueó la impresión. Imprime el ticket desde Pedidos.');
        else try {
          const detail = await adminApi.orderDetail(ticket.order.orderNumber);
          await adminApi.recordInternalReceiptPrint(detail.orderNumber);
          await printInternalReceiptWindow(detail, printWindow);
        } catch {
          printWindow.close();
          toast.warning('El pedido quedó listo, pero no se pudo imprimir el ticket. Abre el pedido para imprimirlo.');
        }
      }
    } catch (actionError) {
      printWindow?.close();
      const message = getApiErrorMessage(actionError);
      setActionError({ ticketId: ticket.id, message });
      toast.error(message);
      refresh();
    } finally {
      setBusyId(null);
    }
  };

  const handleAdvance = async (ticket: KitchenTicket, status: KitchenAdvanceStatus) => {
    if (status === 'DISPATCHED') {
      const { confirmed } = await confirm({
        title: `Confirmar entrega ${ticket.order?.orderNumber ?? ''}`.trim(),
        message: ticket.order?.paymentDueOnDelivery
          ? 'Este pedido indica cobro pendiente en mostrador. Confirma con Caja el importe y recibe el pago antes de entregar. Al confirmar, el sistema marcará el pedido como entregado y el pago en efectivo como recibido.'
          : 'Confirma solo después de entregar físicamente el pedido al cliente en mostrador. El pedido quedará como entregado y saldrá de Cocina.',
        confirmLabel: 'Sí, ya lo entregué',
        cancelLabel: 'Todavía no',
        requireTypedText: ticket.order?.paymentDueOnDelivery ? 'COBRADO' : undefined,
      });
      if (!confirmed) return;
    }
    await runTicketAction(ticket, status);
  };

  const handleHold = async (ticket: KitchenTicket) => {
    const answer = await confirm({ title: `Registrar incidencia ${ticket.order?.orderNumber ?? ''}`.trim(), message: 'El ticket quedara detenido y no consumira insumos hasta reanudarlo.', confirmLabel: 'Registrar incidencia', cancelLabel: 'Volver', reasonLabel: 'Motivo de la incidencia', reasonRequired: true, reasonMinLength: 3, reasonMaxLength: 500 });
    if (!answer.confirmed || !answer.reason) return;
    setBusyId(ticket.id); setActionError(null);
    try { await adminApi.holdKitchenTicket(ticket.id, answer.reason); refresh(); toast.warning('Incidencia registrada.'); }
    catch (cause) { const message = getApiErrorMessage(cause); setActionError({ ticketId: ticket.id, message }); toast.error(message); refresh(); }
    finally { setBusyId(null); }
  };

  const handleResume = async (ticket: KitchenTicket) => {
    setBusyId(ticket.id); setActionError(null);
    try { await adminApi.resumeKitchenTicket(ticket.id); refresh(); toast.success('Ticket reanudado.'); }
    catch (cause) { const message = getApiErrorMessage(cause); setActionError({ ticketId: ticket.id, message }); toast.error(message); refresh(); }
    finally { setBusyId(null); }
  };

  const handleAssign = async (ticket: KitchenTicket, input: KitchenAssignment) => {
    setBusyId(ticket.id); setActionError(null);
    try { await adminApi.assignKitchenTicket(ticket.id, input); refresh(); toast.success('Asignacion actualizada.'); }
    catch (cause) { const message = getApiErrorMessage(cause); setActionError({ ticketId: ticket.id, message }); toast.error(message); refresh(); }
    finally { setBusyId(null); }
  };

  const handleCancel = async (ticket: KitchenTicket) => {
    const { confirmed, reason } = await confirm({
      title: `Cancelar el pedido ${ticket.order?.orderNumber ?? ''}`.trim(),
      message:
        'Se cancela el pedido completo y se detiene su preparación. Se liberan las reservas y se devuelve el saldo de billetera usado. Los cobros online se intentan devolver si tienes permiso; efectivo, Yape y Plin pueden requerir una devolución manual en Pedidos. No se puede deshacer.',
      confirmLabel: 'Cancelar el pedido',
      cancelLabel: 'Volver al tablero',
      tone: 'danger',
      reasonLabel: 'Motivo de la cancelación',
      reasonRequired: true,
      reasonMinLength: 3,
      reasonMaxLength: 255,
      reasonHint: 'Explica lo ocurrido. Se guardará en el historial del pedido.',
    });
    if (!confirmed) return;
    if (!ticket.order) return;

    setBusyId(ticket.id);
    setActionError(null);
    try {
      // La cancelación de Pedidos también cierra esta comanda y atiende los cobros.
      const result = await adminApi.updateOrderStatus(ticket.order.orderNumber, 'CANCELLED', reason);
      setCancelFeedback({ orderNumber: ticket.order.orderNumber, message: result.message, pending: result.refundPending });
      if (result.refundPending) toast.warning(result.message);
      else toast.success(result.message);
      refresh();
    } catch (cancelError) {
      const message = getApiErrorMessage(cancelError);
      setActionError({ ticketId: ticket.id, message });
      toast.error(message);
      refresh();
    } finally {
      setBusyId(null);
    }
  };

  if ((isLoading && !data) || isLoadingBranches) return <ModuleLoader />;

  const stats = data?.stats;
  const activeBranchName = branches.find((branch) => branch.id === branchId)?.name ?? null;

  const freshnessLabel = (() => {
    if (lastSuccessAt === null) return 'todavia sin datos de esta cocina';
    const seconds = Math.max(0, Math.round((now - lastSuccessAt) / 1000));
    // Por debajo del minuto y medio los segundos son la unidad util; a partir de
    // ahi "hace 4 min" se lee mucho mejor que "hace 253 s".
    return seconds < 90
      ? `datos de hace ${seconds} s`
      : `datos de ${formatRelative(new Date(lastSuccessAt))}`;
  })();

  const renderTicketCard = (ticket: KitchenTicket, isHandoff = false) => (
    <TicketCard
      key={ticket.id}
      ticket={ticket}
      isBusy={busyId !== null}
      canOperate={canOperate && !isStale}
      canCancel={canCancel && !isStale}
      isFresh={freshIds.includes(ticket.id)}
      isTarget={requestedTicket?.id === ticket.id}
      isHandoff={isHandoff}
      actionError={actionError?.ticketId === ticket.id ? actionError.message : null}
      canSeeOrders={can(PERM.ORDER_READ)}
      canSeeInventory={can(PERM.INVENTORY_READ)}
      canSeeCakes={can(PERM.KITCHEN_READ)}
      canSeeDelivery={can(PERM.DELIVERY_READ) || can(PERM.DELIVERY_ASSIGN) || can(PERM.DELIVERY_OPERATE)}
      canSeeDining={can(PERM.DINING_READ) || can(PERM.DINING_OPERATE)}
      waitingMinutes={ticket.createdAt ? Math.max(0, Math.floor((now - new Date(ticket.createdAt).getTime()) / 60_000)) : 0}
      onPrint={printTicket}
      onAdvance={handleAdvance}
      onCancel={(target) => void handleCancel(target)}
      onHold={(target) => void handleHold(target)}
      onResume={(target) => void handleResume(target)}
      onAssign={(target, input) => void handleAssign(target, input)}
      currentUserId={currentUserId}
    />
  );

  const sections = [
    {
      label: 'Operación',
      items: [
        { value: 'commands', label: 'Comandas', icon: Utensils, status: queuedCount ? { label: `${queuedCount} en cola`, variant: 'warning' as const } : undefined },
        { value: 'scheduled', label: 'Programados', icon: CalendarClock, status: scheduledOrders.length ? { label: String(scheduledOrders.length), variant: 'brand' as const } : undefined },
      ],
    },
    { label: 'Configuración', items: [{ value: 'equipment', label: 'Equipo y avisos', icon: MonitorUp }] },
  ];
  const branchSelector = (
    <BranchSelector
      fullWidth
      value={branchId}
      branches={branches}
      onChange={changeBranch}
      hasError={Boolean(branchesError)}
    />
  );
  const refreshButton = (
    <AdminHeaderRefreshButton
      label="Actualizar tablero"
      disabled={!branchId || Boolean(branchesError)}
      onClick={refresh}
    />
  );

  const commands = (
    <div className="@container grid min-w-0 gap-4">
      {!canOperate && (
        <p role="status" className="rounded-card border border-accent-200 bg-accent-50 px-4 py-3 text-sm text-accent-800">
          Tu acceso a Cocina es de consulta. Puedes revisar e imprimir las comandas.
        </p>
      )}
      <FormSection title="Comandas pendientes" icon={Utensils} density="compact" headingLevel={2} className="p-3.5 [&>[data-ui-form-section-header]]:mb-3">
        {preparationCount ? (
          <div className={cn(
            'grid min-w-0 items-start gap-3',
            preparationColumns.length > 1 && '@min-[630px]:grid-cols-2',
            preparationColumns.length > 2 && '@min-[830px]:grid-cols-3',
          )}>
            {preparationColumns.map(({ status, title, tickets: columnTickets }) => (
              <div key={status} className="grid min-w-0 content-start gap-2.5">
                <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 px-0.5">
                  <div className="flex min-w-0 items-center gap-2">
                    <h3 className="text-sm font-extrabold">{title}</h3>
                    <Badge variant={status === 'QUEUED' ? 'warning' : 'brand'}>{columnTickets.length}</Badge>
                  </div>
                  {status === 'QUEUED' && attentionTickets.length > 0 && (
                    <>
                      <span role="status" className="sr-only">Comandas con más de dos minutos en cola: {attentionTickets.length}.</span>
                      <Button
                        size="sm"
                        variant="ghost"
                        leftIcon={<AlertTriangle aria-hidden="true" className="size-4" />}
                        sx={{ minHeight: 32, px: 0.5, color: 'error.main' }}
                        onClick={() => document.getElementById(`kitchen-ticket-${attentionTickets[0].id}`)?.scrollIntoView({ block: 'center' })}
                      >
                        {attentionTickets.length === 1 ? 'Ver comanda urgente' : `Ver ${attentionTickets.length} urgentes`}
                      </Button>
                    </>
                  )}
                </div>
                <div className={cn(
                  'grid min-w-0 gap-3',
                  preparationColumns.length === 1 && '@min-[630px]:grid-cols-2 @min-[1000px]:grid-cols-3',
                )}>
                  {columnTickets.map((ticket) => renderTicketCard(ticket))}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <p className="rounded-card border border-line bg-surface-muted px-3 py-2.5 text-sm text-ink-muted">No hay preparación pendiente en esta sucursal.</p>
        )}
      </FormSection>
      {handoffTickets.length > 0 && (
        <FormSection
          title={`Listos para entregar (${handoffTickets.length})`}
          icon={CheckCircle2}
          density="compact"
          headingLevel={2}
        >
          <div className={cn('grid min-w-0 items-start gap-3', handoffTickets.length > 1 && '@min-[630px]:grid-cols-2', handoffTickets.length > 2 && '@min-[1000px]:grid-cols-3')}>
            {handoffTickets.map((ticket) => renderTicketCard(ticket, true))}
          </div>
        </FormSection>
      )}
      {incidentTickets.length > 0 && (
        <FormSection
          title={`Incidencias (${incidentTickets.length})`}
          icon={AlertTriangle}
          density="compact"
          headingLevel={2}
          className="border-red-200"
        >
          <div className={cn('grid min-w-0 items-start gap-3', incidentTickets.length > 1 && '@min-[630px]:grid-cols-2', incidentTickets.length > 2 && '@min-[1000px]:grid-cols-3')}>
            {incidentTickets.map((ticket) => renderTicketCard(ticket))}
          </div>
        </FormSection>
      )}
    </div>
  );

  const scheduled = (
    <div className="@container min-w-0">
      <FormSection title={`Programados (${scheduledOrders.length})`} icon={CalendarClock} density="compact" headingLevel={2}>
        {scheduledOrders.length ? (
          <div className="grid min-w-0 items-start gap-3 @min-[630px]:grid-cols-2 @min-[1000px]:grid-cols-3">
            {scheduledOrders.map((order) => (
              <ScheduledOrderCard key={order.id} order={order} branchId={branchId!} isTarget={requestedScheduled?.id === order.id} />
            ))}
          </div>
        ) : <p className="text-sm text-ink-muted">No hay comandas programadas en esta sucursal.</p>}
      </FormSection>
    </div>
  );

  const equipment = (
    <div className="@container grid min-w-0 gap-4">
      <FormSection title="Equipo y avisos" icon={MonitorUp} density="compact" headingLevel={2}>
        <div className="flex flex-wrap items-center gap-2" aria-label="Estado del equipo">
          <Badge variant={realtime.status === 'connected' ? 'success' : 'warning'}>
            <Radio aria-hidden="true" className="size-3.5" /> {realtime.status === 'connected' ? 'En vivo' : 'Reconectando'}
          </Badge>
          <Badge variant={device.wakeActive ? 'brand' : 'neutral'}>
            {device.wakeActive ? 'Pantalla siempre activa' : device.wakeSupported ? 'Suspensión permitida' : 'Bloqueo de suspensión no disponible'}
          </Badge>
          <Badge variant={remotePush.isSubscribed ? 'brand' : 'neutral'}>{remotePush.isSubscribed ? 'Alertas fuera de la app activas' : 'Alertas fuera de la app inactivas'}</Badge>
          {device.isInstalled && <Badge variant="brand">App instalada</Badge>}
          <span className="text-xs text-ink-muted">{freshnessLabel}</span>
        </div>
        <div className="mt-4 flex flex-wrap gap-2 border-t border-line pt-4">
          <Button size="sm" variant="outline" aria-pressed={isAlertOn} leftIcon={isAlertOn ? <Bell className="size-4" /> : <BellOff className="size-4" />} onClick={toggleAlert}>
            {isAlertOn ? 'Sonido activo' : 'Activar sonido'}
          </Button>
          <Button size="sm" variant="outline" aria-pressed={autoPrint} leftIcon={<Printer className="size-4" />} onClick={toggleAutoPrint}>
            {autoPrint ? 'Autoimpresión activa' : 'Activar autoimpresión'}
          </Button>
          {device.wakeSupported && <Button size="sm" variant="outline" aria-pressed={device.wakeEnabled} leftIcon={<MonitorUp className="size-4" />} onClick={() => void device.toggleWake()}>{device.wakeEnabled ? 'Mantener pantalla activa' : 'Evitar suspensión'}</Button>}
          {remotePush.isSupported && !remotePush.isSubscribed && <Button size="sm" variant="outline" isLoading={remotePush.isBusy} leftIcon={<Bell className="size-4" />} onClick={() => void remotePush.enable().then((enabled) => enabled && toast.success('Alertas fuera de la app activadas'))}>Activar alertas fuera de la app</Button>}
          {remotePush.isSubscribed && <Button size="sm" variant="outline" isLoading={remotePush.isBusy} leftIcon={<BellOff className="size-4" />} onClick={() => void remotePush.disable()}>Desactivar alertas fuera de la app</Button>}
          {device.canInstall && <Button size="sm" variant="outline" leftIcon={<Download className="size-4" />} onClick={() => void device.install()}>Instalar como app</Button>}
        </div>
        {!kdsMode && (
          <div className="mt-3 flex flex-wrap gap-2">
            <Button size="sm" variant="outline" aria-label={device.isFullscreen ? 'Salir de pantalla completa' : 'Usar pantalla completa'} leftIcon={device.isFullscreen ? <Minimize2 className="size-4" /> : <Maximize2 className="size-4" />} onClick={() => void device.toggleFullscreen()}>
              {device.isFullscreen ? 'Restaurar' : 'Pantalla completa'}
            </Button>
            <Button size="sm" leftIcon={<MonitorUp className="size-4" />} onClick={toggleKdsMode}>Modo KDS</Button>
          </div>
        )}
        {remotePush.error && <p role="alert" className="mt-3 rounded-field bg-red-50 p-3 text-sm text-red-700">{remotePush.error}</p>}
      </FormSection>
      {stats && (
        <FormSection title="Actividad de cocina" icon={Clock} density="compact" headingLevel={2}>
          <OperationsMetricStrip
            className="flex-wrap overflow-visible pb-0"
            ariaLabel="Carga actual de cocina"
            metrics={[
              { label: 'En cola', value: stats.queued, tone: stats.queued ? 'accent' : 'neutral' },
              { label: 'Preparando', value: stats.preparing, tone: 'brand' },
              { label: 'Listos para entrega', value: stats.ready },
              { label: 'Programados', value: stats.scheduled },
              ...(stats.incidents > 0 ? [{ label: 'Incidencias', value: stats.incidents, tone: 'danger' as const }] : []),
              ...(stats.escalated > 0 ? [{ label: 'Escaladas', value: stats.escalated, tone: 'accent' as const }] : []),
              { label: 'Aceptación media', value: `${stats.acceptedAvgMinutes} min` },
              { label: 'Preparación media', value: `${stats.prepAvgMinutes} min` },
              ...(stats.late > 0 ? [{ label: 'Con retraso', value: stats.late, tone: 'danger' as const }] : []),
            ]}
          />
        </FormSection>
      )}
      <details className="rounded-card border border-line bg-surface">
        <summary className="cursor-pointer px-4 py-3 text-sm font-bold">Guía de trabajo en cocina</summary>
        <div className="grid gap-3 border-t border-line p-4">
          <OperationFlowGuide stage="kitchen" branchName={activeBranchName} className="mb-0" />
          <p className="text-sm text-ink-muted">
            Revisa los productos y sus indicaciones antes de aceptar. Al iniciar la preparación se registran los insumos consumidos. Salón atiende las mesas, Reparto retira los pedidos a domicilio y Cocina confirma el recojo en mostrador.
          </p>
          <div className="flex flex-wrap gap-x-4 gap-y-2 text-xs font-semibold text-brand-700">
            {can(PERM.ORDER_READ) && <Link className="hover:underline" to={ROUTES.adminOrders}>Pedidos y pagos →</Link>}
            {can(PERM.INVENTORY_READ) && <Link className="hover:underline" to={ROUTES.adminInventory}>Revisar insumos →</Link>}
            {can(PERM.KITCHEN_READ) && <Link className="hover:underline" to={ROUTES.adminCakes}>Producción de pastelería →</Link>}
            {(can(PERM.DELIVERY_READ) || can(PERM.DELIVERY_ASSIGN) || can(PERM.DELIVERY_OPERATE)) && <Link className="hover:underline" to={ROUTES.adminDelivery}>Abrir Reparto →</Link>}
            {(can(PERM.DINING_READ) || can(PERM.DINING_OPERATE)) && <Link className="hover:underline" to={ROUTES.adminDining}>Abrir Salón →</Link>}
          </div>
        </div>
      </details>
    </div>
  );

  let boardError: ReactNode;
  if (branchesError) {
    boardError = <LoadError title="No pudimos cargar las cocinas" message={branchesError} onRetry={() => void reloadBranches()} />;
  } else if (!branchId) {
    boardError = <EmptyState icon={Store} title="Sin cocina seleccionada" description="Elige una sucursal para ver sus comandas." />;
  } else if (error && !data) {
    boardError = <LoadError title="No pudimos cargar el tablero" message={error} onRetry={refresh} />;
  }

  return (
    <div
      className={cn('grid min-w-0 content-start gap-4', kdsMode && 'fixed inset-0 overflow-y-auto bg-surface-muted p-3 sm:p-5')}
      style={kdsMode ? { zIndex: theme.zIndex.modal - 1 } : undefined}
    >
      {kdsMode ? (
        <AdminPageHeader
          className="sticky top-0 z-30 mb-0"
          eyebrow={`KDS · ${activeBranchName ?? 'Cocina'}`}
          title="Tablero de cocina"
          icon={Utensils}
          action={
            <>
              <Button size="sm" variant="outline" aria-pressed={isAlertOn} leftIcon={isAlertOn ? <Bell className="size-4" /> : <BellOff className="size-4" />} onClick={toggleAlert}>{isAlertOn ? 'Sonido activo' : 'Activar sonido'}</Button>
              <Button size="sm" variant="outline" aria-pressed={devicePanelOpen} leftIcon={<Zap className="size-4" />} onClick={() => setDevicePanelOpen((open) => !open)}>{devicePanelOpen ? 'Ocultar equipo' : 'Equipo'}</Button>
              <Button size="sm" variant="outline" aria-label={device.isFullscreen ? 'Salir de pantalla completa' : 'Usar pantalla completa'} onClick={() => void device.toggleFullscreen()}>{device.isFullscreen ? <Minimize2 className="size-4" /> : <Maximize2 className="size-4" />}</Button>
              <Button size="sm" onClick={toggleKdsMode}>Salir de KDS</Button>
            </>
          }
          toolbar={
            <div className="flex min-w-0 flex-wrap items-center justify-between gap-3">
              <div className="w-full max-w-sm">{branchSelector}</div>
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <Badge variant={realtime.status === 'connected' ? 'success' : 'warning'}>{realtime.status === 'connected' ? 'En vivo' : 'Reconectando'}</Badge>
                <Badge variant={queuedCount ? 'warning' : 'neutral'}>En cola {queuedCount}</Badge>
                {stats && <Badge variant="brand">Preparando {stats.preparing}</Badge>}
                {stats && <Badge variant="success">Listos {stats.ready}</Badge>}
                {scheduledOrders.length > 0 && <Badge variant="neutral">Programados {scheduledOrders.length}</Badge>}
                {incidentTickets.length > 0 && <Badge variant="danger">Incidencias {incidentTickets.length}</Badge>}
                {Boolean(stats?.late) && <Badge variant="danger">Con retraso {stats?.late}</Badge>}
                <span className="text-xs text-ink-muted">{freshnessLabel}</span>
              </div>
            </div>
          }
        />
      ) : (
        <AdminPageHeader
          className="mb-0"
          eyebrow="Operación"
          title="Tablero de cocina"
          icon={Utensils}
          action={refreshButton}
          scope={branchSelector}
        />
      )}

      {cancelFeedback && (
        <div role="status" className={cn('rounded-card border px-4 py-3 text-sm', cancelFeedback.pending ? 'border-accent-300 bg-accent-50 text-accent-800' : 'border-brand-200 bg-brand-50 text-brand-800')}>
          <strong>{cancelFeedback.orderNumber} · </strong>{cancelFeedback.message}{' '}
          {can(PERM.ORDER_READ) && <Link className="font-bold underline" to={`${ROUTES.adminOrders}?q=${encodeURIComponent(cancelFeedback.orderNumber)}`}>Abrir en Pedidos →</Link>}
        </div>
      )}

      {requestedOrderMissing && requestedOrderDetail !== undefined && !requestedIsAutomaticReady && !requestedIsClosed && (
        <div role="status" className="rounded-card border border-accent-200 bg-accent-50 px-4 py-3 text-sm text-accent-800">
          El pedido <strong>{requestedOrderNumber}</strong> no tiene una comanda activa en esta cocina. Comprueba la sucursal seleccionada.
          {can(PERM.ORDER_READ) && <> <Link className="font-bold underline" to={`${ROUTES.adminOrders}?q=${encodeURIComponent(requestedOrderNumber ?? '')}`}>Buscar en Pedidos →</Link></>}
        </div>
      )}

      {error && data && (
        <div role="status" className={cn('flex flex-wrap items-center justify-between gap-2 rounded-card border px-4 py-3 text-sm', isStale ? 'border-red-200 bg-red-50 text-red-700' : 'border-accent-300 bg-accent-50 text-accent-700')}>
          <p className="flex items-start gap-2 font-medium">
            <WifiOff aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            <span>Sin conexión con el servidor · {freshnessLabel}. Puede haber pedidos que no ves. {isStale && 'Las acciones se pausaron hasta recuperar datos recientes.'}</span>
          </p>
          <Button variant="outline" size="sm" leftIcon={<RefreshCw className="size-4" />} onClick={refresh}>Reintentar</Button>
        </div>
      )}

      {kdsMode ? (
        <>
          {devicePanelOpen && equipment}
          {boardError ?? commands}
          {!boardError && scheduledOrders.length > 0 && scheduled}
        </>
      ) : (
        <ResponsiveSectionNav
          variant="sidebar"
          label="Sección de cocina"
          navigationLabel="Secciones de cocina"
          value={section}
          groups={sections}
          showStatusInOptions
          onChange={(value) => setSection(value as KitchenSection)}
        >
          {section === 'equipment' ? equipment : boardError ?? (section === 'scheduled' ? scheduled : commands)}
        </ResponsiveSectionNav>
      )}
    </div>
  );
};

export default KitchenPage;
