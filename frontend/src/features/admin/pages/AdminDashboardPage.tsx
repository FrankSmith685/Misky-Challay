import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, BarChart3, CalendarDays, ClipboardList, Clock, Download, LayoutDashboard, Lock, MapPinned, Percent, Play, ScanLine, ShoppingBag, Smartphone, TrendingUp, WalletCards, WifiOff, XCircle } from 'lucide-react';
import { Card } from '@components/ui/Card';
import { Button } from '@components/ui/Button';
import { FormSection } from '@components/ui/FormSection';
import { Input } from '@components/ui/Input';
import { AdminHeaderRefreshButton, AdminHeaderSelect, AdminReportHeaderFields } from '@features/admin/components/AdminHeaderControls';
import { ModuleLoader } from '@components/common/PageLoader';
import { AdminPageHeader } from '@features/admin/components/AdminPageHeader';
import { LoadError } from '@components/common/LoadError';
import { cn } from '@lib/cn';
import { formatCurrency, formatRelative } from '@lib/format';
import { adminApi } from '../services/admin.service';
import { usePolling } from '../hooks/usePolling';
import { useActiveBranch } from '../hooks/useActiveBranch';
import { BranchSelector } from '../components/BranchSelector';
import type { Reports } from '../types';
import { ROUTES } from '@constants/routes';
import { usePermissions } from '@hooks/usePermissions';
import { PERM } from '@constants/permissions';
import { accessApi, type TeamsOverview } from '../services/access.service';

const RANGE_PRESET_LABELS = {
  '7': '7 días',
  '30': '30 días',
  month: 'Mes actual',
  custom: 'Personalizado',
};
type RangePreset = keyof typeof RANGE_PRESET_LABELS;

const PAYMENT_REPORT_LABELS: Record<string, string> = {
  cash: 'Efectivo',
  cash_pending: 'Efectivo por cobrar',
  culqi: 'Culqi',
  mercadopago: 'Mercado Pago',
  mock: 'Simulador',
  plin: 'Plin',
  plin_pending: 'Plin por verificar',
  pos: 'Tarjeta / POS',
  stripe: 'Stripe',
  wallet: 'Saldo del plan',
  yape: 'Yape',
  yape_pending: 'Yape por verificar',
};

const limaDate = (date: Date): string => new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Lima', year: 'numeric', month: '2-digit', day: '2-digit',
}).format(date);

const shiftIsoDate = (iso: string, days: number): string => {
  const date = new Date(`${iso}T12:00:00-05:00`);
  date.setDate(date.getDate() + days);
  return limaDate(date);
};

const Amount = ({ value }: { value: number }) => (
  <span className="whitespace-nowrap tabular-nums">{formatCurrency(value)}</span>
);

const DETAIL_TONES = {
  neutral: 'bg-surface-muted text-ink',
  brand: 'bg-brand-50 text-brand-800',
  error: 'bg-red-50 text-red-800',
  success: 'bg-emerald-50 text-emerald-800',
};

const DetailStats = ({ items }: {
  items: { label: string; value: number | string; tone?: keyof typeof DETAIL_TONES }[];
}) => (
  <dl className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,7rem),1fr))] gap-2.5">
    {items.map(({ label, value, tone = 'neutral' }) => (
      <div key={label} className={cn('flex flex-col rounded-card px-2.5 py-2', DETAIL_TONES[tone])}>
        <dt className="text-xs leading-snug text-ink-muted">{label}</dt>
        <dd className="order-first text-xl font-extrabold tabular-nums">{value}</dd>
      </div>
    ))}
  </dl>
);

/**
 * Resumen operativo de los ultimos 30 dias (seccion 18.3).
 *
 * Era la pantalla de aterrizaje del Administrador de sucursal y le salia EN BLANCO
 * cada dia: el endpoint exigia `report.sales.read`, ese rol solo tiene
 * `report.operations.read`, y el 403 acababa en un `if (!data) return null`. Ahora
 * el servidor lo deja entrar y omite el bloque de dinero, y cuando de verdad falla
 * algo se ve el fallo con un boton de reintento.
 */
const AdminDashboardPage = () => {
  const { can } = usePermissions();
  const { branchId, branches, setBranchId, setGlobalScope, isLoadingBranches, branchesError, reloadBranches } =
    useActiveBranch({ allowAll: true });
  const [rangePreset, setRangePreset] = useState<RangePreset>('30');
  const today = limaDate(new Date());
  const [customFrom, setCustomFrom] = useState(() => shiftIsoDate(today, -30));
  const [customTo, setCustomTo] = useState(today);
  const rangeError = rangePreset === 'custom' && (!customFrom || !customTo || customFrom > customTo)
    ? 'Elige ambas fechas. La fecha final debe ser igual o posterior a la inicial.'
    : undefined;
  const reportRange = useMemo(() => {
    if (rangePreset === '7') return { from: shiftIsoDate(today, -6), to: today };
    if (rangePreset === 'month') return { from: `${today.slice(0, 8)}01`, to: today };
    if (rangePreset === 'custom') return { from: customFrom, to: customTo };
    return { from: shiftIsoDate(today, -29), to: today };
  }, [customFrom, customTo, rangePreset, today]);
  const rangeLabel = rangePreset === '7' ? 'Últimos 7 días'
    : rangePreset === 'month' ? 'Mes actual'
      : rangePreset === 'custom' ? `${reportRange.from} · ${reportRange.to}`
        : 'Últimos 30 días';
  const fetcher = useCallback(
    (signal: AbortSignal) => adminApi.reports(branchId ?? undefined, signal, reportRange),
    [branchId, reportRange],
  );
  const { data, error, isLoading, lastSuccessAt, isStale, refresh } = usePolling<Reports>(
    rangeError ? null : fetcher,
    30000,
  );
  const [isExporting, setIsExporting] = useState(false);
  const [exportError, setExportError] = useState(false);
  const [operationalOverview, setOperationalOverview] = useState<TeamsOverview | null>(null);

  useEffect(() => {
    if (!can(PERM.USER_READ)) return;
    void accessApi.teamsOverview().then(setOperationalOverview).catch(() => setOperationalOverview(null));
  }, [can]);

  const exportReport = async () => {
    if (rangeError || isExporting) return;
    setExportError(false);
    setIsExporting(true);
    try {
      const file = await adminApi.exportReports(branchId ?? undefined, reportRange);
      const url = URL.createObjectURL(file);
      const link = document.createElement('a');
      link.href = url;
      link.download = `misky-challay-reporte-${new Date().toISOString().slice(0, 10)}.csv`;
      link.click();
      URL.revokeObjectURL(url);
    } catch {
      setExportError(true);
    } finally {
      setIsExporting(false);
    }
  };

  const header = (
    <AdminPageHeader
      className="mb-0"
      eyebrow="Vista general"
      icon={LayoutDashboard}
      title="Resumen del negocio"
      action={
        <>
          {!rangeError && <AdminHeaderRefreshButton isLoading={isLoading && data !== null} onClick={refresh} />}
          <Button
            variant="outline"
            size="sm"
            disabled={Boolean(rangeError)}
            isLoading={isExporting}
            leftIcon={<Download aria-hidden="true" className="size-4" />}
            onClick={() => void exportReport()}
            sx={{ height: 48 }}
          >
            <span className="whitespace-nowrap">Exportar CSV</span>
          </Button>
        </>
      }
      toolbar={
        <AdminReportHeaderFields
          ariaLabel="Filtros del resumen"
          scope={
            <BranchSelector
              fullWidth
              value={branchId}
              branches={branches}
              onChange={setBranchId}
              allowAll
              onSelectAll={setGlobalScope}
              isLoading={isLoadingBranches}
              hasError={Boolean(branchesError)}
            />
          }
          period={
            <AdminHeaderSelect
              id="admin-dashboard-range"
              label="Periodo"
              icon={CalendarDays}
              value={rangePreset}
              options={(Object.keys(RANGE_PRESET_LABELS) as RangePreset[]).map((value) => ({ value, label: RANGE_PRESET_LABELS[value] }))}
              onChange={setRangePreset}
            />
          }
        >
          {rangePreset === 'custom' && (
            <div className="grid max-w-md gap-3 @min-[350px]:grid-cols-2" data-ui-field-layout="stacked">
              <Input
                label="Desde"
                type="date"
                value={customFrom}
                max={customTo}
                onChange={(event) => setCustomFrom(event.target.value)}
              />
              <Input
                label="Hasta"
                type="date"
                value={customTo}
                min={customFrom}
                max={today}
                error={rangeError}
                onChange={(event) => setCustomTo(event.target.value)}
              />
            </div>
          )}
          {exportError && (
            <p className="text-sm text-red-700" role="alert">
              No pudimos exportar el CSV. Vuelve a pulsar Exportar CSV para reintentar.
            </p>
          )}
        </AdminReportHeaderFields>
      }
    />
  );

  if (rangeError) return <div className="grid gap-4">{header}</div>;

  if (branchesError) {
    return (
      <div className="grid gap-4">
        {header}
        <LoadError message={branchesError} onRetry={() => void reloadBranches()} />
      </div>
    );
  }

  if ((isLoading && !data) || isLoadingBranches) return <ModuleLoader />;

  // Antes esto era `return null`: area vacia, sin mensaje, con el 403 repitiendose
  // cada 30 s y nadie leyendo el `error` que el polling si calculaba.
  if (!data) {
    return (
      <div className="grid gap-4">
        {header}
        <LoadError
          title="No pudimos cargar el resumen"
          message={error ?? 'El servidor no devolvió datos para este periodo.'}
          onRetry={() => refresh()}
        />
      </div>
    );
  }

  // Sin `report.sales.read` el bloque de dinero NO viaja: los tiles de importes
  // desaparecen en vez de imprimir "S/ NaN".
  const sales = data.sales;
  const paymentBreakdown = data.paymentBreakdown?.slice().sort(
    (first, second) => Number(first.method === 'stripe') - Number(second.method === 'stripe'),
  );

  const tiles = [
    ...(sales
      ? [
          {
            icon: ShoppingBag,
            label: 'Pedidos vendidos',
            value: String(sales.orders),
            hint: rangeLabel,
          },
          {
            icon: TrendingUp,
            label: 'Ventas',
            value: formatCurrency(sales.revenue),
            hint: <>Ticket promedio <Amount value={sales.averageTicket} /></>,
          },
          {
            icon: Percent,
            label: 'Descuentos',
            value: formatCurrency(sales.discounts),
            hint: `${sales.deliveryShare}% de los pedidos son delivery`,
          },
          ...(data.platform ? [{
            icon: WalletCards,
            label: `Comisión ${Math.round((data.platform?.rate ?? 0.15) * 100)}% pendiente`,
            value: formatCurrency(data.platform.outstanding),
            hint: <><Amount value={data.platform.accrued} /> generada · <Amount value={data.platform.settled} /> transferida</>,
          }] : []),
        ]
      : []),
    {
      icon: Smartphone,
      label: 'Pagos por verificar',
      value: String(data.pendingPayments.count),
      hint: data.pendingPayments.count
        ? <><Amount value={data.pendingPayments.amount} /> en Yape o Plin</>
        : 'Sin transferencias pendientes',
    },
    {
      icon: Clock,
      label: 'Preparación promedio',
      value: `${data.operations.avgPrepMinutes} min`,
      hint: `${data.operations.ticketsMeasured} tickets medidos`,
    },
    {
      icon: XCircle,
      label: 'Cancelaciones',
      value: String(data.quality.cancelled),
      hint: `${data.quality.cancellationRate}% de los pedidos`,
    },
  ];

  const experienceScope = branchId ? 'Solo esta cocina' : 'Todas las cocinas';
  // CHECKOUT_STEP se emite al obtener una cotización móvil válida; así el
  // denominador no mezcla los intentos web que usan CHECKOUT_START.
  const checkoutStarts = data.experience?.CHECKOUT_STEP ?? 0;
  const completedOrders = data.experience?.ORDER_COMPLETED ?? 0;
  const mobileConversion = checkoutStarts ? Math.min(100, Math.round((completedOrders / checkoutStarts) * 100)) : 0;
  const arQrOpens = data.experience?.AR_QR_OPEN ?? 0;
  const arTargetsFound = data.experience?.AR_TARGET_FOUND ?? 0;
  const arCameraErrors = data.experience?.AR_CAMERA_ERROR ?? 0;
  const videoQrOpens = data.experience?.VIDEO_QR_OPEN ?? 0;
  const videoPlays = data.experience?.VIDEO_PLAY ?? 0;
  const videoProgress = data.experience?.VIDEO_PROGRESS ?? 0;
  const videoCompletes = data.experience?.VIDEO_COMPLETE ?? 0;
  const videoShares = data.experience?.VIDEO_SHARE ?? 0;

  return (
    <div className="grid min-w-0 gap-4">
      {header}

      {/* Banda de datos viejos: sin ella una red caida se pintaba como un negocio
          parado, con los mismos numeros congelados durante toda la jornada. */}
      {isStale && (
        <div
          role="status"
          className="flex flex-wrap items-center gap-3 rounded-card border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"
        >
          <WifiOff className="size-4 shrink-0" />
          <span className="min-w-0 flex-1">
            Sin conexión con el servidor. Lo que ves es de{' '}
            {lastSuccessAt ? formatRelative(new Date(lastSuccessAt)) : 'antes'}.
          </span>
          <Button size="sm" variant="outline" onClick={() => refresh()}>
            Reintentar
          </Button>
        </div>
      )}

      {data.pendingPayments.count > 0 && (
        <div role="status" className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-card border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900 sm:px-4">
          <p className="flex min-w-0 flex-[1_1_10rem] items-start gap-2">
            <Smartphone aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            <span>
              <strong>{data.pendingPayments.count} pago{data.pendingPayments.count === 1 ? '' : 's'} por verificar</strong>
              {' por '}<Amount value={data.pendingPayments.amount} /> en Yape o Plin.
            </span>
          </p>
          <Link className="shrink-0 font-bold underline underline-offset-2" to={ROUTES.adminDirectPayments}>Revisar pagos</Link>
        </div>
      )}

      <section aria-label="Indicadores del periodo" className="flex flex-wrap gap-2.5 @min-[600px]:gap-3">
        {tiles.map(({ icon: Icon, label, value, hint }) => (
          <Card
            key={label}
            shadow="e1"
            className="min-w-min flex-[1_1_8.25rem] p-3 @min-[540px]:flex-[1_1_30%] @min-[600px]:p-4 @min-[760px]:flex-[1_1_22%] @min-[1360px]:flex-[1_1_13%]"
          >
            <div className="flex min-h-8 items-center gap-2">
              <span className="grid size-8 shrink-0 place-items-center rounded-card bg-brand-50 text-brand-700">
                <Icon aria-hidden="true" className="size-4" />
              </span>
              <h2 className="text-xs leading-tight font-bold text-ink">{label}</h2>
            </div>
            <p className="mt-2 text-xl font-extrabold whitespace-nowrap text-ink tabular-nums @min-[600px]:text-2xl">{value}</p>
            <p className="mt-1 text-xs leading-relaxed text-ink-muted">{hint}</p>
          </Card>
        ))}
      </section>

      {!sales && (
        <div className="flex items-start gap-3 rounded-card border border-line bg-surface-muted px-4 py-3 text-sm text-ink-muted">
          <Lock className="mt-0.5 size-4 shrink-0" />
          <p>
            Los importes de venta no se muestran porque tu rol no incluye el permiso de reportes de
            ventas. El resto del resumen es tuyo.
          </p>
        </div>
      )}

      {operationalOverview && (
        <FormSection
          title="Centro de pendientes"
          description="Pendientes operativos de todas las sucursales."
          icon={ClipboardList}
          density="compact"
          headingLevel={2}
        >
          <ul className="grid grid-cols-2 gap-2 @min-[760px]:grid-cols-5">
            {[
              { label: 'Pedidos', value: operationalOverview.metrics.pendingOrders, to: ROUTES.adminOrders },
              { label: 'Cocina', value: operationalOverview.metrics.openKitchenTickets, to: ROUTES.adminKitchen },
              { label: 'Repartos sin asignar', value: operationalOverview.metrics.unassignedDeliveries, to: ROUTES.adminDelivery },
              { label: 'Compras', value: operationalOverview.metrics.pendingPurchases, to: ROUTES.adminProcurement },
              { label: 'Reclamos', value: operationalOverview.metrics.openComplaints, to: ROUTES.adminComplaints },
            ].map((item) => (
              <li key={item.to}>
                <Link to={item.to} className="flex h-full min-h-11 items-center justify-between gap-2 rounded-card border border-line px-2.5 py-2 text-xs font-bold text-ink transition hover:border-brand-300 hover:bg-brand-50">
                  <span>{item.label}</span>
                  <strong className={cn(
                    'rounded-field px-1.5 py-0.5 text-sm tabular-nums',
                    item.value > 0 ? 'bg-amber-50 text-amber-900' : 'bg-surface-muted text-ink-muted',
                  )}>{item.value}</strong>
                </Link>
              </li>
            ))}
          </ul>
          <Link to={ROUTES.adminTeams} className="mt-2 inline-flex min-h-9 items-center text-xs font-bold text-brand-700 underline underline-offset-2">
            Revisar cobertura
          </Link>
        </FormSection>
      )}

      <FormSection
        title="Productos más vendidos"
        description={rangeLabel}
        icon={BarChart3}
        density="compact"
        headingLevel={2}
      >
        {data.topProducts.length === 0 ? (
          <p className="text-sm text-ink-muted">Aún no hay ventas en este periodo.</p>
        ) : (
          <ul className="space-y-3">
            {data.topProducts.map((product) => {
              const max = data.topProducts[0].units || 1;
              const percent = Math.round((product.units / max) * 100);

              return (
                <li key={product.name}>
                  <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 text-sm">
                    <span className="min-w-0 font-medium break-words text-ink">{product.name}</span>
                    <span className="text-ink-muted">
                      {product.units} und
                      {/* El importe por producto es dinero: el servidor lo anula sin
                          `report.sales.read` y aqui ni se ofrece el hueco. */}
                      {sales && <> · <Amount value={product.revenue} /></>}
                    </span>
                  </div>
                  <div className="mt-2 h-2 rounded-pill bg-surface-muted">
                    <div
                      className="h-2 rounded-pill bg-gradient-to-r from-brand-600 to-brand-400 transition-all"
                      style={{ width: `${percent}%` }}
                    />
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </FormSection>

      <div className="grid gap-4 grid-cols-[repeat(auto-fit,minmax(min(100%,17rem),1fr))]">
        <FormSection
          title="Canales de venta"
          description="Dónde se originan tus pedidos"
          icon={ShoppingBag}
          density="compact"
          headingLevel={2}
        >
          {data.channelBreakdown.length === 0 ? (
            <p className="text-sm text-ink-muted">Sin pedidos en el periodo.</p>
          ) : (
            <ul className="space-y-3">
              {data.channelBreakdown.map((channel) => {
                const maxOrders = Math.max(...data.channelBreakdown.map((item) => item.orders), 1);
                const percent = Math.round((channel.orders / maxOrders) * 100);

                return (
                  <li key={channel.channel}>
                    <div className="flex flex-wrap justify-between gap-x-3 gap-y-0.5 text-sm">
                      <span className="font-semibold text-ink">{channel.channel}</span>
                      <span className="text-ink-muted">
                        {channel.orders} pedidos{sales && <> · <Amount value={channel.revenue} /></>}
                      </span>
                    </div>
                    <div className="mt-1.5 h-2 rounded-pill bg-surface-muted">
                      <div className="h-2 rounded-pill bg-brand-500" style={{ width: `${percent}%` }} />
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </FormSection>
        {sales && paymentBreakdown && (
          <FormSection
            title="Medios de pago"
            description="Cobros registrados en el periodo"
            icon={WalletCards}
            density="compact"
            headingLevel={2}
          >
            {paymentBreakdown.length === 0 ? (
              <p className="text-sm text-ink-muted">Sin cobros registrados.</p>
            ) : (
              <ul className="space-y-3">
                {paymentBreakdown.map((payment) => (
                  <li key={payment.method} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-card bg-surface-muted px-3 py-2.5">
                    <span className="flex flex-wrap items-center gap-2 text-sm font-semibold text-ink">
                      {PAYMENT_REPORT_LABELS[payment.method] ?? payment.method}
                      {payment.method === 'stripe' && (
                        <span className="rounded-pill border border-line bg-surface px-2 py-0.5 text-xs font-medium text-ink-muted">Histórico</span>
                      )}
                    </span>
                    <span className="text-right text-xs text-ink-muted">
                      {payment.transactions} {payment.transactions === 1 ? 'operación' : 'operaciones'}
                      <strong className="block text-sm text-ink"><Amount value={payment.amount} /></strong>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </FormSection>
        )}
        <FormSection
          title="Horas de mayor demanda"
          description="Distribución por hora local"
          icon={Clock}
          density="compact"
          headingLevel={2}
        >
          {data.hourlySales.length === 0 ? (
            <p className="text-sm text-ink-muted">Sin pedidos en el periodo.</p>
          ) : (
            <ul className="space-y-2.5">
              {data.hourlySales.slice().sort((a, b) => b.orders - a.orders).slice(0, 5).map((hour) => (
                <li key={hour.hour} className="flex flex-wrap justify-between gap-x-3 gap-y-0.5 text-sm">
                  <span className="font-semibold text-ink">{String(hour.hour).padStart(2, '0')}:00</span>
                  <span className="text-ink-muted">
                    {hour.orders} pedidos{sales && <> · <Amount value={hour.revenue} /></>}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </FormSection>
      </div>

      <div className="grid grid-cols-1 gap-4 @min-[680px]:grid-cols-2">
        <FormSection
          title="Experiencias AR"
          description={`Recorrido de la tarjeta QR · ${experienceScope}`}
          icon={ScanLine}
          density="compact"
          headingLevel={2}
        >
          <DetailStats items={[
            { label: 'QR abiertos', value: arQrOpens },
            { label: 'Marcadores detectados', value: arTargetsFound, tone: 'brand' },
            { label: 'Errores de cámara', value: arCameraErrors, tone: 'error' },
          ]} />
        </FormSection>
        <FormSection
          title="Experiencias de video"
          description={`Piloto horizontal con QR · ${experienceScope}`}
          icon={Play}
          density="compact"
          headingLevel={2}
        >
          <DetailStats items={[
            { label: 'QR abiertos', value: videoQrOpens },
            { label: 'Reproducciones', value: videoPlays },
            { label: 'Hitos de progreso', value: videoProgress, tone: 'brand' },
            { label: 'Completados', value: videoCompletes, tone: 'success' },
          ]} />
          <p className="mt-3 text-xs text-ink-muted">Compartidos: <strong className="text-ink">{videoShares}</strong>. El progreso registra los hitos 25/50/75/90 %.</p>
        </FormSection>
        <FormSection
          title="Calidad de cobertura"
          description={`Validaciones reales del cliente · ${experienceScope}`}
          icon={MapPinned}
          density="compact"
          headingLevel={2}
        >
          <DetailStats items={[
            { label: 'Direcciones cubiertas', value: data.experience?.COVERAGE_SUCCESS ?? 0, tone: 'brand' },
            { label: 'Fuera de cobertura', value: data.experience?.COVERAGE_FAIL ?? 0 },
          ]} />
        </FormSection>
        <FormSection
          title="Fricción de compra"
          description={`Errores que requieren atención · ${experienceScope}`}
          icon={AlertTriangle}
          density="compact"
          headingLevel={2}
        >
          <DetailStats items={[
            { label: 'Intentos de pago', value: data.experience?.CHECKOUT_START ?? 0 },
            { label: 'Errores de checkout', value: data.experience?.CHECKOUT_ERROR ?? 0, tone: 'error' },
          ]} />
        </FormSection>
        <FormSection
          title="Embudo móvil"
          description={`Medición con consentimiento · ${experienceScope}`}
          icon={TrendingUp}
          density="compact"
          headingLevel={2}
        >
          <DetailStats items={[
            { label: 'Cotizados', value: checkoutStarts },
            { label: 'Pedidos', value: completedOrders, tone: 'brand' },
            { label: 'Conversión', value: `${mobileConversion}%`, tone: 'brand' },
          ]} />
        </FormSection>
        <FormSection
          title="Interacción y fidelidad"
          description={`Señales voluntarias del cliente · ${experienceScope}`}
          icon={BarChart3}
          density="compact"
          headingLevel={2}
        >
          <DetailStats items={[
            { label: 'Favoritos', value: data.experience?.FAVORITE_ADD ?? 0 },
            { label: 'Reseñas', value: data.experience?.REVIEW_SUBMITTED ?? 0 },
            { label: 'Recomendaciones', value: data.experience?.RECOMMENDATION_OPEN ?? 0, tone: 'brand' },
          ]} />
        </FormSection>
      </div>

      {/* Nota honesta: un evento sin cocina identificada no se atribuye a la
          seleccionada, asi que estos dos bloques pueden quedar por debajo del total. */}
      {branchId !== null && (
        <p className="text-xs text-ink-muted">
          Los eventos de experiencia que no se pudieron atribuir a una cocina quedan fuera de este
          recuento.
        </p>
      )}
    </div>
  );
};

export default AdminDashboardPage;
