import { useEffect, useMemo, useRef, useState } from 'react';
import { CalendarClock, CheckCircle2, ChevronDown, ClipboardCheck, ClipboardList, SlidersHorizontal } from 'lucide-react';
import toast from '@components/mui/MuiToast';
import { Badge } from '@components/ui/Badge';
import { Button } from '@components/ui/Button';
import { Card } from '@components/ui/Card';
import { FormSection } from '@components/ui/FormSection';
import { ListToolbar, ListToolbarSelect } from '@components/ui/ListToolbar';
import { Pagination } from '@components/ui/Pagination';
import { Select } from '@components/ui/Select';
import { useConfirm } from '@components/ui/ConfirmDialog';
import { OperationsMetricStrip } from '@features/admin/components/OperationsMetricStrip';
import { getApiErrorMessage } from '@services/api/client';
import { usePermissions } from '@hooks/usePermissions';
import { PERM } from '@constants/permissions';
import { cn } from '@lib/cn';
import { cakesApi, type ProductionTask, type Station } from '../cakes.service';
import { MaterialUsageForm } from './MaterialUsageForm';
import { CakeThemeReference } from './CakeThemeBanner';
import { OrderCakeReference } from './OrderCakeReference';

const QA_REQUIRED_KEYS = ['size', 'message', 'colors', 'packaging'] as const;
const QA_KEYS = [...QA_REQUIRED_KEYS, 'reference'] as const;
const QA_LABELS: Record<(typeof QA_KEYS)[number], string> = { size: 'Tamaño', message: 'Mensaje', colors: 'Colores', packaging: 'Empaque', reference: 'Referencia de diseño (si aplica)' };
const pendingQualityChecks = (task: ProductionTask): string[] => task.station === 'QA'
  ? [...QA_REQUIRED_KEYS.filter((key) => !task.checklistJson?.[key]).map((key) => QA_LABELS[key]), ...(!task.evidenceMime ? ['Foto final'] : [])]
  : [];
const STATION_LABELS: Record<Station, string> = { DESIGN: 'Diseño', BAKING: 'Horneado', COOLING: 'Enfriado', FILLING: 'Relleno', DECORATING: 'Decoración', QA: 'Calidad', DISPATCH: 'Despacho' };
const STATUS_LABELS: Record<ProductionTask['status'], string> = { PENDING: 'Pendiente', IN_PROGRESS: 'En proceso', BLOCKED: 'Bloqueada', DONE: 'Terminada' };
const STATUS_VARIANTS = { PENDING: 'warning', IN_PROGRESS: 'brand', BLOCKED: 'danger', DONE: 'success' } as const;
const formatWorkDate = (date: string) => date.split('-').reverse().join('/');

const todayInLima = () => {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Lima', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date());
  const value = (type: string) => parts.find((part) => part.type === type)?.value ?? '';
  return `${value('year')}-${value('month')}-${value('day')}`;
};

export const CakeProductionBoard = ({ tasks, branchId, initialOrderNumber = '', initialTaskId, onRefresh, onStatus }: {
  tasks: ProductionTask[];
  branchId: number | null;
  initialOrderNumber?: string;
  initialTaskId?: number;
  onRefresh: () => Promise<void>;
  onStatus: (task: ProductionTask, status: 'IN_PROGRESS' | 'BLOCKED' | 'DONE', incidentReason?: string) => Promise<void>;
}) => {
  const appliedTask = useRef<number>();
  const confirm = useConfirm();
  const { can } = usePermissions();
  const canOperate = can(PERM.KITCHEN_OPERATE);
  const [staff, setStaff] = useState<Array<{ id: number; firstName: string; lastName: string }>>([]);
  const [error, setError] = useState('');
  const [taskErrors, setTaskErrors] = useState<Record<number, string>>({});
  const [busy, setBusy] = useState<number | null>(null);
  const [query, setQuery] = useState(initialOrderNumber);
  const [statusFilter, setStatusFilter] = useState<'ALL' | ProductionTask['status']>('ALL');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(6);
  const setTaskError = (taskId: number, message: string) => setTaskErrors((current) => ({ ...current, [taskId]: message }));
  useEffect(() => {
    let active = true;
    setStaff([]);
    setTaskErrors({});
    if (branchId) void cakesApi.productionStaff(branchId).then((rows) => { if (active) setStaff(rows); }).catch((cause) => { if (active) setError(getApiErrorMessage(cause)); });
    return () => { active = false; };
  }, [branchId]);
  const assign = async (task: ProductionTask, assignedTo: number | null) => {
    if (!branchId || !canOperate || busy !== null) return;
    setBusy(task.id); setTaskError(task.id, '');
    try { await cakesApi.updateTask(task.id, { branchId, assignedTo }); await onRefresh(); }
    catch (cause) { setTaskError(task.id, getApiErrorMessage(cause)); }
    finally { setBusy(null); }
  };
  const checklist = async (task: ProductionTask, key: string, checked: boolean) => {
    if (!branchId || !canOperate || busy !== null) return;
    setBusy(task.id); setTaskError(task.id, '');
    try { await cakesApi.updateTask(task.id, { branchId, checklistJson: { ...(task.checklistJson ?? {}), [key]: checked } }); await onRefresh(); }
    catch (cause) { setTaskError(task.id, getApiErrorMessage(cause)); }
    finally { setBusy(null); }
  };
  const evidence = async (task: ProductionTask, file: File) => {
    if (!branchId || !canOperate || busy !== null) return;
    setBusy(task.id); setTaskError(task.id, '');
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error('No se pudo leer la foto'));
        reader.readAsDataURL(file);
      });
      await cakesApi.uploadEvidence(task.id, branchId, dataUrl);
      toast.success('Foto de calidad guardada');
      await onRefresh();
    } catch (cause) { setTaskError(task.id, getApiErrorMessage(cause)); }
    finally { setBusy(null); }
  };
  const changeStatus = async (task: ProductionTask, status: 'IN_PROGRESS' | 'BLOCKED' | 'DONE') => {
    if (!canOperate || busy !== null) return;
    const pending = status === 'DONE' ? pendingQualityChecks(task) : [];
    if (pending.length) { setTaskError(task.id, `Para terminar, completa: ${pending.join(', ')}.`); return; }
    let incidentReason: string | undefined;
    if (status === 'BLOCKED') {
      const reason = window.prompt('Describe el motivo del bloqueo (mínimo 5 caracteres):', task.incidentReason ?? '');
      if (reason === null) return;
      incidentReason = reason.trim();
      if (incidentReason.length < 5) { setTaskError(task.id, 'El motivo del bloqueo debe tener al menos 5 caracteres.'); return; }
    }
    if (status !== 'IN_PROGRESS') {
      const { confirmed } = await confirm({
        title: status === 'DONE' ? 'Terminar etapa de producción' : 'Bloquear etapa de producción',
        message: status === 'DONE'
          ? 'Confirma que terminaste el trabajo, registraste los materiales reales y, si es control de calidad, completaste la revisión y la foto.'
          : 'Esta tarea quedará bloqueada hasta que resuelvas el problema y vuelvas a iniciarla.',
        confirmLabel: status === 'DONE' ? 'Terminar etapa' : 'Bloquear etapa',
      });
      if (!confirmed) return;
    }
    if (!canOperate || busy !== null) return;
    setBusy(task.id);
    setTaskError(task.id, '');
    try { await onStatus(task, status, incidentReason); }
    catch (cause) { setTaskError(task.id, getApiErrorMessage(cause)); }
    finally { setBusy(null); }
  };

  useEffect(() => { setQuery(initialOrderNumber); }, [initialOrderNumber]);
  const today = todayInLima();
  const openTasks = tasks.filter((task) => task.status !== 'DONE');
  const overdueCount = openTasks.filter((task) => task.workDate < today).length;
  const dueTodayCount = openTasks.filter((task) => task.workDate === today).length;
  const unassignedCount = openTasks.filter((task) => task.assignedTo == null).length;
  const blockedCount = openTasks.filter((task) => task.status === 'BLOCKED').length;
  const filteredTasks = useMemo(() => tasks.filter((task) => {
    const term = query.trim().toLocaleLowerCase('es');
    const searchable = `${task.orderId} ${task.order?.orderNumber ?? ''} ${task.workDate} ${formatWorkDate(task.workDate)} ${STATION_LABELS[task.station]}`.toLocaleLowerCase('es');
    return (!term || searchable.includes(term)) && (statusFilter === 'ALL' || task.status === statusFilter);
  }).sort((a, b) => Number(a.status === 'DONE') - Number(b.status === 'DONE') || a.workDate.localeCompare(b.workDate) || a.sequence - b.sequence), [query, statusFilter, tasks]);
  const totalPages = Math.max(1, Math.ceil(filteredTasks.length / pageSize));
  const pageTasks = filteredTasks.slice((page - 1) * pageSize, page * pageSize);
  useEffect(() => { setPage(1); }, [query, statusFilter, pageSize]);
  useEffect(() => { if (page > totalPages) setPage(totalPages); }, [page, totalPages]);

  useEffect(() => {
    if (!initialTaskId || appliedTask.current === initialTaskId) return;
    const index = filteredTasks.findIndex((task) => task.id === initialTaskId);
    if (index < 0) return;
    appliedTask.current = initialTaskId;
    setPage(Math.floor(index / pageSize) + 1);
    const timer = window.setTimeout(() => document.getElementById(`task-${initialTaskId}`)?.scrollIntoView({ block: 'center' }), 100);
    return () => clearTimeout(timer);
  }, [initialTaskId, filteredTasks, pageSize]);
  const isFiltered = Boolean(query.trim() || statusFilter !== 'ALL');

  return (
    <div className="@container grid min-w-0 gap-4">
      <FormSection
        title="Tareas de producción"
        icon={ClipboardList}
        density="compact"
        headingLevel={2}
        className="p-3.5 [&>[data-ui-form-section-header]]:mb-3"
      >
        {tasks.length > 0 && (
          <details className="group mb-3 rounded-card border border-line bg-surface">
            <summary className="flex min-h-11 cursor-pointer list-none flex-wrap items-center justify-between gap-x-2 gap-y-1 px-3 py-2">
              <span className="flex items-center gap-2 text-sm font-semibold">
                <SlidersHorizontal aria-hidden="true" className="size-4 text-brand-700" />
                Buscar y filtrar
              </span>
              <span className="flex items-center gap-2">
                <Badge variant={isFiltered ? 'brand' : 'neutral'}>
                  {isFiltered
                    ? `${filteredTasks.length} ${filteredTasks.length === 1 ? 'resultado' : 'resultados'}`
                    : `${openTasks.length} ${openTasks.length === 1 ? 'pendiente' : 'pendientes'}`}
                </Badge>
                <ChevronDown aria-hidden="true" className="size-4 text-ink-muted transition-transform group-open:rotate-180" />
              </span>
            </summary>
            <ListToolbar
              className="rounded-none border-0 border-t border-line shadow-none"
              ariaLabel="Buscar y filtrar tareas de producción"
              search={{ label: 'Buscar tarea', placeholder: 'Pedido, fecha o estación', value: query, onChange: setQuery }}
              results={filteredTasks.length ? `Mostrando ${(page - 1) * pageSize + 1}–${Math.min(page * pageSize, filteredTasks.length)} de ${filteredTasks.length} tareas` : 'No hay tareas con estos filtros'}
              onReset={isFiltered ? () => { setQuery(''); setStatusFilter('ALL'); setPage(1); } : undefined}
            >
              <ListToolbarSelect
                label="Estado"
                ariaLabel="Filtrar tareas por estado"
                value={statusFilter}
                onChange={(value) => setStatusFilter(value as typeof statusFilter)}
                options={[
                  { value: 'ALL', label: 'Todos' },
                  ...Object.entries(STATUS_LABELS).map(([value, label]) => ({ value: value as ProductionTask['status'], label })),
                ]}
              />
              <ListToolbarSelect<number> label="Por página" ariaLabel="Tareas por página" value={pageSize} onChange={(value) => setPageSize(Number(value))} options={[6, 12, 24].map((value) => ({ value, label: `${value} tareas` }))} className="sm:max-w-40" />
            </ListToolbar>
          </details>
        )}
        {error && <p role="alert" className="mb-3 rounded-card bg-red-50 p-3 text-sm text-red-800">{error}</p>}
        {tasks.length === 0 ? (
          <div className="flex items-start gap-3 rounded-card border border-line bg-surface-muted p-3">
            <CheckCircle2 aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-brand-700" />
            <div>
              <p className="text-sm font-bold">Sin tareas pendientes</p>
              <p className="mt-1 text-xs leading-5 text-ink-muted">Las tareas se generan al confirmar un pedido que requiera producción en esta sucursal.</p>
            </div>
          </div>
        ) : pageTasks.length === 0 ? (
          <p className="rounded-card border border-line bg-surface-muted p-3 text-sm text-ink-muted">No hay tareas que coincidan con los filtros actuales.</p>
        ) : (
          <div className="grid min-w-0 items-start gap-3 @min-[660px]:grid-cols-2">
            {pageTasks.map((task) => {
              const isDone = task.status === 'DONE';
              const isInProgress = task.status === 'IN_PROGRESS';
              const isBlocked = task.status === 'BLOCKED';
              const overdue = !isDone && task.workDate < today;
              const dueToday = !isDone && task.workDate === today;
              const missingQuality = pendingQualityChecks(task);
              const products = task.order?.items ?? [];
              const taskError = taskErrors[task.id];
              const reportedError = taskError && (
                <p id={`task-error-${task.id}`} role="alert" className="rounded-field border border-red-200 bg-red-50 p-3 text-sm text-red-800">{taskError}</p>
              );
              const advance = !isDone && (
                <Button
                  size="sm"
                  disabled={!canOperate || !task.assignedTo || busy !== null || (isInProgress && missingQuality.length > 0)}
                  aria-describedby={taskError ? `task-error-${task.id}` : task.station === 'QA' ? `qa-pending-${task.id}` : undefined}
                  isLoading={busy === task.id}
                  onClick={() => void changeStatus(task, isInProgress ? 'DONE' : 'IN_PROGRESS')}
                  sx={{ minHeight: 44 }}
                >
                  {isInProgress ? 'Terminar etapa' : isBlocked ? 'Reanudar etapa' : 'Iniciar etapa'}
                </Button>
              );

              return (
                <Card
                  id={`task-${task.id}`}
                  key={task.id}
                  shadow="none"
                  className={cn(
                    'grid min-w-0 gap-2 p-3 sm:gap-3 sm:p-3.5',
                    (isBlocked || overdue) && 'border-red-200',
                    dueToday && !isBlocked && 'border-amber-200',
                    initialTaskId === task.id && 'ring-2 ring-brand-200',
                  )}
                >
                  <div className="grid gap-1">
                    <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                      <p className="text-xs font-bold text-brand-800">{STATION_LABELS[task.station]} · Etapa {task.sequence}</p>
                      <Badge variant={STATUS_VARIANTS[task.status]}>{STATUS_LABELS[task.status]}</Badge>
                    </div>
                    <h3 className="text-base font-extrabold wrap-anywhere">Pedido {task.order?.orderNumber ?? `#${task.orderId}`}</h3>
                    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-muted">
                      <span className="inline-flex items-center gap-1"><CalendarClock aria-hidden="true" className="size-3.5" />{formatWorkDate(task.workDate)}</span>
                      <span>{task.plannedMinutes} min planificados</span>
                    </p>
                  </div>
                  {(isBlocked || overdue || dueToday) && (
                    <p className={cn('rounded-field px-2.5 py-1.5 text-xs font-semibold', isBlocked || overdue ? 'bg-red-50 text-red-800' : 'bg-amber-50 text-amber-900')}>
                      {isBlocked ? 'Etapa bloqueada' : overdue ? 'Etapa atrasada' : 'Programada para hoy'}
                      {isBlocked && task.incidentReason && <span className="mt-1 block font-normal wrap-anywhere">{task.incidentReason}</span>}
                    </p>
                  )}
                  <div className="grid gap-1 text-xs text-ink-muted">
                    <p className="wrap-anywhere">
                      {task.order?.contactName || 'Sin nombre'} · {task.order?.deliveryType === 'DELIVERY' ? 'Delivery' : task.order?.deliveryType === 'DINE_IN' ? 'Salón' : 'Recojo'}
                    </p>
                    <p>Entrega {task.order?.scheduledAt ? new Date(task.order.scheduledAt).toLocaleString('es-PE', { timeZone: 'America/Lima', dateStyle: 'medium', timeStyle: 'short' }) : 'por confirmar'}</p>
                    {task.order?.notes && <p className="rounded-field bg-amber-50 px-2.5 py-1.5 whitespace-pre-wrap wrap-anywhere text-amber-900">{task.order.notes}</p>}
                  </div>
                  {products.length > 0 && (
                    <details className="group rounded-card border border-line">
                      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3 py-2 text-sm font-semibold">
                        <span>Ficha de producción · {products.length} {products.length === 1 ? 'producto' : 'productos'}{products.some((item) => item.reference || item.designImages?.length) ? ' · imagen adjunta' : ''}</span>
                        <ChevronDown aria-hidden="true" className="size-4 shrink-0 text-ink-muted group-open:rotate-180" />
                      </summary>
                      <div className="grid min-w-0 gap-3 border-t border-line p-3">
                        {products.map((item) => (
                          <div key={item.id} className="min-w-0 border-b border-line pb-3 last:border-b-0 last:pb-0">
                            <p className="text-sm font-bold wrap-anywhere">{item.quantity} × {item.productNameSnapshot}{item.variantNameSnapshot ? ` · ${item.variantNameSnapshot}` : ''}{item.requestedServings ? ` · ${item.requestedServings} porciones` : ''}</p>
                            {item.themeSnapshotJson && <CakeThemeReference theme={item.themeSnapshotJson} />}
                            {item.customizations.length > 0 && (
                              <ul className="mt-2 grid gap-1 text-sm wrap-anywhere">
                                {item.customizations.map((choice) => <li key={choice.id}><strong>{choice.groupNameSnapshot}:</strong> {choice.optionNameSnapshot}{choice.quantity > 1 ? ` × ${choice.quantity}` : ''}</li>)}
                              </ul>
                            )}
                            {item.descriptionSnapshot && <p className="mt-2 text-xs leading-5 whitespace-pre-wrap wrap-anywhere text-ink-muted">{item.descriptionSnapshot}</p>}
                            {item.specialInstructions && <p className="mt-2 text-sm whitespace-pre-wrap wrap-anywhere"><strong>Indicaciones:</strong> {item.specialInstructions}</p>}
                            <OrderCakeReference orderNumber={task.order!.orderNumber} itemId={item.id} images={item.designImages} hasReference={Boolean(item.reference)} />
                          </div>
                        ))}
                      </div>
                    </details>
                  )}
                  <Select
                    label="Responsable"
                    value={task.assignedTo ?? ''}
                    disabled={!canOperate || isDone || busy !== null}
                    slotProps={{ select: { native: true } }}
                    onChange={(event) => void assign(task, event.target.value ? Number(event.target.value) : null)}
                  >
                    <option value="">Selecciona personal</option>
                    {task.assignedTo && !staff.some((row) => row.id === task.assignedTo) && <option value={task.assignedTo}>Personal #{task.assignedTo}</option>}
                    {staff.map((row) => <option key={row.id} value={row.id}>{`${row.firstName ?? ''} ${row.lastName ?? ''}`.trim() || `#${row.id}`}</option>)}
                  </Select>
                  {!task.assignedTo && !isDone && <p className="text-xs text-amber-800">Asigna una persona para iniciar la etapa.</p>}
                  {!isInProgress && reportedError}
                  {!isInProgress && advance}
                  {task.station === 'QA' && (
                    <section className="grid gap-2.5 rounded-card border border-line bg-surface-muted/60 p-3">
                      <h4 className="text-sm font-bold">Control de calidad</h4>
                      <p className="text-xs text-ink-muted">Revisa cada punto y adjunta la foto final. Los cambios se guardan al momento.</p>
                      <div className="grid gap-2">
                        {QA_KEYS.map((key) => (
                          <label key={key} className="flex items-start gap-2 text-xs">
                            <input type="checkbox" checked={Boolean(task.checklistJson?.[key])} disabled={!canOperate || isDone || busy !== null} onChange={(event) => void checklist(task, key, event.target.checked)} />
                            {QA_LABELS[key]}
                          </label>
                        ))}
                      </div>
                      <label className="text-xs font-semibold">
                        Foto final
                        <input type="file" accept="image/jpeg,image/png,image/webp" className="mt-1 block w-full min-w-0 max-w-full text-xs" disabled={!canOperate || isDone || busy !== null} onChange={(event) => { const file = event.target.files?.[0]; if (file) void evidence(task, file); }} />
                      </label>
                      {task.evidenceMime && <p className="text-xs text-green-700">Foto guardada</p>}
                      {!isDone && (
                        <p id={`qa-pending-${task.id}`} role="status" className={cn('text-xs leading-5', missingQuality.length ? 'text-amber-900' : 'text-green-700')}>
                          {missingQuality.length
                            ? `Pendiente: ${missingQuality.join(', ')}.`
                            : isInProgress ? 'Revisión y foto completas. Ya puedes terminar la etapa.' : 'Revisión y foto completas.'}
                        </p>
                      )}
                    </section>
                  )}
                  {branchId && task.materialPlanJson && Object.keys(task.materialPlanJson).length > 0 && (
                    <MaterialUsageForm task={task} branchId={branchId} canOperate={canOperate && isInProgress} disabled={!canOperate || busy === task.id} onSaved={() => void onRefresh()} />
                  )}
                  {isInProgress && reportedError}
                  {!isDone && (isInProgress || !isBlocked) && (
                    <div className="flex flex-wrap gap-2 border-t border-line pt-3">
                      {isInProgress && advance}
                      {!isBlocked && <Button size="sm" variant="outline" disabled={!canOperate || busy !== null} onClick={() => void changeStatus(task, 'BLOCKED')}>Bloquear etapa</Button>}
                    </div>
                  )}
                </Card>
              );
            })}
          </div>
        )}
        {totalPages > 1 && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-3">
            <p className="text-xs text-ink-muted">Página {page} de {totalPages}</p>
            <Pagination page={page} totalPages={totalPages} onChange={setPage} />
          </div>
        )}
      </FormSection>

      {tasks.length > 0 && (
        <FormSection title="Estado de producción" icon={CalendarClock} density="compact" headingLevel={2}>
          <OperationsMetricStrip className="flex-wrap overflow-visible pb-0" ariaLabel="Estado de producción" metrics={[
            { label: 'Atrasadas', value: overdueCount, tone: overdueCount ? 'danger' : 'neutral' },
            { label: 'Para hoy', value: dueTodayCount, tone: dueTodayCount ? 'accent' : 'neutral' },
            { label: 'Sin responsable', value: unassignedCount, tone: unassignedCount ? 'accent' : 'neutral' },
            { label: 'Bloqueadas', value: blockedCount, tone: blockedCount ? 'danger' : 'neutral' },
          ]} />
        </FormSection>
      )}

      <details className="group rounded-card border border-line bg-surface">
        <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-2 px-4 py-2.5 text-sm font-bold">
          <span className="flex items-center gap-2"><ClipboardCheck aria-hidden="true" className="size-4 text-brand-700" /> Cómo completar una etapa</span>
          <ChevronDown aria-hidden="true" className="size-4 text-ink-muted group-open:rotate-180" />
        </summary>
        <div className="border-t border-line p-4 text-sm leading-6 text-ink-muted">
          <ol className="list-decimal space-y-1 pl-5">
            <li>Asigna un responsable. Las etapas anteriores deben estar terminadas para iniciar la siguiente.</li>
            <li>Registra los materiales aprovechados y la merma real. Al iniciar la primera etapa física se descuenta la reserva de insumos.</li>
            <li>En Calidad, completa la revisión y sube la foto final. Termina la etapa cuando el trabajo esté listo o bloquéala si hay un problema.</li>
          </ol>
        </div>
      </details>
    </div>
  );
};
