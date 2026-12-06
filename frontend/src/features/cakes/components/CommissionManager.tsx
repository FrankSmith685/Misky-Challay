import { useMemo, useState } from 'react';
import { Button } from '@components/ui/Button';
import { Card } from '@components/ui/Card';
import { Modal } from '@components/ui/Modal';
import { Pagination } from '@components/ui/Pagination';
import { formatCurrency } from '@lib/format';
import { getApiErrorMessage } from '@services/api/client';
import toast from '@components/mui/MuiToast';
import { cakesApi, type CakeCommissionReport, type CakeCommissionRow } from '../cakes.service';
import { MonthlyCommissionManager } from './MonthlyCommissionManager';

/** Monthly billing is global; the order view remains for traceability/corrections. */
export const CommissionManager = ({ report, onRefresh }: { report: CakeCommissionReport | null; onRefresh: () => Promise<void> }) => {
  const [selected, setSelected] = useState<CakeCommissionRow | null>(null);
  const [adjustment, setAdjustment] = useState('0');
  const [notes, setNotes] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const filtered = useMemo(() => (report?.rows ?? []).filter((row) => (row.order?.orderNumber ?? String(row.orderId)).toLowerCase().includes(query.trim().toLowerCase())), [report, query]);
  const pages = Math.max(1, Math.ceil(filtered.length / 8));
  const currentPage = Math.min(page, pages);
  const save = async () => {
    if (!selected || busy) return;
    const value = Number(adjustment);
    if (adjustment.trim() === '' || !Number.isFinite(value) || Math.abs(value) > 100000 || notes.trim().length < 3) { setError('Indica un ajuste válido y un motivo de al menos tres caracteres.'); return; }
    setBusy(true); setError('');
    try { await cakesApi.adjustCommission(selected.id, value, notes.trim()); setSelected(null); await onRefresh(); setRevision((revision) => revision + 1); toast.success('Ajuste registrado. Los cierres anteriores conservan su importe.'); }
    catch (cause) { setError(getApiErrorMessage(cause)); }
    finally { setBusy(false); }
  };
  return <div className="min-w-0 space-y-5"><MonthlyCommissionManager key={revision} onRefresh={onRefresh} />
    <Card className="min-w-0 p-4 sm:p-5"><details><summary className="cursor-pointer font-black text-ink">Comisiones por pedido e historial anterior</summary><p className="mt-3 text-sm leading-6 text-ink-muted">Esta vista conserva el cálculo y las transferencias de cada pedido. Los pagos se registran una sola vez en la liquidación mensual. Las correcciones posteriores a un cierre se reflejan en el siguiente período.</p>
      <label className="mt-4 block text-sm font-bold">Buscar pedido<input className="mt-1 block min-h-11 w-full rounded-lg border border-line px-3 text-sm" value={query} onChange={(event) => { setQuery(event.target.value); setPage(1); }} placeholder="Número de pedido" /></label>
      {report?.missingCommissionOrders.length ? <p role="alert" className="mt-3 text-sm text-red-800">Hay cobros sin comisión generada. Prepara el historial mensual y actualiza esta vista.</p> : null}
      <div className="mt-4 divide-y divide-line">{filtered.slice((currentPage - 1) * 8, currentPage * 8).map((row) => <article key={row.id} className="min-w-0 py-4"><div className="flex flex-wrap items-start justify-between gap-3"><div><h4 className="break-words font-bold text-ink">{row.order?.orderNumber ?? `Pedido ${row.orderId}`}</h4><p className="mt-1 text-xs text-ink-muted">{row.order?.branch?.name ?? `Sucursal ${row.order?.branchId ?? ''}`} · Tasa {(Number(row.rate) * 100).toFixed(2).replace(/\.00$/, '')} %</p></div><p className="font-black tabular-nums text-brand-800">{formatCurrency(Number(row.commissionAmount))}</p></div><dl className="mt-3 grid gap-2 text-xs text-ink-muted sm:grid-cols-3"><div><dt>Base cobrada</dt><dd className="mt-1 font-bold text-ink">{formatCurrency(Number(row.baseAmount))}</dd></div><div><dt>Ajuste de base</dt><dd className="mt-1 font-bold text-ink">{formatCurrency(Number(row.adjustmentAmount))}</dd></div><div><dt>Base reembolsada</dt><dd className="mt-1 font-bold text-ink">{formatCurrency(Number(row.refundAmount))}</dd></div></dl>{row.settlements.length > 0 && <details className="mt-3"><summary className="cursor-pointer text-xs font-bold text-brand-800">Ver pagos y aplicaciones ({row.settlements.length})</summary><ul className="mt-2 space-y-2">{row.settlements.map((entry) => <li key={entry.id} className="break-words text-xs text-ink-muted">{formatCurrency(Number(entry.amount))} · Ref. {entry.reference}</li>)}</ul></details>}{report?.canManage && <Button className="mt-3" size="sm" variant="outline" onClick={() => { setSelected(row); setAdjustment(String(row.adjustmentAmount)); setNotes(''); setError(''); }}>Corregir base de comisión</Button>}</article>)}</div>
      {filtered.length === 0 && <p className="py-6 text-sm text-ink-muted">No hay pedidos que coincidan con esta búsqueda.</p>}{pages > 1 && <Pagination page={currentPage} totalPages={pages} onChange={setPage} />}
    </details></Card>
    <Modal isOpen={Boolean(selected)} onClose={() => { if (!busy) setSelected(null); }} title="Corregir base de comisión" maxWidth="sm" disableBackdropClose actions={<><Button variant="outline" disabled={busy} onClick={() => setSelected(null)}>Cancelar</Button><Button isLoading={busy} onClick={() => void save()}>Guardar ajuste</Button></>}><div className="space-y-4"><p className="text-sm leading-6 text-ink-muted">El ajuste reemplaza la corrección anterior de este pedido. Los cierres emitidos conservan sus importes; la diferencia se registra en el próximo cierre.</p><label className="block text-sm font-bold">Ajuste de la base (S/)<input type="number" step="0.01" value={adjustment} onChange={(event) => setAdjustment(event.target.value)} className="mt-1 block min-h-11 w-full rounded-lg border border-line px-3 text-sm" /></label><label className="block text-sm font-bold">Motivo del ajuste<textarea value={notes} onChange={(event) => setNotes(event.target.value)} maxLength={500} className="mt-1 block w-full rounded-lg border border-line p-3 text-sm" /></label>{error && <p role="alert" className="text-sm text-red-800">{error}</p>}</div></Modal>
  </div>;
};
