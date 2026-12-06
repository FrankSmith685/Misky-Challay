import { Table, Tbody, Td, Th, Thead, Tr } from '@components/ui/Table';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Banknote, BarChart3, CalendarDays, Clock3, CreditCard, Download, History, LockKeyhole, Plus, ReceiptText, Smartphone, Store, TrendingDown, TrendingUp, type LucideIcon } from 'lucide-react';
import { Link, Navigate } from 'react-router-dom';
import { usePermissions } from '@/hooks/usePermissions';
import { PERM } from '@constants/permissions';
import { ROUTES } from '@constants/routes';
import { AdminPageHeader } from '@features/admin/components/AdminPageHeader';
import { ModuleLoader } from '@components/common/PageLoader';
import { LoadError } from '@components/common/LoadError';
import { Button } from '@components/ui/Button';
import { Card } from '@components/ui/Card';
import { Badge } from '@components/ui/Badge';
import { FormSection } from '@components/ui/FormSection';
import { Input } from '@components/ui/Input';
import { ResponsiveSectionNav } from '@components/ui/ResponsiveSectionNav';
import { Select, SelectOption } from '@components/ui/Select';
import { AdminHeaderRefreshButton, AdminHeaderSelect, AdminReportHeaderFields } from '@features/admin/components/AdminHeaderControls';
import { cn } from '@lib/cn';
import { formatCurrency } from '@lib/format';
import { getApiErrorMessage } from '@services/api/client';
import { useLocalPaymentSettings } from '@services/businessInfo';
import { BranchSelector } from '../components/BranchSelector';
import { useActiveBranch } from '../hooks/useActiveBranch';
import { adminApi } from '../services/admin.service';
import type { CashSessionDetail, CashSummary, Reports } from '../types';

const PERIOD_LABELS = {
  TODAY: 'Hoy',
  '7D': '7 días',
  '30D': '30 días',
  MONTH: 'Mes actual',
  CUSTOM: 'Personalizado',
};
type Period = keyof typeof PERIOD_LABELS;

const CASH_SECTIONS = [
  { label: 'Caja', items: [
    { value: 'summary', label: 'Resumen de caja', icon: Banknote },
    { value: 'session', label: 'Jornada de caja', icon: LockKeyhole },
    { value: 'history', label: 'Historial de cierres', icon: History },
  ] },
  { label: 'Rendimiento', items: [
    { value: 'products', label: 'Productos y canales', icon: BarChart3 },
    { value: 'demand', label: 'Demanda por hora', icon: Clock3 },
  ] },
] as const;
type CashSection = (typeof CASH_SECTIONS)[number]['items'][number]['value'];

const isoInLima = (date: Date): string => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Lima', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(date);
  const read = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value ?? '';
  return `${read('year')}-${read('month')}-${read('day')}`;
};

const addDays = (isoDate: string, days: number): string => {
  const [year, month, day] = isoDate.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
};

const CHANNEL_LABEL: Record<string, string> = {
  DELIVERY: 'Delivery', PICKUP: 'Recojo', DINE_IN: 'Salón',
};

const PAYMENT_LABEL: Record<string, string> = {
  stripe: 'Stripe', culqi: 'Culqi', mercadopago: 'Mercado Pago', pos: 'Tarjeta / POS',
  mock: 'Simulador', wallet: 'Saldo del plan', cash: 'Efectivo cobrado', cash_pending: 'Efectivo por cobrar',
  yape: 'Yape validado', plin: 'Plin validado', yape_pending: 'Yape por validar', plin_pending: 'Plin por validar',
};

const CASH_METHODS: Record<string, string> = { ...PAYMENT_LABEL, cash: 'Efectivo', yape: 'Yape', plin: 'Plin', stripe: 'Stripe · Histórico' };
const MOVEMENT_LABELS = { EXPENSE: 'Gasto', CASH_IN: 'Ingreso', CASH_OUT: 'Salida', ADJUSTMENT: 'Ajuste' };

const Amount = ({ value }: { value: number }) => (
  <span className="whitespace-nowrap tabular-nums">{formatCurrency(value)}</span>
);

const CashMetric = ({ icon: Icon, label, value, hint, attention = false }: {
  icon: LucideIcon;
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  attention?: boolean;
}) => (
  <Card shadow="e1" className="min-w-min flex-[1_1_9rem] p-3 @min-[600px]:flex-[1_1_12rem]">
    <div className="flex items-center gap-2">
      <span className={cn('grid size-8 shrink-0 place-items-center rounded-card', attention ? 'bg-amber-50 text-amber-800' : 'bg-brand-50 text-brand-700')}>
        <Icon aria-hidden="true" className="size-4" />
      </span>
      <p className="text-xs leading-snug font-bold text-ink">{label}</p>
    </div>
    <p className={cn('mt-2 text-xl font-extrabold tabular-nums @min-[600px]:text-2xl', attention ? 'text-amber-900' : 'text-ink')}>{value}</p>
    {hint && <div className="mt-1 text-xs leading-relaxed text-ink-muted">{hint}</div>}
  </Card>
);

const CashPage = () => {
  const { can, isSuperAdmin } = usePermissions();
  const canReadReports = can(PERM.REPORT_SALES_READ);
  const canManageCash = can(PERM.PAYMENT_VERIFY);
  const localPayments = useLocalPaymentSettings();
  const { branchId, branches, setBranchId, setGlobalScope, isLoadingBranches, branchesError, reloadBranches } = useActiveBranch({ allowAll: isSuperAdmin });
  const [period, setPeriod] = useState<Period>('TODAY');
  const [section, setSection] = useState<CashSection>('summary');
  const [paymentMethod, setPaymentMethod] = useState('');
  const today = isoInLima(new Date());
  const [customFrom, setCustomFrom] = useState(() => addDays(today, -6));
  const [customTo, setCustomTo] = useState(today);
  const [data, setData] = useState<Reports | null>(null);
  const [previous, setPrevious] = useState<Reports | null>(null);
  const [cashSummary, setCashSummary] = useState<CashSummary | null>(null);
  const [sessionDetail, setSessionDetail] = useState<{ data: CashSessionDetail; revision: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [sessionError, setSessionError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [openingFloat, setOpeningFloat] = useState('0.00');
  const [movementType, setMovementType] = useState<keyof typeof MOVEMENT_LABELS>('EXPENSE');
  const [movementAmount, setMovementAmount] = useState('');
  const [movementReason, setMovementReason] = useState('');
  const [declaredCash, setDeclaredCash] = useState('');
  const [closingNotes, setClosingNotes] = useState('');

  const range = useMemo(() => {
    const to = period === 'CUSTOM' ? customTo : today;
    const from = period === 'CUSTOM' ? customFrom
      : period === 'MONTH' ? `${today.slice(0, 8)}01`
        : addDays(today, period === '7D' ? -6 : period === '30D' ? -29 : 0);
    if (!from || !to || from > to) return null;
    const days = (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000 + 1;
    return {
      current: { from, to },
      previous: { from: addDays(from, -days), to: addDays(from, -1) },
    };
  }, [customFrom, customTo, period, today]);

  useEffect(() => {
    if (!canReadReports || !range || isLoadingBranches || branchesError) return;
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    Promise.all([
      adminApi.reports(branchId ?? undefined, controller.signal, range.current),
      adminApi.reports(branchId ?? undefined, controller.signal, range.previous),
      adminApi.cashSummary({ branchId: branchId ?? undefined, ...range.current }, controller.signal),
    ])
      .then(([currentData, previousData, summary]) => {
        if (controller.signal.aborted) return;
        setData(currentData);
        setPrevious(previousData);
        setCashSummary(summary);
      })
      .catch((loadError) => {
        if (!controller.signal.aborted) setError(getApiErrorMessage(loadError));
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [branchId, range, canReadReports, reloadKey, isLoadingBranches, branchesError]);

  const activeSession = branchId
    ? cashSummary?.openSessions.find((session) => session.branchId === branchId) ?? null
    : null;
  const activeSessionId = activeSession?.id;
  const detail = sessionDetail && sessionDetail.data.session.id === activeSessionId ? sessionDetail.data : null;

  useEffect(() => {
    setSessionError(null);
    if (!activeSessionId || section !== 'session') return;
    const controller = new AbortController();
    void adminApi.cashSessionDetail(activeSessionId, controller.signal)
      .then((result) => { if (!controller.signal.aborted) setSessionDetail({ data: result, revision: reloadKey }); })
      .catch((cause) => { if (!controller.signal.aborted) setSessionError(getApiErrorMessage(cause)); });
    return () => controller.abort();
  }, [activeSessionId, reloadKey, section]);

  if (!canReadReports) return <Navigate to={ROUTES.adminDirectPayments} replace />;
  if ((loading && !data && !error && range && !branchesError) || isLoadingBranches) return <ModuleLoader />;

  const sales = data?.sales;
  const previousSales = previous?.sales;
  const salesChange = previousSales?.revenue
    ? Math.round(((sales?.revenue ?? 0) - previousSales.revenue) / previousSales.revenue * 100)
    : null;
  const payments = data?.paymentBreakdown ?? [];
  const availableMethods = [...new Set(payments.map(({ method }) => method.replace(/_pending$/, '')))];
  const methodFilter = availableMethods.includes(paymentMethod) ? paymentMethod : '';
  const visiblePayments = (methodFilter ? payments.filter((item) => item.method.replace(/_pending$/, '') === methodFilter) : payments)
    .slice().sort((first, second) => Number(first.method === 'stripe') - Number(second.method === 'stripe'));
  const showManualPaymentReview = localPayments.yapeEnabled || localPayments.plinEnabled;
  const pendingByMethod = visiblePayments.filter((item) => item.method.endsWith('_pending')).reduce((total, item) => total + item.amount, 0);
  const cashPending = methodFilter ? pendingByMethod : cashSummary?.pending.amount ?? pendingByMethod;
  const collected = visiblePayments
    .filter((item) => !item.method.endsWith('_pending'))
    .reduce((total, item) => total + item.amount, 0);
  const busiest = [...(data?.hourlySales ?? [])].sort((left, right) => right.orders - left.orders)[0];
  const maxHourly = Math.max(1, ...(data?.hourlySales ?? []).map((item) => item.orders));

  const refresh = () => setReloadKey((value) => value + 1);
  const downloadReport = async () => {
    if (!range) return;
    setActionError(null);
    setBusy('export');
    try {
      const blob = await adminApi.exportReports(branchId ?? undefined, range.current);
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `dulceflow-caja-${range.current.from}-${range.current.to}.csv`;
      anchor.click();
      URL.revokeObjectURL(url);
    } catch (actionError) {
      setActionError(getApiErrorMessage(actionError));
    } finally {
      setBusy(null);
    }
  };

  const openSession = async () => {
    if (!branchId) return;
    setActionError(null);
    setBusy('open');
    try {
      await adminApi.openCashSession({ branchId, businessDate: today, openingFloat: Number(openingFloat) });
      setOpeningFloat('0.00');
      refresh();
    } catch (actionError) {
      setActionError(getApiErrorMessage(actionError));
    } finally {
      setBusy(null);
    }
  };

  const addMovement = async () => {
    if (!activeSession || !movementReason.trim()) return;
    setActionError(null);
    setBusy('movement');
    try {
      await adminApi.recordCashMovement(activeSession.id, { type: movementType, amount: Number(movementAmount), reason: movementReason });
      setMovementAmount('');
      setMovementReason('');
      refresh();
    } catch (actionError) {
      setActionError(getApiErrorMessage(actionError));
    } finally {
      setBusy(null);
    }
  };

  const closeSession = async () => {
    if (!activeSession || declaredCash === '') return;
    setActionError(null);
    setBusy('close');
    try {
      await adminApi.closeCashSession(activeSession.id, { declaredCash: Number(declaredCash), notes: closingNotes || undefined });
      setDeclaredCash('');
      setClosingNotes('');
      refresh();
    } catch (actionError) {
      setActionError(getApiErrorMessage(actionError));
    } finally {
      setBusy(null);
    }
  };

  const header = (
    <AdminPageHeader
      className="mb-0"
      eyebrow="Control comercial por local"
      title="Caja y rendimiento"
      icon={Banknote}
      action={
        <>
          <AdminHeaderRefreshButton
            isLoading={loading && Boolean(data) && Boolean(range)}
            disabled={!range || Boolean(branchesError) || Boolean(busy)}
            onClick={refresh}
          />
          <Button
            size="sm"
            variant="outline"
            isLoading={busy === 'export'}
            disabled={!range || !sales || Boolean(branchesError) || Boolean(busy)}
            leftIcon={<Download aria-hidden="true" className="size-4" />}
            onClick={() => void downloadReport()}
            sx={{ minHeight: 48 }}
          >
            Exportar CSV
          </Button>
        </>
      }
      toolbar={
        <AdminReportHeaderFields
          ariaLabel="Sucursal y periodo de caja"
          scope={
            <BranchSelector
              fullWidth
              value={branchId}
              branches={branches}
              onChange={setBranchId}
              allowAll={isSuperAdmin}
              onSelectAll={setGlobalScope}
              isLoading={isLoadingBranches}
              hasError={Boolean(branchesError)}
              disabled={Boolean(busy)}
            />
          }
          period={
            <AdminHeaderSelect
              id="cash-period"
              label="Periodo"
              ariaLabel="Periodo de caja"
              icon={CalendarDays}
              value={period}
              disabled={Boolean(busy)}
              options={(Object.keys(PERIOD_LABELS) as Period[]).map((value) => ({ value, label: PERIOD_LABELS[value] }))}
              onChange={setPeriod}
            />
          }
        >
          {period === 'CUSTOM' && (
            <div className="grid max-w-md gap-3 @min-[350px]:grid-cols-2" data-ui-field-layout="stacked">
              <Input label="Desde" type="date" value={customFrom} max={customTo || today} disabled={Boolean(busy)} onChange={(event) => setCustomFrom(event.target.value)} />
              <Input label="Hasta" type="date" value={customTo} min={customFrom || undefined} max={today} disabled={Boolean(busy)} onChange={(event) => setCustomTo(event.target.value)} />
            </div>
          )}
        </AdminReportHeaderFields>
      }
    />
  );

  if (branchesError) return <div className="grid gap-4">{header}<LoadError message={branchesError} onRetry={() => void reloadBranches()} /></div>;
  if (!range) return <div className="grid gap-4">{header}<p role="status" className="rounded-card border border-line bg-surface p-4 text-sm text-ink-muted">Selecciona dos fechas en orden para consultar el periodo.</p></div>;
  if (error || !data || !sales) return <div className="grid gap-4">{header}<LoadError title="No pudimos abrir la caja" message={error ?? 'El servidor no devolvió el reporte de ventas.'} onRetry={refresh} /></div>;

  const actionDisabled = Boolean(busy) || loading;
  const sessionActionDisabled = actionDisabled || sessionDetail?.revision !== reloadKey || Boolean(sessionError);
  const todayIsInPeriod = range.current.from <= today && today <= range.current.to;
  const closedToday = cashSummary?.recentSessions.some((entry) => entry.branchId === branchId && entry.businessDate === today && entry.status === 'CLOSED');

  return (
    <div className="grid min-w-0 gap-4">
      {header}
      {actionError && (
        <p role="alert" className="rounded-card border border-red-100 bg-red-50 p-4 text-sm text-red-800">{actionError}</p>
      )}
      <ResponsiveSectionNav
        variant="sidebar"
        label="Sección de caja"
        navigationLabel="Secciones de caja y rendimiento"
        value={section}
        groups={CASH_SECTIONS}
        onChange={(value) => { setSection(value as CashSection); setActionError(null); }}
      >
        <div className="@container grid min-w-0 gap-4" aria-busy={loading}>
          {section === 'summary' && (
            <>
              <FormSection title="Resumen de caja" icon={Banknote} density="compact" headingLevel={2}>
                <div className="flex flex-wrap gap-3">
                  <CashMetric icon={Banknote} label="Venta registrada" value={<Amount value={sales.revenue} />} hint={salesChange !== null && (
                    <span className={cn('flex items-center gap-1 font-semibold', salesChange >= 0 ? 'text-brand-700' : 'text-red-700')}>
                      {salesChange >= 0 ? <TrendingUp aria-hidden="true" className="size-4 shrink-0" /> : <TrendingDown aria-hidden="true" className="size-4 shrink-0" />}
                      {Math.abs(salesChange)}% frente al periodo anterior
                    </span>
                  )} />
                  <CashMetric icon={ReceiptText} label="Pedidos vendidos" value={sales.orders} hint={<>Ticket promedio <Amount value={sales.averageTicket} /></>} />
                  <CashMetric icon={CreditCard} label="Cobrado" value={<Amount value={collected} />} hint="Según pagos registrados" />
                  <CashMetric
                    icon={Clock3}
                    label="Pendiente de conciliar"
                    value={<Amount value={cashPending} />}
                    hint={showManualPaymentReview ? 'Efectivo por cobrar o pago manual por validar' : 'Efectivo por cobrar'}
                    attention={cashPending > 0}
                  />
                  {isSuperAdmin && (
                    <CashMetric
                      icon={Banknote}
                      label={`Comisión de plataforma (${Math.round((cashSummary?.platform.rate ?? 0.15) * 100)}%)`}
                      value={<Amount value={data.platform?.accrued ?? 0} />}
                      hint={<>Por liquidar <Amount value={data.platform?.outstanding ?? 0} /></>}
                    />
                  )}
                </div>
              </FormSection>

              <FormSection title="Formas de pago" icon={CreditCard} density="compact" headingLevel={2}>
                <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
                  <div data-ui-field-layout="stacked" className="w-full max-w-60">
                    <Select
                      id="cash-payment-method"
                      label="Método de pago"
                      value={methodFilter}
                      slotProps={{ select: { displayEmpty: true } }}
                      onChange={(event) => setPaymentMethod(event.target.value)}
                    >
                      <SelectOption value="">Todos los métodos</SelectOption>
                      {availableMethods.map((method) => <SelectOption key={method} value={method}>{CASH_METHODS[method] ?? method}</SelectOption>)}
                    </Select>
                  </div>
                  {canManageCash && (
                    <Button component={Link} to={ROUTES.adminDirectPayments} variant="outline" leftIcon={<Smartphone aria-hidden="true" className="size-4" />}>
                      Revisar pagos
                    </Button>
                  )}
                </div>
                {visiblePayments.length === 0 ? (
                  <p className="text-sm text-ink-muted">Sin pagos registrados en el periodo.</p>
                ) : (
                  <ul className="grid gap-2">
                    {visiblePayments.map((item) => (
                      <li key={item.method} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-card bg-surface-muted px-3 py-2.5 text-sm">
                        <span className="flex flex-wrap items-center gap-2 font-semibold">
                          {PAYMENT_LABEL[item.method] ?? item.method}
                          {item.method === 'stripe' && <Badge variant="outline">Histórico</Badge>}
                        </span>
                        <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                          <span className="text-xs text-ink-muted">{item.transactions} {item.transactions === 1 ? 'operación' : 'operaciones'}</span>
                          <strong className={item.method.endsWith('_pending') ? 'text-amber-800' : 'text-ink'}><Amount value={item.amount} /></strong>
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </FormSection>
            </>
          )}

          {section === 'session' && (
            <>
              <FormSection
                title="Jornada de caja"
                description="Gestiona el fondo, los movimientos y el efectivo contado en la sucursal."
                icon={LockKeyhole}
                density="compact"
                headingLevel={2}
              >
                {cashSummary && (
                  <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
                    <Badge variant="brand">{cashSummary.sessions.open} {cashSummary.sessions.open === 1 ? 'caja abierta' : 'cajas abiertas'}</Badge>
                    <span className="text-ink-muted">Diferencia en cierres: <Amount value={cashSummary.sessions.variance} /></span>
                  </div>
                )}
                {!branchId ? (
                  <p className="rounded-field border border-line bg-surface-muted p-3 text-sm text-ink-muted">
                    Selecciona una sucursal para consultar o gestionar su jornada.
                  </p>
                ) : activeSession && detail ? (
                  <>
                    <div className="mb-3 flex flex-wrap items-center gap-2">
                      <Badge variant="success">En curso</Badge>
                      <span className="text-sm text-ink-muted">{activeSession.businessDate}</span>
                    </div>
                    <div className="flex flex-wrap gap-3">
                      <CashMetric icon={Banknote} label="Efectivo esperado" value={<Amount value={detail.reconciliation.expectedCash} />}
                        hint={<>Ventas <Amount value={detail.reconciliation.cashSales} /> · Reembolsos <Amount value={detail.reconciliation.cashRefunds} /></>} />
                      <CashMetric icon={Plus} label="Entradas manuales" value={<Amount value={detail.reconciliation.manualIn} />} />
                      <CashMetric icon={TrendingDown} label="Salidas" value={<Amount value={detail.reconciliation.manualOut} />} />
                      <CashMetric icon={ReceiptText} label="Ajustes" value={<Amount value={detail.reconciliation.adjustments} />} />
                    </div>
                    {sessionError && <LoadError message={sessionError} onRetry={refresh} />}
                  </>
                ) : activeSession ? (
                  sessionError ? <LoadError message={sessionError} onRetry={refresh} /> : <p role="status" className="text-sm text-ink-muted">Cargando la conciliación de la caja abierta…</p>
                ) : closedToday ? (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-field border border-line bg-surface-muted p-3">
                    <p className="text-sm text-ink-muted">La jornada de hoy está cerrada.</p>
                    <Button variant="outline" onClick={() => setSection('history')}>Ver historial de cierres</Button>
                  </div>
                ) : !todayIsInPeriod ? (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-field border border-line bg-surface-muted p-3">
                    <p className="text-sm text-ink-muted">Sin caja abierta en el periodo.</p>
                    <Button variant="outline" onClick={() => setPeriod('TODAY')}>Ver caja de hoy</Button>
                  </div>
                ) : canManageCash ? (
                  <div className="grid gap-3">
                    <p className="text-sm text-ink-muted">Solo puede abrirse una jornada por sucursal y fecha.</p>
                    <div className="flex flex-wrap items-end gap-3" data-ui-field-layout="stacked">
                      <Input className="w-full max-w-56" label="Fondo inicial" type="number" min="0" step="0.01" value={openingFloat} onChange={(event) => setOpeningFloat(event.target.value)} />
                      <Button isLoading={busy === 'open'} disabled={actionDisabled || openingFloat === ''} onClick={() => void openSession()}>
                        Abrir caja de hoy
                      </Button>
                    </div>
                  </div>
                ) : (
                  <p className="text-sm text-ink-muted">Sin caja abierta en el periodo.</p>
                )}
              </FormSection>

              {activeSession && detail && canManageCash && (
                <div className="grid gap-4 @min-[740px]:grid-cols-2" data-ui-field-layout="stacked">
                  <FormSection title="Registrar movimiento" icon={Plus} density="compact" headingLevel={2}>
                    <div className="grid gap-3 @min-[560px]:grid-cols-2">
                      <Select id="cash-movement-type" label="Tipo de movimiento" value={movementType} onChange={(event) => setMovementType(event.target.value as keyof typeof MOVEMENT_LABELS)}>
                        {Object.entries(MOVEMENT_LABELS).map(([value, label]) => <SelectOption key={value} value={value}>{label}</SelectOption>)}
                      </Select>
                      <Input label="Importe del movimiento" type="number" min={movementType === 'ADJUSTMENT' ? undefined : 0.01} step="0.01" value={movementAmount} onChange={(event) => setMovementAmount(event.target.value)} />
                      <Input label="Motivo del movimiento" className="@min-[560px]:col-span-2" maxLength={255} value={movementReason} onChange={(event) => setMovementReason(event.target.value)} />
                    </div>
                    <div className="mt-3 flex justify-end">
                      <Button isLoading={busy === 'movement'} disabled={sessionActionDisabled || !movementAmount || movementReason.trim().length < 3} onClick={() => void addMovement()}>
                        Registrar
                      </Button>
                    </div>
                  </FormSection>
                  <FormSection title="Cerrar jornada" icon={LockKeyhole} density="compact" headingLevel={2}>
                    <div className="grid gap-3">
                      <Input label="Efectivo contado" type="number" min="0" step="0.01" value={declaredCash} onChange={(event) => setDeclaredCash(event.target.value)} />
                      <Input label="Notas del cierre" maxLength={500} value={closingNotes} onChange={(event) => setClosingNotes(event.target.value)} />
                    </div>
                    <div className="mt-3 flex justify-end">
                      <Button variant="outline" isLoading={busy === 'close'} disabled={sessionActionDisabled || !declaredCash} onClick={() => void closeSession()}>
                        Cerrar caja
                      </Button>
                    </div>
                  </FormSection>
                </div>
              )}

              {activeSession && detail && (
                <FormSection title="Movimientos recientes" icon={ReceiptText} density="compact" headingLevel={2}>
                  {detail.movements.length === 0 ? (
                    <p className="text-sm text-ink-muted">Aún no hay movimientos manuales.</p>
                  ) : (
                    <ul className="divide-y divide-line rounded-card border border-line">
                      {detail.movements.slice().reverse().map((movement) => {
                        const outgoing = movement.type === 'EXPENSE' || movement.type === 'CASH_OUT';
                        return (
                          <li key={movement.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-3 py-2.5 text-sm">
                            <div className="min-w-0">
                              <p className="font-semibold">{movement.reason}</p>
                              <p className="text-xs text-ink-muted">{MOVEMENT_LABELS[movement.type as keyof typeof MOVEMENT_LABELS] ?? movement.type}</p>
                            </div>
                            <strong className={outgoing ? 'text-red-700' : 'text-ink'}><Amount value={outgoing ? -Math.abs(movement.amount) : movement.amount} /></strong>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </FormSection>
              )}
            </>
          )}

          {section === 'history' && (
            <FormSection title="Historial de cierres" icon={History} density="compact" headingLevel={2} className="min-w-0">
              {cashSummary && cashSummary.recentSessions.length > 0 ? (
                <Table caption="Jornadas de caja del periodo" className="min-w-[640px]">
                  <Thead>
                    <Tr>
                      <Th>Fecha</Th><Th>Sucursal</Th><Th>Estado</Th>
                      <Th align="right">Esperado</Th><Th align="right">Declarado</Th><Th align="right">Diferencia</Th>
                    </Tr>
                  </Thead>
                  <Tbody>
                    {cashSummary.recentSessions.map((session) => (
                      <Tr key={session.id}>
                        <Td>{session.businessDate}</Td>
                        <Td>{session.branchName ?? `Sucursal ${session.branchId}`}</Td>
                        <Td><Badge variant={session.status === 'OPEN' ? 'brand' : 'neutral'}>{session.status === 'OPEN' ? 'Abierta' : 'Cerrada'}</Badge></Td>
                        <Td align="right">{session.expectedCash === null ? '—' : <Amount value={session.expectedCash} />}</Td>
                        <Td align="right">{session.declaredCash === null ? '—' : <Amount value={session.declaredCash} />}</Td>
                        <Td align="right" className={cn('font-bold', (session.variance ?? 0) !== 0 ? 'text-red-700' : 'text-brand-800')}>
                          {session.variance === null ? '—' : <Amount value={session.variance} />}
                        </Td>
                      </Tr>
                    ))}
                  </Tbody>
                </Table>
              ) : <p className="text-sm text-ink-muted">No hay jornadas de caja en el periodo.</p>}
            </FormSection>
          )}

          {section === 'products' && (
            <>
              <FormSection title="Ranking de productos" icon={BarChart3} density="compact" headingLevel={2}>
                {data.topProducts.length === 0 ? (
                  <p className="text-sm text-ink-muted">Todavía no hay ventas en el periodo.</p>
                ) : (
                  <ol className="grid gap-4">
                    {data.topProducts.slice(0, 8).map((product) => {
                      const maxUnits = data.topProducts[0]?.units || 1;
                      return (
                        <li key={product.name}>
                          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-sm">
                            <span className="font-semibold">{product.name}</span>
                            <span className="text-ink-muted">{product.units} und · <Amount value={product.revenue} /></span>
                          </div>
                          <div className="mt-2 h-2 rounded-pill bg-surface-muted" aria-hidden="true">
                            <div className="h-full rounded-pill bg-brand-600" style={{ width: `${Math.max(4, product.units / maxUnits * 100)}%` }} />
                          </div>
                        </li>
                      );
                    })}
                  </ol>
                )}
              </FormSection>
              <FormSection title="Canales de atención" icon={Store} density="compact" headingLevel={2}>
                {data.channelBreakdown.length === 0 ? <p className="text-sm text-ink-muted">Sin pedidos en el periodo.</p> : (
                  <ul className="grid gap-3 @min-[580px]:grid-cols-3">
                    {data.channelBreakdown.map((item) => (
                      <li key={item.channel} className="flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-card border border-line p-3 text-sm">
                        <div>
                          <p className="font-bold">{CHANNEL_LABEL[item.channel] ?? item.channel}</p>
                          <p className="text-xs text-ink-muted">{item.orders} pedidos</p>
                        </div>
                        <strong><Amount value={item.revenue} /></strong>
                      </li>
                    ))}
                  </ul>
                )}
              </FormSection>
            </>
          )}

          {section === 'demand' && (
            <FormSection title="Demanda por hora" description="Pedidos por hora local durante el periodo seleccionado." icon={Clock3} density="compact" headingLevel={2}>
              {busiest && <Badge variant="brand">Hora fuerte {String(busiest.hour).padStart(2, '0')}:00</Badge>}
              {data.hourlySales.length === 0 ? (
                <p className="text-sm text-ink-muted">Sin pedidos en el periodo.</p>
              ) : (
                <ul className="mt-3 flex min-h-40 items-end gap-2 overflow-x-auto pb-2">
                  {data.hourlySales.map((item) => (
                    <li key={item.hour} className="flex min-w-12 flex-1 flex-col items-center gap-2">
                      <span className="text-sm font-bold">{item.orders}<span className="sr-only"> pedidos</span></span>
                      <span aria-hidden="true" className="w-full rounded-t-field bg-brand-500" style={{ height: `${Math.max(8, item.orders / maxHourly * 100)}px` }} />
                      <span className="text-xs text-ink-muted">{String(item.hour).padStart(2, '0')}:00</span>
                    </li>
                  ))}
                </ul>
              )}
            </FormSection>
          )}
        </div>
      </ResponsiveSectionNav>
    </div>
  );
};

export default CashPage;
