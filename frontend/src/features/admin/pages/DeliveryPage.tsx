import { useSearchParams } from 'react-router-dom';
import { useCallback, useEffect, useState } from 'react';
import { Bike, Car, CircleCheckBig, ClipboardList, Clock3, Download, PackageCheck, Phone, RefreshCw, TriangleAlert, UserRoundCheck, WifiOff } from 'lucide-react';
import toast from '@components/mui/MuiToast';
import { Card } from '@components/ui/Card';
import { FormSection } from '@components/ui/FormSection';
import { Input } from '@components/ui/Input';
import { Button } from '@components/ui/Button';
import { ResponsiveSectionNav } from '@components/ui/ResponsiveSectionNav';
import { Select, SelectOption } from '@components/ui/Select';
import { Tooltip } from '@components/ui/Tooltip';
import { useConfirm } from '@components/ui/ConfirmDialog';
import { ModuleLoader } from '@components/common/PageLoader';
import { AdminHeaderRefreshButton } from '@features/admin/components/AdminHeaderControls';
import { AdminPageHeader } from '@features/admin/components/AdminPageHeader';
import { EmptyState } from '@components/common/EmptyState';
import { LoadError } from '@components/common/LoadError';
import { api, getApiErrorMessage } from '@services/api/client';
import { usePermissions } from '@hooks/usePermissions';
import { PERM } from '@constants/permissions';
import { formatCurrency, formatRelative } from '@lib/format';
import { cn } from '@lib/cn';
import { OrderStatusBadge } from '@features/orders/components/OrderStatusBadge';
import { adminApi } from '../services/admin.service';
import { usePolling } from '../hooks/usePolling';
import { useActiveBranch } from '../hooks/useActiveBranch';
import { BranchSelector } from '../components/BranchSelector';
import { DeliveryStatusBadge } from '../components/StatusBadges';
import { DeliveryDestination } from '../components/DeliveryDestination';
import { OperationFlowGuide } from '../components/OperationFlowGuide';
import { OperationsMetricStrip } from '../components/OperationsMetricStrip';
import type { DeliveryRow, DeliveryStatus, Driver } from '../types';
import { CarTransportSettings } from '../components/CarTransportSettings';
import { DeliveryEvidence } from '../components/DeliveryEvidence';

const NEXT_STEP: Partial<Record<DeliveryStatus, { status: DeliveryStatus; label: string }>> = {
  ASSIGNED: { status: 'PICKED_UP', label: 'Recogí el pedido' },
  PICKED_UP: { status: 'ON_ROUTE', label: 'Voy en camino' },
  ON_ROUTE: { status: 'DELIVERED', label: 'Entregado' },
};
type DeliverySection = 'pending' | 'active' | 'failed' | 'fleet';

/** Tablero y flota viajan juntos: los dos tienen que refrescarse al mismo ritmo. */
interface DeliveryBoard {
  deliveries: DeliveryRow[];
  drivers: Driver[];
}

/**
 * Asignacion CON MOTIVO.
 *
 * `adminApi.assignDriver` todavia no acepta el motivo del cambio, y sin el una
 * reasignacion a mitad de ruta queda en la bitacora del reparto como un cambio de
 * nombre sin explicacion. Se llama al endpoint desde aqui hasta que la firma
 * compartida lo incluya; el contrato del servidor ya lo acepta.
 */
const assignDriverWithReason = async (
  deliveryId: number,
  driverId: number,
  reason?: string,
): Promise<void> => {
  await api.post(`/delivery/${deliveryId}/assign`, { driverId, reason: reason || undefined });
};

/** Etiqueta del repartidor en el desplegable: el estado no bloquea, informa. */
const driverLabel = (driver: Driver): string => {
  if (driver.status === 'BUSY') return `${driver.fullName} · con otra entrega`;
  if (driver.status === 'OFFLINE') return `${driver.fullName} · fuera de turno`;
  return driver.fullName;
};

/**
 * Vista del despachador Y del repartidor (M11).
 *
 * Para el repartidor esta es la UNICA pantalla de todo el producto: aqui ve la
 * direccion, la referencia y el telefono del cliente, y desde aqui cierra la
 * entrega. Se usa de pie, en la calle y con una sola mano, asi que las areas de
 * toque de esta pantalla son parte de que funcione, no un detalle visual.
 */
const DeliveryPage = () => {
  const [section, setSection] = useState<DeliverySection | null>(null);
  const [fleetOpened, setFleetOpened] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [recipients, setRecipients] = useState<Record<number, string>>({});
  /** Asignacion en vuelo, para que el desplegable no muestre a quien NO se asigno. */
  const [pendingDriver, setPendingDriver] = useState<Record<number, number>>({});
  const [now, setNow] = useState(() => Date.now());
  const { can, isSuperAdmin } = usePermissions();
  const {
    branchId, branches, setBranchId, setGlobalScope, isLoadingBranches, branchesError, reloadBranches,
  } = useActiveBranch({ allowAll: isSuperAdmin });
  const [params] = useSearchParams();
  const linkedDelivery = Number(params.get('reparto'));
  const confirm = useConfirm();

  const canAssign = can(PERM.DELIVERY_ASSIGN);
  const canOperate = can(PERM.DELIVERY_OPERATE);
  const isFieldDriver = canOperate && !canAssign;

  const fetcher = useCallback(
    async (signal: AbortSignal): Promise<DeliveryBoard> => {
      if (!branchId && !isSuperAdmin) return { deliveries: [], drivers: [] };

      // La flota entra en el ciclo de sondeo: se cargaba UNA vez y quien estaba
      // ocupado a las 9 seguia marcado como ocupado el resto de la jornada.
      const [deliveries, drivers] = await Promise.all([
        adminApi.deliveryBoard(branchId ?? undefined, signal, true),
        canAssign ? adminApi.drivers(branchId ?? undefined, signal) : Promise.resolve<Driver[]>([]),
      ]);

      return { deliveries, drivers };
    },
    [branchId, canAssign, isSuperAdmin],
  );
  const { data, error, isLoading, lastSuccessAt, isStale, refresh } =
    usePolling<DeliveryBoard>(fetcher, 6000);
  const deliveries = data?.deliveries;
  const linkedStatus = deliveries?.find((row) => row.id === linkedDelivery)?.status;
  const linkedSection = linkedStatus === 'FAILED' ? 'failed'
    : linkedStatus === 'PENDING' && !isFieldDriver ? 'pending'
      : linkedStatus ? 'active' : null;

  useEffect(() => {
    if (!linkedDelivery || !linkedSection) return;
    setSection(linkedSection);
    const timer = window.setTimeout(() => document.getElementById(`delivery-${linkedDelivery}`)?.scrollIntoView({ block: 'center' }), 100);
    return () => clearTimeout(timer);
  }, [linkedDelivery, linkedSection]);

  // Con el sondeo caido nadie provoca renders: sin este reloj la banda diria
  // "hace 3 s" indefinidamente, que es peor que no decir nada.
  useEffect(() => {
    if (!error) return undefined;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [error]);

  // La seleccion optimista se suelta en cuanto el servidor confirma quien lleva el
  // reparto (o el reparto desaparece del tablero). Asi el desplegable adelanta la
  // respuesta sin llegar a mentir: si la asignacion falla, se revierte en el catch.
  useEffect(() => {
    if (!data) return;
    setPendingDriver((current) => {
      const entries = Object.entries(current);
      if (entries.length === 0) return current;

      const next: Record<number, number> = {};
      for (const [id, driverId] of entries) {
        const row = data.deliveries.find((delivery) => delivery.id === Number(id));
        if (row && row.driver?.id !== driverId) next[Number(id)] = driverId;
      }

      return Object.keys(next).length === entries.length ? current : next;
    });
  }, [data]);

  const forgetPending = (deliveryId: number) =>
    setPendingDriver((current) => {
      if (current[deliveryId] === undefined) return current;
      const next = { ...current };
      delete next[deliveryId];
      return next;
    });

  const run = async (deliveryId: number, action: () => Promise<void>, onFailure?: () => void) => {
    setBusyId(deliveryId);
    try {
      await action();
      refresh();
    } catch (actionError) {
      onFailure?.();
      toast.error(getApiErrorMessage(actionError));
    } finally {
      setBusyId(null);
    }
  };

  const handleAssign = async (delivery: DeliveryRow, driverId: number, fleet: Driver[]) => {
    const driver = fleet.find((row) => row.id === driverId);
    const previous = delivery.driver;
    let reason = '';

    // Reasignar tiene consecuencias en la calle: alguien deja de ir y otro sale.
    if (previous) {
      const result = await confirm({
        title: 'Cambiar de repartidor',
        message: `${delivery.order?.orderNumber ?? 'Este reparto'} pasa de ${previous.fullName} a ${driver?.fullName ?? 'otro repartidor'}. ${previous.fullName} queda libre para otra entrega.`,
        confirmLabel: 'Reasignar',
        reasonLabel: 'Motivo del cambio',
        reasonRequired: true,
      });
      if (!result.confirmed) return;
      reason = result.reason;
    }

    setPendingDriver((current) => ({ ...current, [delivery.id]: driverId }));

    await run(
      delivery.id,
      async () => {
        await assignDriverWithReason(delivery.id, driverId, reason);
        toast.success(
          previous
            ? `${delivery.order?.orderNumber ?? 'El reparto'} ahora lo lleva ${driver?.fullName ?? 'otro repartidor'}`
            : `${driver?.fullName ?? 'Repartidor'} asignado a ${delivery.order?.orderNumber ?? 'el reparto'}`,
        );
      },
      () => forgetPending(delivery.id),
    );
  };

  const handleAdvance = (delivery: DeliveryRow, next: { status: DeliveryStatus; label: string }) =>
    run(delivery.id, async () => {
      await api.post(`/delivery/${delivery.id}/advance`, { status: next.status, recipientName: next.status === 'DELIVERED' ? recipients[delivery.id]?.trim() || undefined : undefined });
      if (next.status === 'DELIVERED') toast.success('Entrega registrada. Buen trabajo.');
    });

  /**
   * Entrega fallida. Sin esto, una moto pinchada o un cliente ausente dejaban el
   * pedido en ruta para siempre y al repartidor ocupado el resto del turno.
   */
  const handleFailure = async (delivery: DeliveryRow) => {
    const { confirmed, reason } = await confirm({
      title: 'No se pudo entregar',
      message: `El reparto de ${delivery.order?.orderNumber ?? 'este pedido'} se cierra como fallido y ${delivery.driver?.fullName ?? 'el repartidor'} queda libre. El pedido no se cancela solo: queda para que Pedidos lo resuelva con el cliente.`,
      confirmLabel: 'Marcar como fallida',
      tone: 'danger',
      reasonLabel: '¿Qué pasó?',
      reasonRequired: true,
    });
    if (!confirmed) return;

    await run(delivery.id, async () => {
      await adminApi.advanceDelivery(delivery.id, 'FAILED', reason);
      toast.success('Entrega marcada como fallida');
    });
  };

  if ((isLoading && !data) || isLoadingBranches) return <ModuleLoader />;

  const rows = deliveries ?? [];
  const pending = rows.filter((delivery) => delivery.status === 'PENDING');
  const active = rows.filter((delivery) => delivery.status !== 'PENDING' && delivery.status !== 'FAILED');
  const failed = rows.filter((delivery) => delivery.status === 'FAILED');
  const drivers = data?.drivers ?? [];
  const branchNames = new Map(branches.map((branch) => [branch.id, branch.name]));
  const activeBranchName = branchId === null && isSuperAdmin ? 'Todas las sucursales' : branchNames.get(branchId ?? 0);
  const currentSection = (section === 'fleet' && !canAssign) || (section === 'pending' && isFieldDriver)
    ? 'active'
    : section ?? (isFieldDriver ? 'active' : 'pending');
  const selectSection = (next: DeliverySection) => {
    if (next === 'fleet') setFleetOpened(true);
    setSection(next);
  };

  const nowAtLastRefresh = Math.max(now, lastSuccessAt ?? 0);
  const assigned = active.filter((delivery) => delivery.status === 'ASSIGNED').length;
  const readyForPickup = active.filter((delivery) => delivery.status === 'ASSIGNED' && delivery.order?.status === 'READY').length;
  const onTheRoad = active.filter((delivery) => ['PICKED_UP', 'ON_ROUTE'].includes(delivery.status)).length;
  const overdue = rows.filter((delivery) => delivery.order?.scheduledAt
    && new Date(delivery.order.scheduledAt).getTime() < nowAtLastRefresh
    && delivery.status !== 'FAILED' && delivery.status !== 'DELIVERED').length;
  const sections = [
    {
      label: 'Operación',
      items: [
        ...(!isFieldDriver ? [{
          value: 'pending', label: 'Por asignar', icon: ClipboardList,
          status: pending.length ? { label: String(pending.length), variant: 'warning' as const } : undefined,
        }] : []),
        {
          value: 'active', label: 'En reparto', icon: Bike,
          status: active.length ? { label: String(active.length), variant: 'brand' as const } : undefined,
        },
        {
          value: 'failed', label: 'Entregas fallidas', icon: TriangleAlert,
          status: failed.length ? { label: String(failed.length), variant: 'danger' as const } : undefined,
        },
      ],
    },
    ...(canAssign ? [{ label: 'Configuración', items: [{ value: 'fleet', label: 'Flota y cupos', icon: Car }] }] : []),
  ];

  const freshnessLabel = (() => {
    if (lastSuccessAt === null) return 'todavía sin datos de reparto';
    const seconds = Math.max(0, Math.round((now - lastSuccessAt) / 1000));
    return seconds < 90
      ? `datos de hace ${seconds} s`
      : `datos de ${formatRelative(new Date(lastSuccessAt))}`;
  })();
  const exportDeliveries = () => {
    const escape = (value: unknown) => `"${String(value ?? '').replace(/"/g, '""')}"`;
    const lines = [
      ['Pedido', 'Sucursal', 'Estado', 'Cliente', 'Fecha programada', 'Repartidor', 'Motivo de fallo', 'Cobro pendiente'],
      ...rows.map((delivery) => [
        delivery.order?.orderNumber ?? delivery.id, branchNames.get(delivery.branchId) ?? delivery.branchId,
        delivery.status, delivery.order?.contactName, delivery.order?.scheduledAt, delivery.driver?.fullName,
        delivery.failureReason, delivery.cashDue ?? '',
      ]),
    ];
    const blob = new Blob([`\uFEFF${lines.map((line) => line.map(escape).join(',')).join('\n')}`], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `reparto-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const renderDeliveryCard = (delivery: DeliveryRow) => {
    const next = NEXT_STEP[delivery.status];
    const order = delivery.order;
    const orderNumber = order?.orderNumber ?? `Reparto #${delivery.id}`;
    const isPending = delivery.status === 'PENDING';
    const isBusy = busyId === delivery.id;
    const isWaitingForKitchen = next?.status === 'PICKED_UP' && order?.status !== 'READY';
    const selectedDriverId = pendingDriver[delivery.id] ?? delivery.driver?.id ?? '';
    const branchDrivers = drivers.filter((driver) => driver.branchId === delivery.branchId);
    const requiresCar = order?.deliveryVehicleType === 'CAR';
    const compatibleDrivers = branchDrivers.filter((driver) => !requiresCar || driver.vehicleType === 'CAR');
    const hasAvailableDriver = compatibleDrivers.some((driver) => driver.status !== 'OFFLINE');
    const assignmentHint = branchDrivers.length === 0
      ? 'Registra un repartidor para esta sucursal en Flota y cupos.'
      : compatibleDrivers.length === 0
        ? 'Este pedido requiere un repartidor con auto.'
        : !hasAvailableDriver ? 'Los repartidores compatibles están fuera de turno.' : undefined;

    const assignment = canAssign ? (
      <Select
        id={`driver-${delivery.id}`}
        label={isPending ? 'Asignar repartidor' : 'Repartidor'}
        value={selectedDriverId}
        disabled={isBusy || !hasAvailableDriver}
        hint={assignmentHint}
        wrapValue
        slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}
        onChange={(event) => {
          const driverId = Number(event.target.value);
          if (!driverId || driverId === delivery.driver?.id) return;
          void handleAssign(delivery, driverId, compatibleDrivers);
        }}
      >
        <SelectOption value="" disabled>{hasAvailableDriver ? 'Elige un repartidor' : 'Sin repartidores disponibles'}</SelectOption>
        {delivery.driver && !branchDrivers.some((driver) => driver.id === delivery.driver?.id) && (
          <SelectOption value={delivery.driver.id} disabled>{delivery.driver.fullName} · fuera de la flota</SelectOption>
        )}
        {branchDrivers.map((driver) => (
          <SelectOption key={driver.id} value={driver.id} disabled={driver.status === 'OFFLINE' || (requiresCar && driver.vehicleType !== 'CAR')}>
            {driverLabel(driver)}{driver.vehicleType === 'CAR' ? ' · Auto' : requiresCar ? ' · No compatible' : ''}
          </SelectOption>
        ))}
      </Select>
    ) : !isFieldDriver && delivery.driver ? (
      <p className="text-sm text-ink-muted">Repartidor <strong className="text-ink">{delivery.driver.fullName}</strong></p>
    ) : null;

    return (
      <Card
        id={`delivery-${delivery.id}`}
        key={delivery.id}
        shadow="none"
        className={cn('grid min-w-0 gap-3 p-3.5', linkedDelivery === delivery.id && 'border-brand-400 ring-2 ring-brand-200')}
      >
        <div className="grid min-w-0 gap-1.5">
          <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-2 gap-y-1">
            <h3 className="min-w-0 text-base font-extrabold wrap-anywhere">{orderNumber}</h3>
            <DeliveryStatusBadge status={delivery.status} />
          </div>
          <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1 text-sm">
            <p className="min-w-0 wrap-anywhere text-ink-muted">{order?.contactName ?? 'Sin contacto'}</p>
            <strong className="whitespace-nowrap tabular-nums text-brand-800">{formatCurrency(order?.grandTotal ?? 0)}</strong>
          </div>
          {(order?.status || branchId === null) && (
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              {order?.status && <OrderStatusBadge status={order.status} />}
              {branchId === null && <span className="text-xs wrap-anywhere text-ink-muted">{branchNames.get(delivery.branchId) ?? `Sucursal ${delivery.branchId}`}</span>}
            </div>
          )}
        </div>

        {requiresCar && (
          <div className="rounded-field border border-brand-100 bg-brand-50 px-3 py-2 text-xs text-brand-800">
            <p className="flex items-center gap-2 font-bold"><Car aria-hidden="true" className="size-4 shrink-0" />Entrega en auto obligatoria</p>
            {order?.deliveryHandlingInstructions && <p className="mt-1 wrap-anywhere">{order.deliveryHandlingInstructions}</p>}
          </div>
        )}
        {isPending && assignment}

        <div className={cn('grid min-w-0 gap-2', isPending && 'border-t border-line pt-3')}>
          <DeliveryDestination address={order?.addressSnapshotJson ?? null} notes={order?.notes} className="wrap-anywhere" />
          {order?.contactPhone ? (
            <Button
              component="a"
              href={`tel:${order.contactPhone}`}
              size="sm"
              variant="outline"
              className="justify-self-start"
              leftIcon={<Phone aria-hidden="true" className="size-4" />}
              sx={{ minHeight: 44 }}
            >
              {order.contactPhone}
            </Button>
          ) : <p className="text-xs text-ink-muted">Sin teléfono</p>}
        </div>

        {delivery.cashDue !== null && delivery.cashDue !== undefined && (
          <p className="flex flex-wrap justify-between gap-x-2 gap-y-1 rounded-field border border-amber-200 bg-amber-50 px-3 py-2 text-sm font-bold text-amber-900">
            <span>Cobrar contra entrega</span>
            <span className="whitespace-nowrap tabular-nums">{formatCurrency(delivery.cashDue)}</span>
          </p>
        )}
        {isWaitingForKitchen && (
          <p className="rounded-field border border-accent-200 bg-accent-50 px-3 py-2 text-xs font-medium text-accent-800">
            El retiro se habilita cuando Cocina marque el pedido como listo.
          </p>
        )}
        {!isPending && assignment}
        {canOperate && delivery.status === 'ON_ROUTE' && (
          <Input
            required
            label="Nombre de quien recibe (o adjunta foto de entrega)"
            value={recipients[delivery.id] ?? ''}
            maxLength={120}
            onChange={(event) => setRecipients((current) => ({ ...current, [delivery.id]: event.target.value }))}
          />
        )}
        {canOperate && !isPending && (
          <div className="grid gap-2">
            {next && (
              <Button size="lg" isLoading={isBusy} disabled={isBusy || isWaitingForKitchen} onClick={() => void handleAdvance(delivery, next)}>
                {isWaitingForKitchen ? 'Esperando a Cocina' : next.label}
              </Button>
            )}
            <Button variant="outline" disabled={isBusy} onClick={() => void handleFailure(delivery)}>No se pudo entregar</Button>
          </div>
        )}
        {!isPending && <DeliveryEvidence deliveryId={delivery.id} status={delivery.status} evidence={delivery.evidence} canUpload={canOperate} onSaved={refresh} />}
      </Card>
    );
  };

  const orderGrid = (list: DeliveryRow[]) => (
    <div className="grid min-w-0 items-start gap-3 @min-[600px]:grid-cols-2 @min-[910px]:grid-cols-3">
      {list.map(renderDeliveryCard)}
    </div>
  );
  const renderSection = () => {
    switch (currentSection) {
      case 'pending':
        return (
          <FormSection title="Pendientes de asignar" icon={ClipboardList} density="compact" headingLevel={2} className="p-3.5 [&>[data-ui-form-section-header]]:mb-3">
            {pending.length ? orderGrid(pending) : (
              <div className="grid gap-3 rounded-card border border-line bg-surface-muted p-3">
                <p className="text-sm text-ink-muted">No hay pedidos pendientes de asignar.</p>
                {active.length > 0 && <Button size="sm" variant="outline" className="justify-self-start" onClick={() => selectSection('active')}>Ver pedidos en reparto</Button>}
              </div>
            )}
          </FormSection>
        );
      case 'active':
        return (
          <FormSection title="En reparto" icon={Bike} density="compact" headingLevel={2}>
            {active.length ? orderGrid(active) : <p className="text-sm text-ink-muted">{isFieldDriver ? 'No tienes entregas asignadas en esta sucursal.' : 'No hay pedidos asignados ni en camino.'}</p>}
          </FormSection>
        );
      case 'failed':
        return (
          <FormSection title="Entregas fallidas" icon={TriangleAlert} density="compact" headingLevel={2}>
            {failed.length ? (
              <div className="grid min-w-0 items-start gap-3 @min-[600px]:grid-cols-2 @min-[910px]:grid-cols-3">
                {failed.map((delivery) => (
                  <Card
                    id={`delivery-${delivery.id}`}
                    key={delivery.id}
                    shadow="none"
                    className={cn('grid min-w-0 gap-3 border-red-200 p-3.5', linkedDelivery === delivery.id && 'ring-2 ring-brand-200')}
                  >
                    <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1">
                      <h3 className="min-w-0 text-base font-extrabold wrap-anywhere">{delivery.order?.orderNumber ?? `Reparto #${delivery.id}`}</h3>
                      <DeliveryStatusBadge status={delivery.status} />
                    </div>
                    <p className="text-sm wrap-anywhere text-ink-muted">
                      {delivery.order?.contactName ?? 'Sin contacto'}
                      {delivery.order?.scheduledAt && ` · ${new Date(delivery.order.scheduledAt).toLocaleString('es-PE', { timeZone: 'America/Lima', dateStyle: 'medium', timeStyle: 'short' })}`}
                    </p>
                    <p className="rounded-field bg-red-50 p-3 text-sm wrap-anywhere text-red-800">{delivery.failureReason ?? 'Sin motivo registrado'}</p>
                    {canAssign && (
                      <Button
                        isLoading={busyId === delivery.id}
                        onClick={() => void run(delivery.id, async () => {
                          await adminApi.retryDelivery(delivery.id, 'Reprogramada desde Reparto');
                          toast.success('Entrega reprogramada. Ahora está pendiente de asignar.');
                        })}
                      >
                        Reprogramar entrega
                      </Button>
                    )}
                  </Card>
                ))}
              </div>
            ) : <p className="text-sm text-ink-muted">No hay entregas fallidas en este alcance.</p>}
          </FormSection>
        );
      case 'fleet':
        return !branchId ? (
          <FormSection title="Flota y cupos" icon={Car} density="compact" headingLevel={2}>
            <p className="text-sm text-ink-muted">Selecciona una sucursal para gestionar sus repartidores, vehículos y cupos por horario.</p>
          </FormSection>
        ) : null;
    }
  };

  return (
    <div className="grid min-w-0 gap-4">
      <AdminPageHeader
        className="mb-0"
        eyebrow="Última milla"
        title="Reparto"
        icon={Bike}
        scope={
          <BranchSelector
            fullWidth
            value={branchId}
            branches={branches}
            onChange={setBranchId}
            allowAll={isSuperAdmin}
            onSelectAll={setGlobalScope}
            hasError={Boolean(branchesError)}
          />
        }
        action={(
          <div className="flex gap-2">
            <AdminHeaderRefreshButton
              label="Actualizar tablero"
              disabled={Boolean(branchesError) || (!branchId && !isSuperAdmin)}
              onClick={refresh}
            />
            <Tooltip content="Exportar CSV">
              <Button
                size="sm"
                variant="outline"
                aria-label="Exportar CSV"
                disabled={!rows.length || Boolean(branchesError)}
                onClick={exportDeliveries}
                sx={{ minWidth: 48, height: 48 }}
              >
                <Download aria-hidden="true" className="size-4" />
                <span className="ml-2 hidden min-[420px]:inline">Exportar CSV</span>
              </Button>
            </Tooltip>
          </div>
        )}
      />

      {error && data && !branchesError && (
        <div
          role="status"
          className={cn('flex flex-wrap items-center justify-between gap-2 rounded-card border px-4 py-3 text-sm', isStale ? 'border-red-200 bg-red-50 text-red-700' : 'border-accent-300 bg-accent-50 text-accent-700')}
        >
          <p className="flex items-start gap-2 font-medium">
            <WifiOff aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            <span>{isStale ? 'Sin conexión' : 'No pudimos actualizar'} · {freshnessLabel}. Lo que ves aquí puede haber cambiado.</span>
          </p>
          <Button size="sm" variant="outline" leftIcon={<RefreshCw aria-hidden="true" className="size-4" />} onClick={refresh}>Reintentar</Button>
        </div>
      )}

      <ResponsiveSectionNav
        variant="sidebar"
        label="Sección de reparto"
        navigationLabel="Secciones de reparto"
        value={currentSection}
        groups={sections}
        showStatusInOptions
        onChange={(value) => selectSection(value as DeliverySection)}
      >
        <div className="@container grid min-w-0 gap-4">
          {branchesError ? (
            <LoadError title="No pudimos cargar las sucursales" message={branchesError} onRetry={() => void reloadBranches()} />
          ) : !branchId && !isSuperAdmin ? (
            <EmptyState icon={Bike} title="Sin sucursal seleccionada" description="Elige una sucursal para consultar sus entregas." />
          ) : error && !data ? (
            <LoadError title="No pudimos cargar el tablero de reparto" message={error} onRetry={refresh} />
          ) : (
            <>
              {renderSection()}
              {fleetOpened && canAssign && branchId && data && (
                <div hidden={currentSection !== 'fleet'}>
                  <CarTransportSettings key={branchId} branchId={branchId} drivers={drivers} onFleetSaved={refresh} />
                </div>
              )}
              {currentSection !== 'fleet' && data && (
                <FormSection title="Actividad de reparto" icon={Clock3} density="compact" headingLevel={2}>
                  <OperationsMetricStrip
                    className="flex-wrap overflow-visible pb-0"
                    metrics={[
                      { label: 'Sin asignar', value: pending.length, tone: pending.length ? 'accent' : 'neutral' },
                      { label: 'Asignados', value: assigned, icon: UserRoundCheck, tone: 'brand' },
                      { label: 'Listos para recoger', value: readyForPickup, icon: PackageCheck },
                      { label: 'En traslado', value: onTheRoad, icon: CircleCheckBig },
                      { label: 'Atrasados', value: overdue, tone: overdue ? 'danger' : 'neutral' },
                    ]}
                    ariaLabel="Carga actual de reparto"
                  />
                </FormSection>
              )}
            </>
          )}

          {!canAssign && !canOperate && (
            <p className="rounded-card border border-line bg-surface p-3 text-sm text-ink-muted">Tu acceso a Reparto es de consulta.</p>
          )}
          <details className="rounded-card border border-line bg-surface">
            <summary className="cursor-pointer px-4 py-3 text-sm font-bold">Guía de entregas</summary>
            <div className="border-t border-line p-3">
              <OperationFlowGuide stage="delivery" branchName={activeBranchName} className="mb-0" />
            </div>
          </details>
        </div>
      </ResponsiveSectionNav>
    </div>
  );
};

export default DeliveryPage;
