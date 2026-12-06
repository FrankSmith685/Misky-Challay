import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CalendarDays, CheckCircle2, CreditCard, Download, FileText, RefreshCw, ShieldCheck, WalletCards } from 'lucide-react';
import toast from '@components/mui/MuiToast';
import { Button } from '@components/ui/Button';
import { Card } from '@components/ui/Card';
import { Checkbox } from '@components/ui/Checkbox';
import { Modal } from '@components/ui/Modal';
import { formatCurrency } from '@lib/format';
import { getApiErrorMessage } from '@services/api/client';
import { platformBillingApi, type CommissionMovement, type MonthlyBillingOverview, type MonthlyStatement, type MonthlyStatementDetail } from '../platformBilling.service';

const field = 'mt-1 block min-h-11 w-full rounded-lg border border-line bg-white px-3 py-2 text-sm text-ink focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-100';
const periodLabel = (period: string) => new Intl.DateTimeFormat('es-PE', { month: 'long', year: 'numeric', timeZone: 'America/Lima' }).format(new Date(`${period}-15T12:00:00-05:00`));
const dateLabel = (date: string) => new Intl.DateTimeFormat('es-PE', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'America/Lima' }).format(new Date(date));
const methods: Record<string, string> = { YAPE: 'Yape', PLIN: 'Plin', CARD: 'Tarjeta', CASH: 'Efectivo', BANK_TRANSFER: 'Transferencia bancaria', TRANSFER: 'Transferencia previa', WALLET: 'Billetera', STRIPE: 'Tarjeta', MERCADOPAGO: 'Mercado Pago', CREDIT_CARD: 'Tarjeta de crédito', DEBIT_CARD: 'Tarjeta de débito' };
const statusLabel = (statement: MonthlyStatement) => statement.status === 'PAID' ? 'Pagada' : statement.status === 'CREDITED' ? 'Sin saldo por pagar' : statement.paymentPending ? 'Confirmando cargo' : statement.isOverdue ? 'Vencida' : 'Pendiente';
const csvCell = (value: string | number) => `"${(typeof value === 'string' && /^[=+\-@\t\r]/.test(value) ? `'${value}` : String(value)).replace(/"/g, '""')}"`;
const downloadCsv = (period: string, movements: CommissionMovement[]) => {
  const rows: Array<Array<string | number>> = [['Pedido', 'Fecha del movimiento (Lima)', 'Concepto', 'Método', 'Base productos (PEN)', 'Tasa', 'Comisión o crédito (PEN)'], ...movements.map((entry) => [
    entry.orderNumber, new Date(entry.occurredAt).toLocaleString('es-PE', { timeZone: 'America/Lima' }), entry.description,
    methods[entry.method] ?? entry.method, Number(entry.baseAmount).toFixed(2), `${Number(entry.rate) * 100}%`, Number(entry.commissionAmount).toFixed(2),
  ])];
  const url = URL.createObjectURL(new Blob(['\uFEFF', rows.map((row) => row.map(csvCell).join(';')).join('\r\n')], { type: 'text/csv;charset=utf-8;' }));
  const anchor = document.createElement('a'); anchor.href = url; anchor.download = `liquidacion-${period}.csv`; anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

const Movements = ({ rows }: { rows: CommissionMovement[] }) => rows.length ? <div className="divide-y divide-line">{rows.map((entry) => <article key={entry.id} className="grid min-w-0 gap-2 py-3 sm:grid-cols-[1fr_auto]">
  <div className="min-w-0"><p className="break-words text-sm font-bold text-ink">{entry.orderNumber}</p><p className="mt-1 break-words text-xs text-ink-muted">{entry.description}</p><p className="mt-1 text-xs text-ink-muted">{dateLabel(entry.occurredAt)} · {methods[entry.method] ?? entry.method} · {(Number(entry.rate) * 100).toFixed(2).replace(/\.00$/, '')} %</p></div>
  <div className="flex justify-between gap-3 text-sm sm:block sm:text-right"><span className="text-xs text-ink-muted">Base: {formatCurrency(Number(entry.baseAmount))}</span><p className="font-bold tabular-nums text-brand-800">{formatCurrency(Number(entry.commissionAmount))}</p></div>
</article>)}</div> : <p className="py-5 text-sm text-ink-muted">No hay movimientos en este período.</p>;

export const MonthlyCommissionManager = ({ onRefresh }: { onRefresh: () => Promise<void> }) => {
  const [data, setData] = useState<MonthlyBillingOverview | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [params, setParams] = useSearchParams();
  const [detail, setDetail] = useState<MonthlyStatementDetail | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const [manual, setManual] = useState<MonthlyStatement | null>(null);
  const [method, setMethod] = useState('BANK_TRANSFER');
  const [reference, setReference] = useState('');
  const [notes, setNotes] = useState('');
  const [verified, setVerified] = useState(false);
  const [cardOpen, setCardOpen] = useState(false);
  const [email, setEmail] = useState('');
  const [consent, setConsent] = useState(false);
  const [modalError, setModalError] = useState('');
  const [stateFilter, setStateFilter] = useState('ALL');
  const sequence = useRef(0);
  const handledSession = useRef('');
  const handledStatement = useRef(0);
  const load = useCallback(async () => {
    const request = ++sequence.current;
    try { const result = await platformBillingApi.overview(); if (request === sequence.current) { setData(result); setError(''); } }
    catch (cause) { if (request === sequence.current) setError(getApiErrorMessage(cause)); }
  }, []);
  useEffect(() => { const counter = sequence; void load(); return () => { counter.current++; }; }, [load]);

  const perform = async (name: string, action: () => Promise<unknown>, message?: string) => {
    if (busy) return;
    setBusy(name); setError(''); setModalError('');
    try { await action(); await load(); await onRefresh(); if (message) toast.success(message); }
    catch (cause) { const message = getApiErrorMessage(cause); setError(message); setModalError(message); }
    finally { setBusy(''); }
  };
  const openDetail = useCallback(async (id: number) => {
    setDetail(null); setDetailOpen(true); setModalError('');
    try { setDetail(await platformBillingApi.detail(id)); }
    catch (cause) { setModalError(getApiErrorMessage(cause)); }
  }, []);
  useEffect(() => {
    const id = Number(params.get('liquidacion'));
    if (id > 0 && handledStatement.current !== id) { handledStatement.current = id; void openDetail(id); }
  }, [params, openDetail]);
  useEffect(() => {
    const session = params.get('session_id');
    if (params.get('billing') !== 'success' || !session || handledSession.current === session) return;
    handledSession.current = session;
    void platformBillingApi.complete(session).then((result) => { setData(result); toast.success('Tarjeta vinculada. El cobro mensual está autorizado.'); })
      .catch((cause) => setError(getApiErrorMessage(cause))).finally(() => {
        setParams((current) => { const next = new URLSearchParams(current); next.delete('session_id'); next.delete('billing'); return next; }, { replace: true });
      });
  }, [params, setParams]);

  const methodTotals = useMemo(() => {
    const totals = new Map<string, number>();
    for (const movement of data?.draft.movements ?? []) if (movement.kind === 'PAYMENT' || movement.kind === 'REFUND') totals.set(methods[movement.method] ?? movement.method, (totals.get(methods[movement.method] ?? movement.method) ?? 0) + Number(movement.baseAmount));
    return [...totals];
  }, [data]);
  const statements = data?.statements.filter((statement) => stateFilter === 'ALL' || (stateFilter === 'PENDING' ? statement.status === 'ISSUED' : statement.status !== 'ISSUED')) ?? [];
  const outstanding = data?.statements.filter((statement) => statement.status === 'ISSUED').reduce((sum, statement) => sum + Number(statement.amountDue), 0) ?? 0;
  const canClose = Boolean(data?.initialized && data.hasClosablePeriods);

  if (!data) return <Card className="p-5" aria-busy={!error}><p className="text-sm text-ink-muted">{error || 'Cargando liquidaciones mensuales…'}</p>{error && <Button className="mt-3" variant="outline" onClick={() => void load()}>Reintentar</Button>}</Card>;

  return <section className="min-w-0 space-y-5" aria-label="Liquidaciones mensuales de plataforma">
    <Card className="border-brand-200 bg-gradient-to-br from-brand-50 via-white to-white p-4 sm:p-6">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="flex min-w-0 gap-3"><span className="grid size-11 shrink-0 place-items-center rounded-xl bg-white text-brand-700 shadow-sm"><CalendarDays className="size-5" /></span><div className="min-w-0"><p className="text-label font-black uppercase tracking-widest text-brand-700">Comisión de plataforma</p><h2 className="mt-1 text-xl font-black text-ink">Un solo pago cada mes</h2><p className="mt-2 max-w-2xl text-sm leading-6 text-ink-muted">Se acumula el {(data.rate * 100).toFixed(2).replace(/\.00$/, '')} % de los productos cobrados por Yape, Plin, tarjeta y efectivo. Descuentos y devoluciones reducen la base; el delivery queda fuera.</p></div></div>
        <Button variant="outline" size="sm" leftIcon={<RefreshCw className="size-4" />} isLoading={busy === 'refresh'} disabled={Boolean(busy)} onClick={() => void perform('refresh', load)}>Actualizar</Button>
      </div>
      <div className="mt-5 grid gap-3 border-t border-brand-100 pt-4 text-xs leading-5 sm:grid-cols-3"><p><strong className="block text-ink">1. Se acumula</strong>Anticipos y saldos cuentan en el mes de cada cobro confirmado.</p><p><strong className="block text-ink">2. Se cierra el mes</strong>Recibes una liquidación con el detalle y los créditos aplicados.</p><p><strong className="block text-ink">3. Se paga una vez</strong>Vencimiento el día {data.billingDay}. Cargo a tarjeta o pago manual verificado.</p></div>
    </Card>
    {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900">{error}</p>}
    {!data.initialized && <Card className="p-5"><h3 className="font-black text-ink">Prepara tu historial mensual</h3><p className="mt-2 text-sm leading-6 text-ink-muted">Se recuperan los cobros, devoluciones y transferencias ya registradas. Los importes pagados se descuentan para evitar cobrarlos nuevamente.</p><Button className="mt-4" disabled={Boolean(busy)} isLoading={busy === 'initialize'} onClick={() => void perform('initialize', platformBillingApi.initialize, 'Historial mensual preparado')}>Preparar liquidaciones</Button></Card>}
    <div className="grid gap-3 md:grid-cols-3">
      <Card className="min-w-0 border-brand-700 bg-brand-800 p-5 text-white"><p className="text-xs font-bold text-white/80">Acumulado de {periodLabel(data.draft.period)}</p><p className="mt-2 break-words text-3xl font-black tabular-nums">{formatCurrency(Number(data.draft.amountDue))}</p><p className="mt-2 text-xs leading-5 text-white/80">Estimación del mes abierto. Se confirma al cerrar el período.</p></Card>
      <Card className="min-w-0 p-5"><p className="text-xs font-bold text-ink-muted">Liquidaciones pendientes de pago</p><p className="mt-2 text-3xl font-black tabular-nums text-ink">{formatCurrency(outstanding)}</p><p className="mt-2 text-xs leading-5 text-ink-muted">{data.statements.filter((statement) => statement.status === 'ISSUED').length} períodos emitidos con saldo pendiente.</p></Card>
      <Card className="min-w-0 p-5"><p className="text-xs font-bold text-ink-muted">Crédito disponible</p><p className="mt-2 text-3xl font-black tabular-nums text-brand-800">{formatCurrency(Number(data.creditBalance))}</p><p className="mt-2 text-xs leading-5 text-ink-muted">Se aplica automáticamente a los siguientes cierres.</p></Card>
    </div>
    <div className="grid min-w-0 items-start gap-5 xl:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
      <Card className="min-w-0 p-4 sm:p-5"><div className="flex items-start justify-between gap-3"><div><p className="text-xs font-bold uppercase tracking-wide text-brand-700">Mes abierto</p><h3 className="mt-1 font-black capitalize text-ink">{periodLabel(data.draft.period)}</h3></div><span className="rounded-full bg-brand-50 px-3 py-1 text-xs font-bold text-brand-800">En curso</span></div>
        <dl className="mt-4 space-y-3 text-sm">{methodTotals.map(([method, amount]) => <div key={method} className="flex justify-between gap-3"><dt className="text-ink-muted">{method}</dt><dd className="font-bold tabular-nums text-ink">{formatCurrency(amount)}</dd></div>)}<div className="flex justify-between gap-3 border-t border-line pt-3"><dt>Base neta de productos</dt><dd className="font-bold tabular-nums">{formatCurrency(Number(data.draft.baseAmount))}</dd></div><div className="flex justify-between gap-3"><dt>Comisión acumulada</dt><dd className="font-bold tabular-nums">{formatCurrency(Number(data.draft.commissionAmount))}</dd></div>{Number(data.draft.previousPayments) > 0 && <div className="flex justify-between gap-3"><dt>Transferencias anteriores</dt><dd>− {formatCurrency(Number(data.draft.previousPayments))}</dd></div>}{Number(data.draft.creditApplied) > 0 && <div className="flex justify-between gap-3"><dt>Crédito estimado a aplicar</dt><dd>− {formatCurrency(Number(data.draft.creditApplied))}</dd></div>}</dl>
        <details className="mt-4 border-t border-line pt-3"><summary className="cursor-pointer text-sm font-bold text-brand-800">Ver movimientos del mes ({data.draft.movements.length})</summary><Movements rows={data.draft.movements} /><Button size="sm" variant="outline" leftIcon={<Download className="size-4" />} onClick={() => downloadCsv(data.draft.period, data.draft.movements)}>Descargar detalle</Button></details>
      </Card>
      <Card className="min-w-0 p-4 sm:p-5"><div className="flex items-start gap-3"><span className="grid size-10 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-700"><CreditCard className="size-5" /></span><div><h3 className="font-black text-ink">Cómo paga la empresa</h3><p className="mt-1 text-xs leading-5 text-ink-muted">El pago cubre la comisión total del mes, cualquiera que haya sido el medio de pago de tus clientes.</p></div></div>
        <div className="mt-4 rounded-xl border border-line bg-surface-muted p-4"><p className="flex items-center gap-2 text-sm font-bold text-ink"><ShieldCheck className="size-4 text-brand-700" />{data.account.autoChargeEnabled ? 'Cargo automático autorizado' : 'Pago manual verificado'}</p>{data.account.cardLast4 && <p className="mt-2 text-sm text-ink">{data.account.cardBrand} ···· {data.account.cardLast4}</p>}<p className="mt-2 text-xs leading-5 text-ink-muted">{data.account.autoChargeEnabled ? `Cargo el día ${data.billingDay} a las 9:00 a. m. de Lima, desde ${periodLabel(data.account.autoChargeFromPeriod!)}. Los períodos anteriores se pagan manualmente.` : 'Transfiere el importe de la liquidación y registra la referencia después de verificar el ingreso en la cuenta receptora.'}</p></div>
        {!data.provider.configured && <p className="mt-3 text-xs leading-5 text-ink-muted">Cuenta receptora pendiente de configurar. La vinculación de tarjeta estará disponible cuando se configure la pasarela de la plataforma.</p>}
        {data.provider.mode === 'test' && <p role="status" className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">Modo de prueba: los cargos de tarjeta no mueven dinero real.</p>}
        {data.provider.configured && <div className="mt-4 flex flex-wrap gap-2"><Button size="sm" variant="outline" disabled={Boolean(busy)} onClick={() => { setEmail(data.account.email ?? ''); setConsent(false); setModalError(''); setCardOpen(true); }}>{data.account.cardLast4 ? 'Cambiar o autorizar tarjeta' : 'Vincular tarjeta de la empresa'}</Button>{data.account.autoChargeEnabled && <Button size="sm" variant="ghost" disabled={Boolean(busy)} onClick={() => void perform('disable', platformBillingApi.disable, 'Los próximos cargos automáticos quedaron desactivados')}>Desactivar cargo automático</Button>}</div>}
        {!data.jobsEnabled && <p className="mt-3 text-xs leading-5 text-ink-muted">Los procesos automáticos están pausados en este entorno. Puedes cerrar los meses terminados desde esta pantalla.</p>}
      </Card>
    </div>
    <Card className="min-w-0 overflow-hidden p-0"><div className="flex flex-col gap-3 border-b border-line p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5"><div><h3 className="flex items-center gap-2 font-black text-ink"><FileText className="size-5 text-brand-700" />Liquidaciones mensuales</h3><p className="mt-1 text-xs leading-5 text-ink-muted">Todas las sucursales. Cada cierre conserva sus importes y su historial.</p></div><Button size="sm" variant="outline" disabled={Boolean(busy) || !canClose} isLoading={busy === 'close'} onClick={() => void perform('close', platformBillingApi.close, 'Meses terminados cerrados')}>Cerrar meses terminados</Button></div>
      <div className="flex flex-wrap gap-2 border-b border-line px-4 py-3" role="group" aria-label="Filtrar liquidaciones">{[['ALL', 'Todas'], ['PENDING', 'Pendientes'], ['SETTLED', 'Sin saldo']].map(([value, label]) => <Button key={value} size="sm" variant={stateFilter === value ? 'primary' : 'outline'} aria-pressed={stateFilter === value} onClick={() => setStateFilter(value)}>{label}</Button>)}</div>
      {statements.length === 0 ? <div className="p-6 text-center sm:p-10"><WalletCards className="mx-auto size-8 text-brand-700" /><p className="mt-3 font-bold text-ink">{data.statements.length ? 'No hay liquidaciones con este filtro' : 'Todavía no hay meses cerrados'}</p><p className="mt-2 text-sm leading-6 text-ink-muted">El mes actual sigue acumulando cobros. El cierre se realiza cuando termina el período en Lima.</p></div> : <div className="divide-y divide-line">{statements.map((statement) => <article key={statement.id} className="grid min-w-0 gap-4 p-4 sm:p-5 lg:grid-cols-[minmax(0,1fr)_auto]"><div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><h4 className="font-black capitalize text-ink">{periodLabel(statement.period)}</h4><span className={`rounded-full px-2.5 py-1 text-xs font-bold ${statement.status !== 'ISSUED' ? 'bg-brand-50 text-brand-800' : statement.isOverdue ? 'bg-red-50 text-red-900' : 'bg-amber-50 text-amber-900'}`}>{statusLabel(statement)}</span></div><p className="mt-2 text-xs text-ink-muted">Vence: {dateLabel(statement.dueAt)}{statement.paidAt ? ` · Pagada: ${dateLabel(statement.paidAt)}` : ''}</p><p className="mt-2 text-2xl font-black tabular-nums text-ink">{formatCurrency(Number(statement.amountDue))}</p></div><div className="flex flex-wrap items-center gap-2"><Button size="sm" variant="outline" onClick={() => void openDetail(statement.id)}>Ver liquidación</Button>{statement.status === 'ISSUED' && !statement.paymentPending && <Button size="sm" disabled={Boolean(busy)} onClick={() => { setManual(statement); setMethod('BANK_TRANSFER'); setReference(''); setNotes(''); setVerified(false); setModalError(''); }}>Registrar pago</Button>}{statement.paymentPending && <Button size="sm" disabled={Boolean(busy)} isLoading={busy === `reconcile-${statement.id}`} onClick={() => void perform(`reconcile-${statement.id}`, () => platformBillingApi.reconcile(statement.id))}>Consultar cargo</Button>}</div></article>)}</div>}
    </Card>

    <Modal isOpen={Boolean(manual)} onClose={() => { if (!busy) setManual(null); }} title="Registrar el pago mensual" icon={CheckCircle2} maxWidth="sm" disableBackdropClose description="Verifica primero el ingreso en la cuenta que recibe la comisión de la plataforma." actions={<><Button variant="outline" disabled={Boolean(busy)} onClick={() => setManual(null)}>Cancelar</Button><Button disabled={!verified || reference.trim().length < 3 || Boolean(busy)} isLoading={busy === 'manual'} onClick={() => { if (manual) void perform('manual', async () => { await platformBillingApi.manual(manual.id, { method, reference: reference.trim(), amount: Number(manual.amountDue), notes, verified: true }); setManual(null); }, 'Liquidación mensual pagada'); }}>Confirmar pago verificado</Button></>}>
      {manual && <div className="space-y-4"><div className="rounded-xl border border-brand-200 bg-brand-50 p-4"><p className="text-sm font-bold capitalize">{periodLabel(manual.period)}</p><p className="mt-2 text-3xl font-black tabular-nums text-brand-900">{formatCurrency(Number(manual.amountDue))}</p><p className="mt-2 text-xs leading-5 text-ink-muted">Un único pago por el total del período. Este registro no realiza una transferencia.</p></div><label className="block text-sm font-bold">Medio del pago mensual<select value={method} onChange={(event) => setMethod(event.target.value)} className={field}>{['BANK_TRANSFER', 'YAPE', 'PLIN', 'CARD', 'CASH'].map((value) => <option value={value} key={value}>{methods[value]}</option>)}</select></label><label className="block text-sm font-bold">Referencia o número de operación<input value={reference} onChange={(event) => setReference(event.target.value)} maxLength={120} className={field} autoComplete="off" /></label><label className="block text-sm font-bold">Nota (opcional)<textarea value={notes} onChange={(event) => setNotes(event.target.value)} maxLength={500} className={field} rows={2} /></label><Checkbox checked={verified} onChange={(event) => setVerified(event.target.checked)} label="Confirmo que verifiqué el ingreso del importe completo en la cuenta receptora." />{modalError && <p role="alert" className="text-sm text-red-800">{modalError}</p>}</div>}
    </Modal>
    <Modal isOpen={detailOpen} onClose={() => setDetailOpen(false)} title={detail ? `Liquidación de ${periodLabel(detail.statement.period)}` : 'Liquidación mensual'} icon={FileText} maxWidth="lg" actions={<><Button variant="outline" onClick={() => setDetailOpen(false)}>Cerrar</Button>{detail && <Button leftIcon={<Download className="size-4" />} onClick={() => downloadCsv(detail.statement.period, detail.movements)}>Descargar detalle</Button>}</>}>
      {modalError && <p role="alert" className="mb-3 text-sm text-red-800">{modalError}</p>}{!detail ? <p className="text-sm text-ink-muted">Cargando detalle…</p> : <div className="space-y-5"><dl className="grid gap-3 text-sm sm:grid-cols-2"><div><dt className="text-ink-muted">Base de productos</dt><dd className="mt-1 font-bold">{formatCurrency(Number(detail.statement.baseAmount))}</dd></div><div><dt className="text-ink-muted">Comisión del período</dt><dd className="mt-1 font-bold">{formatCurrency(Number(detail.statement.commissionAmount))}</dd></div><div><dt className="text-ink-muted">Transferencias previas descontadas</dt><dd className="mt-1 font-bold">{formatCurrency(Number(detail.statement.previousPayments))}</dd></div><div><dt className="text-ink-muted">Crédito aplicado</dt><dd className="mt-1 font-bold">{formatCurrency(Number(detail.statement.creditApplied))}</dd></div><div className="rounded-lg bg-brand-50 p-3"><dt>Total de la liquidación</dt><dd className="mt-1 text-2xl font-black text-brand-900">{formatCurrency(Number(detail.statement.amountDue))}</dd></div><div className="rounded-lg border border-line p-3"><dt>Estado</dt><dd className="mt-1 font-bold">{statusLabel(detail.statement)}</dd>{Number(detail.statement.creditGenerated) > 0 && <p className="mt-1 text-xs">Crédito para próximos meses: {formatCurrency(Number(detail.statement.creditGenerated))}</p>}</div></dl><section><h3 className="font-black text-ink">Pago e intentos de cobro</h3>{detail.payments.length ? <div className="mt-3 space-y-3">{detail.payments.map((payment) => <div key={payment.id} className="min-w-0 rounded-xl border border-line p-3 text-sm"><p className="font-bold">{payment.status === 'SUCCEEDED' ? 'Pago confirmado' : payment.status === 'PENDING' ? 'Esperando confirmación' : 'Cargo rechazado'} · {formatCurrency(Number(payment.amount))}</p><p className="mt-1 text-xs text-ink-muted">{payment.source === 'AUTOMATIC' ? 'Cargo automático a tarjeta' : `Pago verificado · ${methods[payment.method] ?? payment.method}`}</p><p className="mt-1 break-all text-xs text-ink-muted">Referencia: {payment.reference ?? payment.providerReference ?? 'Pendiente de confirmación'}</p>{payment.failureReason && <p className="mt-2 text-xs leading-5 text-ink-muted">{payment.failureReason}</p>}{payment.nextRetryAt && <p className="mt-1 text-xs">Próximo reintento: {dateLabel(payment.nextRetryAt)}</p>}{payment.notes && <p className="mt-1 break-words text-xs text-ink-muted">{payment.notes}</p>}</div>)}</div> : <p className="mt-2 text-sm text-ink-muted">No hay pagos registrados para este período.</p>}{detail.statement.status === 'ISSUED' && data.account.autoChargeEnabled && data.provider.configured && data.statements.find((row) => row.id === detail.statement.id)?.autoChargeEligible && detail.payments[0]?.status === 'FAILED' && detail.payments[0].attemptNumber < 3 && <Button className="mt-3" variant="outline" disabled={Boolean(busy)} onClick={() => void perform('retry', async () => setDetail(await platformBillingApi.retry(detail.statement.id)))}>Reintentar cargo a tarjeta</Button>}</section><section><h3 className="font-black text-ink">Detalle de cobros y ajustes</h3><Movements rows={detail.movements} /></section></div>}
    </Modal>
    <Modal isOpen={cardOpen} onClose={() => { if (!busy) setCardOpen(false); }} title="Vincular tarjeta de la empresa" icon={CreditCard} maxWidth="sm" disableBackdropClose actions={<><Button variant="outline" disabled={Boolean(busy)} onClick={() => setCardOpen(false)}>Cancelar</Button><Button disabled={!consent || !email.trim() || Boolean(busy)} isLoading={busy === 'setup'} onClick={() => void perform('setup', async () => { const result = await platformBillingApi.setup(email.trim(), true); window.location.assign(result.url); })}>Continuar a la pasarela</Button></>}>
      <div className="space-y-4"><p className="text-sm leading-6 text-ink-muted">Vincula la tarjeta que utilizará la empresa para pagar la comisión mensual. Los datos de la tarjeta se introducen directamente en la página segura de la pasarela.</p><label className="block text-sm font-bold">Correo de facturación<input type="email" value={email} onChange={(event) => setEmail(event.target.value)} maxLength={160} className={field} autoComplete="email" /></label><div className="rounded-xl border border-line bg-surface-muted p-4 text-sm leading-6"><p>El importe varía según la liquidación mensual. Incluye las comisiones de los productos efectivamente cobrados, con sus ajustes y devoluciones, y excluye delivery.</p><p className="mt-2">Los cargos se realizan el día {data.billingDay} a las 9:00 a. m. de Lima, desde {periodLabel(data.draft.period)}. Los períodos anteriores se pagan manualmente. Puedes desactivar los próximos cargos desde este panel.</p></div><Checkbox checked={consent} onChange={(event) => setConsent(event.target.checked)} label="Autorizo los cargos mensuales de las liquidaciones de la plataforma a la tarjeta que vincularé." />{modalError && <p role="alert" className="text-sm text-red-800">{modalError}</p>}</div>
    </Modal>
  </section>;
};
