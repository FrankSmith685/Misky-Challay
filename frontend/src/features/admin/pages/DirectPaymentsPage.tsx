import { ListToolbar, ListToolbarSelect } from '@components/ui/ListToolbar';
import { useLiveRefresh } from '@services/realtime';
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { AlertCircle, CalendarDays, CheckCircle2, Clock, FileCheck2, Inbox, Smartphone, Undo2, WalletCards, WifiOff, XCircle } from 'lucide-react';
import { AdminHeaderRefreshButton, AdminHeaderSelect, AdminReportHeaderFields } from '@features/admin/components/AdminHeaderControls';
import { AdminPageHeader } from '@features/admin/components/AdminPageHeader';
import { LoadError } from '@components/common/LoadError';
import { Button } from '@components/ui/Button';
import { Card } from '@components/ui/Card';
import { Badge } from '@components/ui/Badge';
import { FormSection } from '@components/ui/FormSection';
import { Input } from '@components/ui/Input';
import { Modal } from '@components/ui/Modal';
import { ResponsiveSectionNav } from '@components/ui/ResponsiveSectionNav';
import { useConfirm } from '@components/ui/ConfirmDialog';
import toast from '@components/mui/MuiToast';
import { usePermissions } from '@/hooks/usePermissions';
import { PERM } from '@constants/permissions';
import { ROUTES } from '@constants/routes';
import { formatCurrency, formatDate, formatRelative } from '@lib/format';
import { getApiErrorMessage } from '@services/api/client';
import { DirectPaymentCard } from '@features/checkout/components/DirectPaymentCard';
import {
  directPaymentsApi,
  DIRECT_PAYMENT_LABELS,
  PAYMENT_STAGE_LABELS,
  type DirectPaymentDetail,
  type DirectPaymentList,
  type DirectPaymentState,
} from '@features/checkout/directPayments';
import { BranchSelector } from '../components/BranchSelector';
import { useActiveBranch } from '../hooks/useActiveBranch';
import { ORDER_STATUS } from '@features/orders/components/OrderStatusBadge';

const PERIOD_LABELS = {
  all: 'Todo el historial',
  '7': 'Últimos 7 días',
  '30': 'Últimos 30 días',
  custom: 'Periodo personalizado',
};
const PERIOD_OPTIONS = ['all', '7', '30', 'custom'] as const;
type PaymentPeriod = (typeof PERIOD_OPTIONS)[number];

const PAYMENT_SECTIONS = [
  { label: 'Bandeja', items: [
    { value: 'all', label: 'Todos los pagos', icon: Inbox },
    { value: 'REVIEW', icon: FileCheck2 },
    { value: 'OBSERVED', icon: AlertCircle },
    { value: 'REFUND_PENDING', icon: Undo2 },
  ] },
  { label: 'Seguimiento', items: [
    { value: 'AWAITING_PAYMENT', icon: Clock },
    { value: 'CONFIRMED', icon: CheckCircle2 },
    { value: 'REJECTED', icon: XCircle },
    { value: 'EXPIRED', icon: Clock },
    { value: 'REFUNDED', icon: Undo2 },
  ] },
] as const;

const AutomaticPaymentSummary = ({ payment }: { payment: DirectPaymentDetail }) => {
  const method = payment.paymentMethod === 'yape' ? 'Yape' : 'Plin';
  return (
    <Card shadow="e1" role="region" aria-label={`Pago automático de ${method}`} className="grid gap-4 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-label-xs font-extrabold uppercase tracking-[.14em] text-brand-700">Cobro automático</p>
          <h2 className="mt-1 text-lg font-black text-ink">{method} · Culqi</h2>
          <p className="mt-1 text-sm text-ink-muted">Importe cobrado automáticamente</p>
          <p className="mt-0.5 text-3xl font-bold tabular-nums text-ink">{formatCurrency(payment.amount)}</p>
        </div>
        <Badge variant={payment.state === 'CONFIRMED' ? 'success' : payment.state === 'REFUND_PENDING' ? 'warning' : payment.state === 'REFUNDED' ? 'neutral' : 'danger'}>
          {DIRECT_PAYMENT_LABELS[payment.state]}
        </Badge>
      </div>
      <div className="rounded-field border border-brand-100 bg-brand-50 p-3 text-sm leading-6 text-brand-900">
        Culqi confirmó este pago. No requiere código de operación, constancia ni aprobación manual.
      </div>
      <dl className="grid gap-2 border-t border-line pt-4 text-sm sm:grid-cols-2">
        <div><dt className="text-ink-muted">Pedido</dt><dd className="font-semibold text-ink">{payment.orderNumber}</dd></div>
        <div><dt className="text-ink-muted">Registrado</dt><dd className="font-semibold text-ink">{formatDate(payment.createdAt)}</dd></div>
        <div><dt className="text-ink-muted">Origen</dt><dd className="font-semibold text-ink">Culqi · {method}</dd></div>
        <div><dt className="text-ink-muted">Sucursal</dt><dd className="font-semibold text-ink">{payment.branchName ?? `Sucursal ${payment.branchId}`}</dd></div>
      </dl>
    </Card>
  );
};

const limaToday = (): string =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Lima',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());

const shiftDate = (iso: string, days: number): string => {
  const date = new Date(`${iso}T12:00:00-05:00`);
  date.setDate(date.getDate() + days);
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Lima',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
};

const DirectPaymentsPage = () => {
  const [params] = useSearchParams();
  const { can, isSuperAdmin } = usePermissions();
  const confirm = useConfirm();
  const {
    branchId,
    branches,
    setBranchId,
    setGlobalScope,
    isLoadingBranches,
    branchesError,
    reloadBranches,
  } = useActiveBranch({ allowAll: isSuperAdmin });
  const [state, setState] = useState<DirectPaymentState | ''>('');
  const [provider, setProvider] = useState('');
  const [origin, setOrigin] = useState('');
  const [search, setSearch] = useState(params.get('pedido') ?? '');
  const [period, setPeriod] = useState<PaymentPeriod>('all');
  const today = limaToday();
  const [customFrom, setCustomFrom] = useState(() => shiftDate(today, -29));
  const [customTo, setCustomTo] = useState(today);
  const [page, setPage] = useState(1);
  const [data, setData] = useState<DirectPaymentList | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [detail, setDetail] = useState<DirectPaymentDetail | null>(null);
  const [busy, setBusy] = useState(false);
  const [version, setVersion] = useState(0);
  const [refundOpen, setRefundOpen] = useState(false);
  const [recoveryOpen, setRecoveryOpen] = useState(false);
  const [amount, setAmount] = useState('');
  const [reference, setReference] = useState('');
  const [reason, setReason] = useState('');
  const [payerName, setPayerName] = useState('');
  const [paidAt, setPaidAt] = useState('');
  const [formError, setFormError] = useState('');
  const [lastUpdatedAt, setLastUpdatedAt] = useState<string | null>(null);
  const hasDataRef = useRef(false);
  const dateRange = useMemo(() => {
    if (period === '7') return { from: shiftDate(today, -6), to: today };
    if (period === '30') return { from: shiftDate(today, -29), to: today };
    if (period === 'custom') return { from: customFrom, to: customTo };
    return { from: undefined, to: undefined };
  }, [customFrom, customTo, period, today]);
  useEffect(() => { const order = params.get('pedido'); if (order) { setSearch(order); setState(''); setPage(1); setDetail(null); } }, [params]);

  const load = useCallback(
    async (signal?: AbortSignal, background = false) => {
      if (isLoadingBranches || branchesError) return;
      if (background && hasDataRef.current) setRefreshing(true);
      else setLoading(true);
      try {
        const result = await directPaymentsApi.list(
          branchId,
          {
            state: state || undefined,
            provider: provider || undefined,
            origin: origin || undefined,
            search: search || undefined,
            page,
            from: dateRange.from,
            to: dateRange.to,
          },
          signal,
        );
        if (!signal?.aborted) {
          setData(result);
          setLastUpdatedAt(new Date().toISOString());
          hasDataRef.current = true;
          setError('');
        }
      } catch (cause) {
        if (!signal?.aborted) setError(getApiErrorMessage(cause));
      } finally {
        if (!signal?.aborted) { setLoading(false); setRefreshing(false); }
      }
    },
    [branchId, branchesError, dateRange.from, dateRange.to, isLoadingBranches, origin, page, provider, search, state],
  );
  useLiveRefresh(['payments', 'orders'], () => load(undefined, true), { intervalMs: 0 });
  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => void load(controller.signal), 250);
      const poll = window.setInterval(() => {
      if (document.visibilityState === 'visible') void load(controller.signal, true);
    }, 15000);
    return () => {
      controller.abort();
      clearTimeout(timer);
      clearInterval(poll);
    };
  }, [load]);
  useEffect(() => {
    hasDataRef.current = false;
    setData(null);
    setDetail(null);
  }, [branchId]);

  const applyDetail = (result: DirectPaymentDetail) => {
    setDetail(result);
    setVersion((value) => value + 1);
    void load();
  };
  const open = async (id: number) => {
    setBusy(true);
    try {
      setDetail(await directPaymentsApi.detail(id));
      setRefundOpen(false);
      setRecoveryOpen(false);
      setFormError('');
      setVersion((value) => value + 1);
    } catch (cause) {
      toast.error(getApiErrorMessage(cause));
    } finally {
      setBusy(false);
    }
  };
  const review = async (decision: 'APPROVE' | 'OBSERVE' | 'REJECT') => {
    if (!detail) return;
    const approve = decision === 'APPROVE';
    const observe = decision === 'OBSERVE';
    const answer = await confirm({
      title: approve
        ? 'Confirmar movimiento recibido'
        : observe
          ? 'Solicitar corrección'
          : 'Rechazar reporte',
      message: approve
        ? `Verifica en la cuenta real la operación ${detail.claim?.operationCode} por ${formatCurrency(detail.amount)}. ${['CANCELLED', 'REFUNDED'].includes(detail.orderStatus) ? 'El pedido seguirá cancelado y se mostrará la devolución pendiente.' : 'La aprobación confirmará este pago.'}`
        : observe
          ? `El cliente podrá corregir el reporte del mismo pago. ${['CANCELLED', 'REFUNDED'].includes(detail.orderStatus) ? 'El pedido seguirá cancelado.' : 'Se conservará la reserva del pedido.'}`
          : 'Usa esta opción solo si el reporte es inválido. Un pedido pendiente de pago se cancelará y liberará sus reservas; para corregir datos elige Solicitar corrección.',
      confirmLabel: approve
        ? 'Sí, recibimos el importe'
        : observe
          ? 'Solicitar corrección'
          : 'Rechazar reporte',
      tone: decision === 'REJECT' ? 'danger' : 'default',
      reasonLabel: approve ? undefined : 'Motivo visible para el cliente',
      reasonRequired: !approve,
      reasonMinLength: approve ? undefined : 3,
      reasonMaxLength: 255,
    });
    if (!answer.confirmed) return;
    setBusy(true);
    try {
      applyDetail(
        await directPaymentsApi.review(detail.paymentId, decision, answer.reason || undefined),
      );
      toast.success('Revisión registrada');
    } catch (cause) {
      toast.error(getApiErrorMessage(cause));
    } finally {
      setBusy(false);
    }
  };
  const submitRecord = async (event: FormEvent) => {
    event.preventDefault();
    if (!detail) return;
    setFormError('');
    if (!(Number(amount) > 0) || reference.trim().length < 3 || reason.trim().length < 3)
      return setFormError('Completa el importe, la referencia y el motivo.');
    if (recoveryOpen && (!paidAt || payerName.trim().length < 2))
      return setFormError('Completa el nombre y la fecha del pago recibido.');
    const answer = await confirm({
      title: refundOpen
        ? 'Registrar devolución realizada'
        : 'Registrar pago recibido fuera del flujo',
      message: refundOpen
        ? `Confirma que ya devolviste ${formatCurrency(Number(amount))} al cliente por fuera de la web. Esta acción registra la devolución; no transfiere dinero.`
        : 'El pago quedará pendiente de verificación. Si el pedido está cancelado, seguirá cancelado y se coordinará la devolución después de verificar el ingreso.',
      confirmLabel: refundOpen ? 'Ya devolví el dinero' : 'Registrar para verificar',
    });
    if (!answer.confirmed) return;
    setBusy(true);
    try {
      const result = refundOpen
        ? await directPaymentsApi.refund(
            detail.paymentId,
            Number(amount),
            reference.trim(),
            reason.trim(),
          )
        : await directPaymentsApi.recoveryReport(detail.paymentId, {
            amount: Number(amount),
            operationCode: reference.trim(),
            reason: reason.trim(),
            payerName: payerName.trim(),
            paidAt: new Date(`${paidAt}:00-05:00`).toISOString(),
          });
      applyDetail(result);
      setRefundOpen(false);
      setRecoveryOpen(false);
      toast.success('Registro guardado');
    } catch (cause) {
      setFormError(getApiErrorMessage(cause));
    } finally {
      setBusy(false);
    }
  };
  const openRecord = (refund: boolean) => {
    if (!detail) return;
    setRefundOpen(refund);
    setRecoveryOpen(!refund);
    setAmount(String(refund ? detail.refundableAmount : detail.amount));
    setReference('');
    setReason('');
    setPayerName(detail.contactName ?? '');
    setPaidAt('');
    setFormError('');
  };
  const selectedSection = state ? DIRECT_PAYMENT_LABELS[state] : 'Todos los pagos';
  const sections = PAYMENT_SECTIONS.map(({ label, items }) => ({
    label,
    items: items.map((item) => {
      if (item.value === 'all') return item;
      const count = data?.counts[item.value] ?? 0;
      return {
        ...item,
        label: DIRECT_PAYMENT_LABELS[item.value],
        status: count > 0 ? {
          label: `${count} · ${formatCurrency(data?.amounts[item.value] ?? 0)}`,
          variant: 'brand' as const,
        } : undefined,
      };
    }),
  }));
  const header = (
    <AdminPageHeader
      className="mb-0"
      eyebrow="Cobros directos"
      title="Yape y Plin"
      icon={Smartphone}
      action={
        <>
          <AdminHeaderRefreshButton
            isLoading={loading || refreshing}
            disabled={isLoadingBranches || Boolean(branchesError)}
            onClick={() => void load(undefined, true)}
          />
          {isSuperAdmin && (
            <Button component={Link} to={`${ROUTES.adminBusiness}?tab=payments`} variant="outline" size="sm" sx={{ minHeight: 48 }}>
              Configurar cuentas
            </Button>
          )}
        </>
      }
      toolbar={
        <AdminReportHeaderFields
          ariaLabel="Sucursal y periodo de cobros"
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
            />
          }
          period={
            <AdminHeaderSelect
              id="direct-payments-period"
              label="Periodo"
              ariaLabel="Periodo de pagos"
              icon={CalendarDays}
              value={period}
              options={PERIOD_OPTIONS.map((value) => ({ value, label: PERIOD_LABELS[value] }))}
              onChange={(next) => { setPeriod(next); setPage(1); }}
            />
          }
        >
          {period === 'custom' && (
            <div className="grid max-w-md gap-3 @min-[350px]:grid-cols-2" data-ui-field-layout="stacked">
              <Input label="Desde" type="date" value={customFrom} max={customTo} onChange={(event) => { setCustomFrom(event.target.value); setPage(1); }} />
              <Input label="Hasta" type="date" value={customTo} min={customFrom} max={today} onChange={(event) => { setCustomTo(event.target.value); setPage(1); }} />
            </div>
          )}
        </AdminReportHeaderFields>
      }
    />
  );
  if (branchesError)
    return (
      <div className="grid gap-4">
        {header}
        <LoadError message={branchesError} onRetry={() => void reloadBranches()} />
      </div>
    );
  return (
    <div className="grid min-w-0 gap-4">
      {header}
      <ResponsiveSectionNav
        variant="sidebar"
        label="Estado del pago"
        navigationLabel="Estados de pagos directos"
        value={state || 'all'}
        groups={sections}
        showStatusInOptions
        onChange={(value) => { setState(value === 'all' ? '' : value as DirectPaymentState); setPage(1); }}
      >
        <div className="@container grid min-w-0 gap-4">
          <FormSection title={selectedSection} icon={Inbox} density="compact" headingLevel={2}>
            <ListToolbar
              className="rounded-none border-0 bg-transparent p-0 shadow-none sm:p-0"
              ariaLabel="Buscar y filtrar pagos directos"
              search={{ label: 'Buscar pedido o cliente', placeholder: 'Pedido, nombre o referencia', value: search, onChange: (value) => { setSearch(value.slice(0, 80)); setPage(1); }, wrapPlaceholder: true }}
              results={data ? (
                <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
                  <span>{data.total} {data.total === 1 ? 'pago' : 'pagos'} · <span className="whitespace-nowrap tabular-nums">{formatCurrency(data.summary.totalAmount)}</span></span>
                  {data.summary.overdueCount > 0 && (
                    <span className="text-xs text-amber-800">{data.summary.overdueCount} {data.summary.overdueCount === 1 ? 'demorado' : 'demorados'} · <span className="whitespace-nowrap tabular-nums">{formatCurrency(data.summary.overdueAmount)}</span></span>
                  )}
                  {(loading || refreshing) && <span className="text-xs text-ink-muted">Actualizando…</span>}
                </div>
              ) : loading || isLoadingBranches ? 'Cargando pagos…' : undefined}
              onReset={search || state || provider || origin || period !== 'all'
                ? () => { setSearch(''); setState(''); setProvider(''); setOrigin(''); setPeriod('all'); setPage(1); }
                : undefined}
            >
              <ListToolbarSelect
                className="flex-[1_1_7.75rem]"
                label="Método"
                ariaLabel="Método de pago"
                value={provider}
                onChange={(value) => { setProvider(value); setPage(1); }}
                options={[{ value: '', label: 'Todos' }, { value: 'yape', label: 'Yape' }, { value: 'plin', label: 'Plin' }]}
              />
              <ListToolbarSelect
                className="flex-[1_1_7.75rem] @max-[360px]:flex-[1_1_100%]"
                label="Origen"
                ariaLabel="Origen del pago"
                value={origin}
                onChange={(value) => { setOrigin(value); setPage(1); }}
                options={[{ value: '', label: 'Todos' }, { value: 'MANUAL', label: 'Transferencia' }, { value: 'AUTOMATIC', label: 'Culqi' }]}
              />
            </ListToolbar>
            {error && (
              <div className="mt-4">
                {data ? (
                  <div role="status" className="flex flex-wrap items-center gap-3 rounded-card border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
                    <WifiOff aria-hidden="true" className="size-4 shrink-0" />
                    <span className="min-w-0 flex-1">No pudimos actualizar la cola. Mostramos la última consulta disponible.</span>
                    <Button size="sm" variant="outline" onClick={() => void load()}>Reintentar</Button>
                  </div>
                ) : <LoadError message={error} onRetry={() => void load()} />}
              </div>
            )}
            <div className="mt-4 overflow-hidden rounded-card border border-line bg-surface" aria-busy={loading || refreshing || isLoadingBranches}>
              {!data ? (
                <p className="p-4 text-sm text-ink-muted">
                  {loading || isLoadingBranches ? 'Cargando pagos…' : 'No hay pagos con estos filtros.'}
                </p>
              ) : data.items.length === 0 ? (
                <div className="flex items-center gap-3 p-4 text-sm text-ink-muted">
                  <CheckCircle2 aria-hidden="true" className="size-5 shrink-0 text-brand-700" />
                  No hay pagos con estos filtros.
                </div>
              ) : (
                <div className="divide-y divide-line">
                  {data.items.map((row) => {
                    const method = (row.paymentMethod ?? row.provider) === 'yape' ? 'Yape' : 'Plin';
                    return (
                      <article key={row.paymentId} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 p-3 @min-[520px]:grid-cols-[minmax(0,1fr)_auto_auto] @min-[520px]:gap-4 @min-[520px]:p-4">
                        <div className="col-span-2 min-w-0 @min-[520px]:col-span-1">
                          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                            <p className="font-bold text-ink">{row.orderNumber}</p>
                            <Badge variant={row.automatic ? 'success' : 'brand'}>{row.automatic ? `${method} · Culqi automático` : method}</Badge>
                            {row.hasEvidence && <Badge variant="outline"><FileCheck2 aria-hidden="true" className="size-3" /> Constancia</Badge>}
                          </div>
                          <p className="mt-1 text-sm text-ink-muted">{row.contactName} · {PAYMENT_STAGE_LABELS[row.stage]}</p>
                          <p className="mt-1 text-xs font-semibold text-ink">{row.branchName ?? `Sucursal ${row.branchId}`}</p>
                          <p className="mt-1 text-xs text-ink-muted">
                            {row.claim
                              ? `Operación ${row.claim.operationCode} · ${formatDate(row.claim.submittedAt)}`
                              : `Creado ${formatDate(row.createdAt)}`}
                          </p>
                          {row.overdue && (
                            <p className="mt-1 flex items-center gap-1 text-xs font-bold text-amber-800">
                              <AlertCircle aria-hidden="true" className="size-3.5 shrink-0" />
                              Revisión demorada
                            </p>
                          )}
                          {row.claim && row.reviewAgeMinutes > 0 && !row.overdue && (
                            <p className="mt-1 text-xs text-ink-muted">Reportado {formatRelative(row.claim.submittedAt)}</p>
                          )}
                        </div>
                        <div className="@min-[520px]:text-right">
                          <p className="font-extrabold whitespace-nowrap text-ink tabular-nums">{formatCurrency(row.amount)}</p>
                          <Badge variant={row.state === 'CONFIRMED' ? 'success' : row.overdue ? 'warning' : 'neutral'} className="mt-1">
                            {DIRECT_PAYMENT_LABELS[row.state]}
                          </Badge>
                          {row.claim && row.claim.declaredAmount !== row.amount && (
                            <p className="mt-1 text-xs text-red-700">Reportado: <span className="whitespace-nowrap">{formatCurrency(row.claim.declaredAmount)}</span></p>
                          )}
                        </div>
                        <Button size="sm" variant="outline" disabled={busy} onClick={() => void open(row.paymentId)} sx={{ minHeight: 44 }}>
                          Ver pago
                        </Button>
                      </article>
                    );
                  })}
                </div>
              )}
              {data && data.total > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line p-3">
                  <p className="text-xs text-ink-muted">Página {page} de {Math.ceil(data.total / data.pageSize)}</p>
                  <div className="flex gap-2">
                    <Button size="sm" variant="ghost" disabled={page <= 1 || loading} onClick={() => setPage((value) => value - 1)}>
                      Anterior
                    </Button>
                    <Button size="sm" variant="ghost" disabled={page * data.pageSize >= data.total || loading} onClick={() => setPage((value) => value + 1)}>
                      Siguiente
                    </Button>
                  </div>
                </div>
              )}
            </div>
            <div className="mt-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-xs leading-5 text-ink-muted">
              <p>Confirma cada transferencia en la cuenta del negocio antes de aprobarla.</p>
              {lastUpdatedAt && <p>Última consulta: {formatDate(lastUpdatedAt)}</p>}
            </div>
          </FormSection>
          {data && (
            <FormSection title="Comisión del periodo" icon={WalletCards} density="compact" headingLevel={2}>
              <dl className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,9rem),1fr))] gap-3 text-sm">
                <div>
                  <dt className="text-ink-muted">Registrada ({Math.round(data.summary.platformRate * 100)}%)</dt>
                  <dd className="mt-1 font-extrabold whitespace-nowrap tabular-nums">{formatCurrency(data.summary.platformAccrued)}</dd>
                </div>
                <div>
                  <dt className="text-ink-muted">Por liquidar</dt>
                  <dd className="mt-1 font-extrabold whitespace-nowrap tabular-nums">{formatCurrency(data.summary.platformOutstanding)}</dd>
                </div>
                <div>
                  <dt className="text-ink-muted">Transferido</dt>
                  <dd className="mt-1 font-extrabold whitespace-nowrap tabular-nums">{formatCurrency(data.summary.platformSettled)}</dd>
                </div>
              </dl>
            </FormSection>
          )}
        </div>
      </ResponsiveSectionNav>
      <Modal
        isOpen={Boolean(detail)}
        onClose={() => {
          if (!busy) setDetail(null);
        }}
        title={detail ? `Pago · ${detail.orderNumber}` : 'Pago directo'}
        description={
          detail
            ? `Pedido: ${ORDER_STATUS[detail.orderStatus]?.label ?? detail.orderStatus} · ${detail.contactName ?? ''} · ${detail.contactPhone ?? ''}`
            : undefined
        }
        icon={Smartphone}
        maxWidth="md"
        disableBackdropClose
      >
        {detail && (
          <div className="grid gap-4" data-ui-field-layout="stacked">
            {detail.automatic ? (
              <AutomaticPaymentSummary payment={detail} />
            ) : (
              <DirectPaymentCard
                key={`${detail.paymentId}-${version}`}
                paymentId={detail.paymentId}
                initial={detail}
                readOnly
                onUpdate={setDetail}
              />
            )}
            <FormSection title="Importe y comisión" icon={WalletCards} density="compact" headingLevel={2}>
              <dl className="grid gap-3 text-sm sm:grid-cols-3">
                <div>
                  <dt className="text-ink-muted">Importe del pago</dt>
                  <dd className="mt-1 font-extrabold tabular-nums">{formatCurrency(detail.amount)}</dd>
                </div>
                <div>
                  <dt className="text-ink-muted">{detail.stage === 'FULL' ? 'Comisión de plataforma' : 'Comisión acumulada del pedido'} ({Math.round(detail.platformCommission.rate * 100)}%)</dt>
                  <dd className="mt-1 font-extrabold tabular-nums">{detail.platformCommission.amount == null ? 'Se registra al confirmar' : formatCurrency(detail.platformCommission.amount)}</dd>
                </div>
                <div>
                  <dt className="text-ink-muted">{detail.stage === 'FULL' ? 'Neto para la sucursal' : 'Saldo tras comisión'}</dt>
                  <dd className="mt-1 font-extrabold tabular-nums">{detail.platformCommission.amount == null ? 'Pendiente' : formatCurrency(Math.max(0, detail.amount - detail.platformCommission.amount))}</dd>
                </div>
              </dl>
              <p className="mt-3 text-xs text-ink-muted">{detail.branchName ?? `Sucursal ${detail.branchId}`} · La comisión se calcula con la liquidación real del pedido después de confirmar el ingreso.</p>
            </FormSection>
            {!detail.automatic && detail.claim && ['REVIEW', 'OBSERVED'].includes(detail.state) && (
              <FormSection title="Checklist de verificación" icon={FileCheck2} density="compact" headingLevel={2}>
                <ul className="grid gap-2 text-sm text-ink-muted sm:grid-cols-2">
                  <li><strong className="text-ink">Importe:</strong> {formatCurrency(detail.claim.declaredAmount)} declarado · {formatCurrency(detail.amount)} esperado</li>
                  <li><strong className="text-ink">Operación:</strong> {detail.claim.operationCode}</li>
                  <li><strong className="text-ink">Pagador:</strong> {detail.claim.payerName ?? detail.contactName ?? 'No indicado'}</li>
                  <li><strong className="text-ink">Constancia:</strong> {detail.hasEvidence ? 'Disponible para revisar' : 'No adjunta'}</li>
                  <li className="sm:col-span-2"><strong className="text-ink">Cuenta receptora:</strong> {detail.recipient.recipient} · {detail.recipient.phone}</li>
                </ul>
              </FormSection>
            )}
            {!detail.automatic && can(PERM.PAYMENT_VERIFY) && ['REVIEW', 'OBSERVED'].includes(detail.state) && (
              <div className="grid gap-2 sm:grid-cols-3">
                <Button disabled={busy} variant="outline" onClick={() => void review('OBSERVE')}>
                  Solicitar corrección
                </Button>
                <Button disabled={busy} variant="outline" onClick={() => void review('REJECT')}>
                  Rechazar reporte
                </Button>
                <Button isLoading={busy} onClick={() => void review('APPROVE')}>
                  Confirmar ingreso
                </Button>
              </div>
            )}
            <div className="flex flex-wrap gap-2">
              {!detail.automatic && can(PERM.PAYMENT_REFUND) && detail.refundableAmount > 0 && (
                <Button variant="outline" disabled={busy} onClick={() => openRecord(true)}>
                  Registrar devolución
                </Button>
              )}
              {!detail.automatic && can(PERM.PAYMENT_VERIFY) && ['EXPIRED', 'REJECTED'].includes(detail.state) && (
                <Button variant="outline" disabled={busy} onClick={() => openRecord(false)}>
                  Registrar pago tardío recibido
                </Button>
              )}
              {can(PERM.ORDER_READ) && (
                <Button
                  component={Link}
                  to={`${ROUTES.adminOrders}?pedido=${encodeURIComponent(detail.orderNumber)}`}
                  variant="ghost"
                >
                  Ver pedido
                </Button>
              )}
            </div>
            {(refundOpen || recoveryOpen) && (
              <form
                onSubmit={submitRecord}
                className="grid gap-3 rounded-card border border-line bg-surface-muted/50 p-4"
              >
                <h3 className="text-sm font-bold text-ink">
                  {refundOpen
                    ? 'Devolución ya realizada al cliente'
                    : 'Transferencia recibida fuera del plazo'}
                </h3>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Input
                    label="Importe"
                    type="number"
                    min="0.01"
                    step="0.01"
                    max={refundOpen ? detail.refundableAmount : undefined}
                    value={amount}
                    onChange={(event) => setAmount(event.target.value)}
                    required
                  />
                  <Input
                    label="Referencia de la operación"
                    maxLength={refundOpen ? 120 : 24}
                    value={reference}
                    onChange={(event) => setReference(event.target.value)}
                    required
                  />
                  {recoveryOpen && (
                    <>
                      <Input
                        label="Nombre de quien pagó"
                        value={payerName}
                        maxLength={120}
                        onChange={(event) => setPayerName(event.target.value)}
                        required
                      />
                      <Input
                        label="Fecha y hora del pago (Perú)"
                        type="datetime-local"
                        value={paidAt}
                        onChange={(event) => setPaidAt(event.target.value)}
                        required
                      />
                    </>
                  )}
                </div>
                <Input
                  label="Motivo del registro"
                  maxLength={255}
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
                  required
                />
                {formError && (
                  <p role="alert" className="text-xs text-red-700">
                    {formError}
                  </p>
                )}
                <div className="flex flex-wrap justify-end gap-2">
                  <Button
                    variant="ghost"
                    type="button"
                    onClick={() => {
                      setRefundOpen(false);
                      setRecoveryOpen(false);
                    }}
                  >
                    Cerrar formulario
                  </Button>
                  <Button isLoading={busy} type="submit">
                    {refundOpen ? 'Registrar devolución realizada' : 'Registrar para verificar'}
                  </Button>
                </div>
              </form>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
};
export default DirectPaymentsPage;
