import { Table, Tbody, Td, Th, Thead, Tr } from '@components/ui/Table';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { AlertTriangle, BookText, CalendarDays, Clock3, Download, Inbox, RefreshCw, ShieldCheck } from 'lucide-react';
import toast from '@components/mui/MuiToast';
import { Card } from '@components/ui/Card';
import { Button } from '@components/ui/Button';
import { FormGrid, FormSection } from '@components/ui/FormSection';
import { Input } from '@components/ui/Input';
import { Modal } from '@components/ui/Modal';
import { ResponsiveSectionNav } from '@components/ui/ResponsiveSectionNav';
import { Textarea } from '@components/ui/Textarea';
import { Select, SelectOption } from '@components/ui/Select';
import { Pagination } from '@components/ui/Pagination';
import { ListToolbar, ListToolbarFilterGroup } from '@components/ui/ListToolbar';
import { ModuleLoader } from '@components/common/PageLoader';
import { AdminPageHeader } from '@features/admin/components/AdminPageHeader';
import { EmptyState } from '@components/common/EmptyState';
import { LoadError } from '@components/common/LoadError';
import {
  ComplaintOverdueBadge,
  ComplaintStatusBadge,
  isComplaintOverdue,
} from '../components/ComplaintStatusBadge';
import { getApiErrorMessage } from '@services/api/client';
import { formatCurrency, formatDate } from '@lib/format';
import { useDebounce } from '@hooks/useDebounce';
import { usePermissions } from '@hooks/usePermissions';
import {
  complaintsAdminApi,
  type ComplaintDetail,
  type ComplaintRow,
  type ComplaintSummary,
} from '../services/complaintsAdmin.service';
import type { PaginationMeta } from '@/types/api';

/**
 * Valores del filtro. "overdue" no es un estado del reclamo sino un cruce de
 * estado y fecha, pero para quien atiende es una bandeja mas: la de lo que ya
 * incumple el plazo legal.
 */
type FilterValue = '' | 'RECEIVED' | 'IN_PROGRESS' | 'RESOLVED' | 'overdue';

const TYPE_LABEL: Record<string, string> = { RECLAMO: 'Reclamo', QUEJA: 'Queja' };

const isFilterValue = (value: string): value is FilterValue =>
  ['', 'RECEIVED', 'IN_PROGRESS', 'RESOLVED', 'overdue'].includes(value);

const AdminComplaintsPage = () => {
  const { isSuperAdmin } = usePermissions();
  /*
   * Los filtros viven en la URL, no en el estado local.
   *
   * Antes eran cuatro `useState`: al abrir un reclamo, volver y encontrarse de
   * nuevo "Todos" en la pagina 1 obligaba a rehacer el camino, y el enlace no se
   * podia pasar a un companero ("mira los vencidos"). El banner de vencidos, que
   * ahora es un boton, tampoco tendria adonde llevar.
   */
  const [params, setParams] = useSearchParams();
  const latestParams = useRef(params);
  useEffect(() => { latestParams.current = params; }, [params]);
  const rawFilter = params.get('estado') ?? '';
  const filter: FilterValue = isFilterValue(rawFilter) ? rawFilter : '';
  const section = params.get('seccion') === 'calendario' ? 'calendar' : filter === 'overdue' ? 'overdue' : 'inbox';
  const search = params.get('q') ?? '';
  const page = Math.max(1, Number(params.get('pagina')) || 1);
  const debouncedSearch = useDebounce(search, 400);

  const [rows, setRows] = useState<ComplaintRow[]>([]);
  const [meta, setMeta] = useState<PaginationMeta | null>(null);
  const [summary, setSummary] = useState<ComplaintSummary | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isExporting, setIsExporting] = useState(false);
  // Token de secuencia: cada carga se numera y solo la ULTIMA lanzada puede escribir
  // el estado. Sin esto, cambiar de filtro o pagina rapido deja peticiones en vuelo
  // y gana la ultima en RESOLVER, no la ultima SOLICITADA.
  const requestId = useRef(0);

  /** Lo que se manda al servidor: el chip "Vencidos" es un filtro aparte, no un estado. */
  const query = useMemo(
    () => ({
      status: filter && filter !== 'overdue' ? filter : undefined,
      overdue: filter === 'overdue' ? true : undefined,
      search: debouncedSearch || undefined,
    }),
    [filter, debouncedSearch],
  );

  const load = useCallback(async () => {
    const id = ++requestId.current;
    setIsLoading(true);
    try {
      const [{ rows: data, meta: pageMeta }, counters] = await Promise.all([
        complaintsAdminApi.list({ ...query, page }),
        // Los contadores son GLOBALES, no de la pagina: se piden aparte.
        complaintsAdminApi.summary(),
      ]);
      if (id !== requestId.current) return; // llego una carga mas nueva: se descarta esta
      setRows(data);
      setMeta(pageMeta);
      setSummary(counters);
      setLoadError(null);
    } catch (error) {
      // El fallo se queda en pantalla: un toast que se va en tres segundos deja
      // una tabla vacia que se lee como "no hay reclamos", justo lo contrario.
      if (id === requestId.current) setLoadError(getApiErrorMessage(error));
    } finally {
      if (id === requestId.current) {
        setIsLoading(false);
      }
    }
  }, [query, page]);

  useEffect(() => {
    void load();
  }, [load]);

  /** Escribe un filtro en la URL. Cambiar de filtro o buscar vuelve a la primera pagina. */
  const patchParams = (changes: Record<string, string>, resetPage = true) => {
    const next = new URLSearchParams(latestParams.current);
    Object.entries(changes).forEach(([key, value]) => {
      if (value) next.set(key, value);
      else next.delete(key);
    });
    if (resetPage) next.delete('pagina');
    latestParams.current = next;
    setParams(next, { replace: true });
  };

  const changeFilter = (value: FilterValue) => patchParams({ estado: value });
  const changeSearch = (value: string) => patchParams({ q: value });
  const changePage = (value: number) => patchParams({ pagina: String(value) }, false);
  const changeSection = (value: string) => {
    if (value === section) return;
    if (value === 'calendar') {
      patchParams({ seccion: 'calendario' }, false);
      return;
    }
    const nextFilter = value === 'overdue' ? 'overdue' : filter === 'overdue' ? '' : filter;
    patchParams({ seccion: '', estado: nextFilter }, nextFilter !== filter);
  };

  const exportCsv = async () => {
    setIsExporting(true);
    try {
      const today = new Date();
      const fromDate = new Date(today.getTime() - 366 * 86_400_000);
      const blob = await complaintsAdminApi.exportCsv({ ...query, from: fromDate.toISOString().slice(0, 10), to: today.toISOString().slice(0, 10), reason: 'Control legal del Libro de Reclamaciones' });
      // Enlace efimero: el archivo ya viene del servidor, aqui solo se dispara la
      // descarga. Sin revoke, cada exportacion deja el blob retenido en memoria.
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `libro-reclamaciones-${new Date().toISOString().slice(0, 10)}.csv`;
      link.click();
      URL.revokeObjectURL(url);
      toast.success('Exportación descargada');
    } catch (error) {
      toast.error(getApiErrorMessage(error));
    } finally {
      setIsExporting(false);
    }
  };

  // --- Modal de detalle / respuesta ---
  const [selected, setSelected] = useState<ComplaintDetail | null>(null);
  // Id de la fila cuyo detalle se esta cargando: asi solo gira SU boton, no todos.
  const [loadingId, setLoadingId] = useState<number | null>(null);
  const [response, setResponse] = useState('');
  const [responseStatus, setResponseStatus] = useState<'IN_PROGRESS' | 'RESOLVED'>('RESOLVED');
  const [responseReason, setResponseReason] = useState('');
  const [reopenReason, setReopenReason] = useState('');
  const [note, setNote] = useState('');
  const [assignedTo, setAssignedTo] = useState('');
  const [assignees, setAssignees] = useState<Array<{ id: number; firstName: string | null; lastName: string | null }>>([]);
  const [holidays, setHolidays] = useState<Array<{ holidayDate: string; label: string; isActive: boolean; source: 'NATIONAL' | 'CUSTOM' }>>([]);
  const [holidayDate, setHolidayDate] = useState('');
  const [holidayLabel, setHolidayLabel] = useState('');
  const [calendarError, setCalendarError] = useState<string | null>(null);
  const [isLoadingCalendar, setIsLoadingCalendar] = useState(true);
  const [isSavingHoliday, setIsSavingHoliday] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const calendarRequestId = useRef(0);

  const loadCalendar = useCallback(async () => {
    const id = ++calendarRequestId.current;
    setIsLoadingCalendar(true);
    try {
      const days = await complaintsAdminApi.holidays();
      if (id !== calendarRequestId.current) return;
      setHolidays(days);
      setCalendarError(null);
    } catch (error) {
      if (id === calendarRequestId.current) setCalendarError(getApiErrorMessage(error));
    } finally {
      if (id === calendarRequestId.current) setIsLoadingCalendar(false);
    }
  }, []);

  useEffect(() => {
    void complaintsAdminApi.assignees().then(setAssignees).catch(() => undefined);
    void loadCalendar();
  }, [loadCalendar]);

  const saveHoliday = async () => {
    if (isSavingHoliday) return;
    if (!holidayDate || holidayLabel.trim().length < 3) { toast.error('Indica fecha y nombre del feriado'); return; }
    setIsSavingHoliday(true);
    try {
      await complaintsAdminApi.saveHoliday({ holidayDate, label: holidayLabel.trim(), isActive: true, reason: 'Actualización del calendario legal por superadmin' });
      setHolidayDate('');
      setHolidayLabel('');
      toast.success('Calendario legal actualizado');
      await loadCalendar();
    } catch (error) {
      toast.error(getApiErrorMessage(error));
    } finally {
      setIsSavingHoliday(false);
    }
  };

  const openDetail = async (id: number) => {
    setLoadingId(id);
    try {
      const detail = await complaintsAdminApi.detail(id);
      setSelected(detail);
      setResponse(detail.response ?? '');
      setResponseStatus(detail.status === 'RESOLVED' ? 'RESOLVED' : 'IN_PROGRESS');
      setResponseReason('');
      setReopenReason('');
      setNote('');
      setAssignedTo(detail.assignedTo ? String(detail.assignedTo) : '');
    } catch (error) {
      toast.error(getApiErrorMessage(error));
    } finally {
      setLoadingId(null);
    }
  };

  const submitResponse = async () => {
    if (!selected) return;
    if (response.trim().length < 30) {
      toast.error('Explica la solución al consumidor con al menos 30 caracteres');
      return;
    }
    if (selected.responses.length > 0 && responseReason.trim().length < 5) {
      toast.error('Indica el motivo de esta nueva versión');
      return;
    }
    setIsSaving(true);
    try {
      await complaintsAdminApi.respond(selected.id, { response: response.trim(), status: responseStatus, reason: responseReason.trim() || undefined, expectedUpdatedAt: selected.updatedAt });
      toast.success('Respuesta registrada y agregada al historial.');
      setSelected(null);
      await load();
    } catch (error) {
      toast.error(getApiErrorMessage(error));
    } finally {
      setIsSaving(false);
    }
  };

  const reopen = async () => {
    if (!selected || reopenReason.trim().length < 10) { toast.error('Explica por qué se reabre el expediente'); return; }
    setIsSaving(true);
    try { await complaintsAdminApi.reopen(selected.id, { reason: reopenReason.trim(), expectedUpdatedAt: selected.updatedAt }); toast.success('Reclamo reabierto'); setSelected(null); await load(); }
    catch (error) { toast.error(getApiErrorMessage(error)); } finally { setIsSaving(false); }
  };

  const assign = async () => {
    if (!selected) return;
    setIsSaving(true);
    try { await complaintsAdminApi.assign(selected.id, { userId: assignedTo ? Number(assignedTo) : null, reason: 'Asignación desde el expediente', expectedUpdatedAt: selected.updatedAt }); toast.success('Responsable actualizado'); await openDetail(selected.id); await load(); }
    catch (error) { toast.error(getApiErrorMessage(error)); } finally { setIsSaving(false); }
  };

  const escalate = async () => {
    if (!selected) return;
    const reason = window.prompt('Motivo del escalamiento a administración general:');
    if (!reason || reason.trim().length < 10) return;
    setIsSaving(true);
    try { await complaintsAdminApi.escalate(selected.id, { reason: reason.trim(), expectedUpdatedAt: selected.updatedAt }); toast.success('Reclamo escalado'); await openDetail(selected.id); await load(); }
    catch (error) { toast.error(getApiErrorMessage(error)); } finally { setIsSaving(false); }
  };

  const saveNote = async () => {
    if (!selected || note.trim().length < 5) return;
    setIsSaving(true);
    try { await complaintsAdminApi.note(selected.id, note.trim()); setNote(''); await openDetail(selected.id); toast.success('Nota interna guardada'); }
    catch (error) { toast.error(getApiErrorMessage(error)); } finally { setIsSaving(false); }
  };

  const downloadEvidence = async (evidenceId: number, fileName: string) => {
    if (!selected) return;
    try {
      const blob = await complaintsAdminApi.evidenceFile(selected.id, evidenceId);
      const url = URL.createObjectURL(blob); const link = document.createElement('a'); link.href = url; link.download = fileName; link.click(); URL.revokeObjectURL(url);
    } catch (error) { toast.error(getApiErrorMessage(error)); }
  };

  const uploadEvidence = async (file: File) => {
    if (!selected) return;
    const reader = new FileReader();
    reader.onload = async () => {
      try { await complaintsAdminApi.addEvidence(selected.id, { fileName: file.name, dataUrl: String(reader.result) }); await openDetail(selected.id); toast.success('Evidencia guardada'); }
      catch (error) { toast.error(getApiErrorMessage(error)); }
    };
    reader.readAsDataURL(file);
  };

  const filters: Array<{ value: FilterValue; label: string; count?: number }> = [
    { value: '', label: 'Todos' },
    { value: 'RECEIVED', label: 'Recibidos', count: summary?.received },
    { value: 'IN_PROGRESS', label: 'En proceso', count: summary?.inProgress },
    { value: 'RESOLVED', label: 'Atendidos', count: summary?.resolved },
  ];

  const overdueTotal = summary?.overdue ?? 0;
  const sections = [
    { items: [
      { value: 'inbox', label: 'Bandeja', icon: Inbox },
      { value: 'overdue', label: 'Vencidos', icon: Clock3,
        status: overdueTotal ? { label: String(overdueTotal), variant: 'danger' as const } : undefined },
    ] },
    { label: 'Configuración', items: [{ value: 'calendar', label: 'Calendario de atención', icon: CalendarDays }] },
  ];
  const activeHolidays = holidays.filter((day) => day.isActive);
  const hasListFilters = Boolean(search || (section === 'inbox' && filter));

  const list = isLoading ? <ModuleLoader /> : loadError ? (
    <LoadError message={loadError} onRetry={() => void load()} />
  ) : rows.length === 0 ? (
    <EmptyState
      icon={Inbox}
      title="No hay reclamos"
      description="No encontramos reclamos con los filtros seleccionados."
    />
  ) : null;

  return (
    <div className="grid min-w-0 gap-3 sm:gap-4">
      <AdminPageHeader
        className="mb-0"
        eyebrow="Administración"
        icon={BookText}
        title="Libro de Reclamaciones"
        description="Atiende cada reclamo dentro del plazo legal. El consumidor recibe tu respuesta por correo."
        action={
          <>
            {section !== 'calendar' && <Button
              variant="outline"
              size="sm"
              isLoading={isExporting}
              leftIcon={<Download className="size-4" />}
              onClick={() => void exportCsv()}
            >
              Exportar CSV
            </Button>}
            <Button variant="outline" size="sm" isLoading={section === 'calendar' ? isLoadingCalendar : isLoading} disabled={section === 'calendar' && isSavingHoliday} leftIcon={<RefreshCw className="size-4" />} onClick={() => void (section === 'calendar' ? loadCalendar() : load())}>
              Actualizar
            </Button>
          </>
        }
      />

      <ResponsiveSectionNav
        variant="sidebar"
        label="Sección de reclamaciones"
        navigationLabel="Secciones del Libro de Reclamaciones"
        value={section}
        groups={sections}
        onChange={changeSection}
      >
        <div className="@container grid min-w-0 gap-3 sm:gap-4">
          {section === 'calendar' ? (
            <FormSection
              title="Calendario de atención"
              icon={CalendarDays}
              density="compact"
              headingLevel={2}
              className="min-w-0"
              description="Los feriados y las excepciones se toman en cuenta al calcular el plazo de respuesta."
            >
              {isSuperAdmin && (
                <form className="mb-4 grid min-w-0 gap-3 border-b border-line pb-4" onSubmit={(event) => { event.preventDefault(); void saveHoliday(); }}>
                  <FormGrid maxColumns={2}>
                    <Input label="Agregar excepción o feriado" type="date" value={holidayDate} onChange={(event) => setHolidayDate(event.target.value)} disabled={isSavingHoliday} required />
                    <Input label="Nombre del día" value={holidayLabel} onChange={(event) => setHolidayLabel(event.target.value)} disabled={isSavingHoliday} minLength={3} maxLength={120} required />
                  </FormGrid>
                  <div className="flex justify-end">
                    <Button type="submit" size="sm" variant="outline" disabled={isLoadingCalendar} isLoading={isSavingHoliday}>Guardar calendario</Button>
                  </div>
                </form>
              )}
              {isLoadingCalendar ? (
                <ModuleLoader />
              ) : calendarError ? (
                <LoadError message={calendarError} onRetry={() => void loadCalendar()} />
              ) : activeHolidays.length ? (
                <ul aria-label="Feriados y excepciones vigentes" className="grid gap-2 @min-[600px]:grid-cols-2">
                  {activeHolidays.map((day) => (
                    <li key={day.holidayDate} className="grid min-w-0 gap-0.5 rounded-field bg-surface-muted px-3 py-2 text-sm @min-[400px]:grid-cols-[auto_1fr] @min-[400px]:gap-x-3">
                      <time dateTime={day.holidayDate} className="text-xs font-semibold text-ink-muted">{day.holidayDate}</time>
                      <span className="min-w-0 wrap-anywhere">{day.label}</span>
                    </li>
                  ))}
                </ul>
              ) : <p className="text-sm text-ink-muted">No hay feriados ni excepciones registrados.</p>}
            </FormSection>
          ) : (
            <>
              {overdueTotal > 0 && section === 'inbox' && (
                // El aviso es un BOTON: antes anunciaba los vencidos y no llevaba a ellos,
                // asi que la unica forma de encontrarlos era recorrer pagina por pagina
                // mirando las fechas en rojo.
                <button
                  type="button"
                  onClick={() => changeSection('overdue')}
                  className="flex min-h-11 w-full items-center gap-2 rounded-card border border-red-200 bg-red-50 px-4 py-2.5 text-left text-sm font-medium text-red-700 transition-colors hover:bg-red-100"
                >
                  {overdueTotal === 1
                    ? 'Hay 1 reclamo con el plazo de respuesta vencido.'
                    : `Hay ${overdueTotal} reclamos con el plazo de respuesta vencido.`}
                  <span className="ml-auto shrink-0 font-bold underline">Ver los vencidos</span>
                </button>
              )}

              {summary && section === 'inbox' && (
                <div className="grid grid-cols-2 gap-3 @min-[520px]:grid-cols-3 @min-[760px]:grid-cols-5">
                  <Metric label="Vence en 3 días" value={summary.dueSoon} tone={summary.dueSoon ? 'amber' : 'default'} />
                  <Metric label="Sin responsable" value={summary.unassigned} tone={summary.unassigned ? 'red' : 'default'} />
                  <Metric label="Escalados" value={summary.escalated} tone={summary.escalated ? 'amber' : 'default'} />
                  <Metric label="Reabiertos" value={summary.reopened} tone="default" />
                  <Metric label="Avisos fallidos" value={summary.notificationFailures} tone={summary.notificationFailures ? 'red' : 'default'} />
                </div>
              )}
              <FormSection
                title={section === 'overdue' ? 'Reclamos vencidos' : 'Bandeja de reclamos'}
                icon={section === 'overdue' ? Clock3 : Inbox}
                density="compact"
                headingLevel={2}
                className="min-w-0"
              >
                <div className="@container grid min-w-0 gap-3">
                  <ListToolbar
                    className="border-0 bg-transparent p-0 shadow-none sm:p-0"
                    ariaLabel="Buscar y filtrar reclamos"
                    search={{ label: 'Buscar reclamos', placeholder: 'Código, nombre o documento', value: search, onChange: changeSearch, wrapPlaceholder: true }}
                    onReset={hasListFilters ? () => patchParams({ estado: section === 'overdue' ? 'overdue' : '', q: '' }) : undefined}
                    filters={
                      section === 'inbox' && <ListToolbarFilterGroup
                        label="Estado del reclamo"
                        options={filters}
                        value={filter}
                        onChange={changeFilter}
                        ariaLabel="Filtrar reclamos por estado"
                      />
                    }
                  />

                  {list ?? (
                    <>
                      {/* Escritorio: tabla */}
                      <div className="hidden overflow-x-auto rounded-card border border-line bg-surface @min-[760px]:block">
                        <Table framed={false} className="w-full min-w-[720px] text-sm">
                          <caption className="sr-only">
                            Reclamos del Libro de Reclamaciones con su estado y su plazo de respuesta
                          </caption>
                          <Thead className="border-b border-line bg-surface-muted text-left text-xs uppercase tracking-wide text-ink-muted">
                            <Tr>
                              <Th scope="col" className="p-3">Código</Th>
                              <Th scope="col" className="p-3">Tipo</Th>
                              <Th scope="col" className="p-3">Consumidor</Th>
                              <Th scope="col" className="p-3">Estado</Th>
                              <Th scope="col" className="p-3">Vence</Th>
                              <Th scope="col" className="p-3"><span className="sr-only">Acciones</span></Th>
                            </Tr>
                          </Thead>
                          <Tbody>
                            {rows.map((row) => (
                              <Tr key={row.id} className="border-b border-line last:border-0">
                                <Td className="p-3 font-medium text-brand-700">{row.code}</Td>
                                <Td className="p-3 text-xs text-ink-muted">
                                  {TYPE_LABEL[row.type] ?? row.type}
                                  <span className="block text-label">{row.itemType === 'SERVICIO' ? 'Servicio' : 'Producto'}</span>
                                </Td>
                                <Td className="p-3">
                                  <p className="text-ink">{row.consumerName}</p>
                                  <p className="text-xs text-ink-muted">{row.email}</p>
                                </Td>
                                <Td className="p-3"><ComplaintStatusBadge status={row.status} /></Td>
                                <Td className={`p-3 text-xs ${isComplaintOverdue(row) ? 'font-semibold text-red-700' : 'text-ink-muted'}`}>
                                  {formatDate(row.dueAt)}
                                  {isComplaintOverdue(row) && <ComplaintOverdueBadge className="mt-1 flex w-fit" />}
                                </Td>
                                <Td className="p-3 text-right">
                                  <Button size="sm" variant="ghost" isLoading={loadingId === row.id} onClick={() => void openDetail(row.id)}>
                                    {row.status === 'RESOLVED' ? 'Ver' : 'Responder'}
                                  </Button>
                                </Td>
                              </Tr>
                            ))}
                          </Tbody>
                        </Table>
                      </div>

                      {/* Móvil: tarjetas apiladas con la acción dentro */}
                      <div className="grid gap-3 @min-[760px]:hidden">
                        {rows.map((row) => (
                          <Card key={row.id} className="p-4">
                            <div className="flex items-start justify-between gap-3">
                              <div>
                                <p className="font-bold text-brand-700">{row.code}</p>
                                <p className="mt-0.5 text-xs text-ink-muted">
                                  {TYPE_LABEL[row.type] ?? row.type} · {row.consumerName}
                                </p>
                              </div>
                              <ComplaintStatusBadge status={row.status} />
                            </div>
                            <div className="my-3 border-t border-line" />
                            <div className="flex items-end justify-between gap-3">
                              <div>
                                <p className="text-xs text-ink-muted">Vence</p>
                                <p className={`mt-0.5 text-sm font-semibold ${isComplaintOverdue(row) ? 'text-red-700' : 'text-ink'}`}>
                                  {formatDate(row.dueAt)}
                                </p>
                                {isComplaintOverdue(row) && <ComplaintOverdueBadge className="mt-1" />}
                              </div>
                              <Button size="sm" variant="ghost" isLoading={loadingId === row.id} onClick={() => void openDetail(row.id)}>
                                {row.status === 'RESOLVED' ? 'Ver' : 'Responder'}
                              </Button>
                            </div>
                          </Card>
                        ))}
                      </div>
                    </>
                  )}

                  {meta && meta.totalPages > 1 && !isLoading && !loadError && (
                    <div className="flex justify-center">
                      <Pagination page={meta.page} totalPages={meta.totalPages} onChange={changePage} />
                    </div>
                  )}
                </div>
              </FormSection>
            </>
          )}
        </div>
      </ResponsiveSectionNav>

      <Modal
        isOpen={selected !== null}
        onClose={() => setSelected(null)}
        icon={BookText}
        eyebrow={selected?.code ?? ''}
        title={selected ? `${TYPE_LABEL[selected.type] ?? selected.type} de ${selected.consumerName}` : ''}
        description={selected ? `Presentado el ${formatDate(selected.createdAt)} · responder antes del ${formatDate(selected.dueAt)}` : ''}
        maxWidth="md"
      >
        {selected && (
          <div className="grid gap-5">
            <section className="grid gap-3 sm:grid-cols-2">
              <Field label="Documento" value={`${selected.docType} ${selected.docNumber}`} />
              <Field label="Correo" value={selected.email} />
              {selected.phone && <Field label="Teléfono" value={selected.phone} />}
              {selected.address && <Field label="Dirección" value={selected.address} />}
              {selected.isMinor && <Field label="Apoderado" value={selected.guardianName ?? '—'} />}
              {selected.itemDescription && (
                <Field label="Bien o servicio" value={selected.itemDescription} />
              )}
              {selected.claimedAmount != null && (
                <Field label="Monto reclamado" value={formatCurrency(Number(selected.claimedAmount))} />
              )}
            </section>

            <section className="rounded-card border border-line bg-surface-muted p-3">
              <div className="flex items-end gap-3">
                <div className="min-w-0 flex-1">
                  <FieldLabel>Responsable</FieldLabel>
                  <select value={assignedTo} onChange={(event) => setAssignedTo(event.target.value)} className="h-10 w-full rounded-field border border-line bg-surface px-3 text-sm">
                    <option value="">Sin asignar</option>
                    {assignees.map((person) => <option key={person.id} value={person.id}>{[person.firstName, person.lastName].filter(Boolean).join(' ') || `Usuario #${person.id}`}</option>)}
                  </select>
                </div>
                <div className="flex gap-2"><Button size="sm" variant="outline" isLoading={isSaving} onClick={() => void assign()}>Guardar</Button><Button size="sm" variant="ghost" isLoading={isSaving} onClick={() => void escalate()}>Escalar</Button></div>
              </div>
              {selected.order && <p className="mt-2 text-xs text-ink-muted">Pedido vinculado: <strong>{selected.order.orderNumber}</strong> · {selected.order.status}</p>}
            </section>

            <section>
              <FieldLabel>Detalle</FieldLabel>
              <p className="whitespace-pre-line rounded-card bg-surface-muted p-3 text-sm text-ink">{selected.detail}</p>
            </section>
            <section>
              <FieldLabel>Lo que pide el consumidor</FieldLabel>
              <p className="whitespace-pre-line rounded-card bg-surface-muted p-3 text-sm text-ink">{selected.request}</p>
            </section>

            {selected.status === 'RESOLVED' ? (
              // Un reclamo ya atendido se muestra en solo lectura: reabrir el formulario
              // y reenviar sobrescribiria la respuesta legal y volveria a notificar al
              // consumidor. El boton de la fila dice "Ver", coherente con esto.
              <div className="border-t border-line pt-4">
                <FieldLabel>Respuesta enviada{selected.respondedAt ? ` · ${formatDate(selected.respondedAt)}` : ''}</FieldLabel>
                <p className="whitespace-pre-line rounded-card border border-brand-100 bg-brand-50/60 p-3 text-sm text-ink">
                  {selected.response ?? '—'}
                </p>
                <Textarea className="mt-3" value={reopenReason} onChange={(event) => setReopenReason(event.target.value)} rows={2} placeholder="Motivo para reabrir y corregir la atención" />
                <Button className="mt-2" variant="outline" isLoading={isSaving} leftIcon={<AlertTriangle className="size-4" />} onClick={() => void reopen()}>Reabrir expediente</Button>
              </div>
            ) : (
              <div className="border-t border-line pt-4">
                <FieldLabel>Tu respuesta</FieldLabel>
                <Textarea
                  value={response}
                  onChange={(event) => setResponse(event.target.value)}
                  rows={4}
                  placeholder="Explica al consumidor cómo se atiende su caso."
                />
                {selected.responses.length > 0 && <Textarea className="mt-3" value={responseReason} onChange={(event) => setResponseReason(event.target.value)} rows={2} placeholder="Motivo de corrección o nueva versión" />}
                <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
                  <div className="sm:w-56">
                    <Select
                      label="Marcar como"
                      value={responseStatus}
                      onChange={(event) => setResponseStatus(event.target.value as 'IN_PROGRESS' | 'RESOLVED')}
                    >
                      <SelectOption value="IN_PROGRESS">En proceso</SelectOption>
                      <SelectOption value="RESOLVED">Atendido</SelectOption>
                    </Select>
                  </div>
                  <Button leftIcon={<ShieldCheck className="size-4" />} isLoading={isSaving} onClick={() => void submitResponse()}>
                    Enviar respuesta
                  </Button>
                </div>
              </div>
            )}
            <section className="border-t border-line pt-4">
              <FieldLabel>Historial de respuestas y notificaciones</FieldLabel>
              <div className="grid gap-2">
                {selected.responses.length === 0 && <p className="text-sm text-ink-muted">Aún no hay respuestas versionadas.</p>}
                {selected.responses.map((entry) => <div key={entry.id} className="rounded-card border border-line p-3 text-sm"><div className="flex justify-between gap-3"><strong>Versión {entry.version} · {entry.status}</strong><span className="text-xs text-ink-muted">{entry.notificationStatus}</span></div><p className="mt-1 whitespace-pre-line">{entry.response}</p>{entry.reason && <p className="mt-1 text-xs text-ink-muted">Motivo: {entry.reason}</p>}{entry.notificationStatus === 'FAILED' && <Button className="mt-2" size="sm" variant="outline" onClick={() => void complaintsAdminApi.retryNotification(selected.id, entry.id).then(() => openDetail(selected.id)).catch((error) => toast.error(getApiErrorMessage(error)))}>Reintentar aviso</Button>}</div>)}
              </div>
            </section>

            <section className="border-t border-line pt-4">
              <FieldLabel>Notas internas</FieldLabel>
              <div className="flex gap-2"><Textarea value={note} onChange={(event) => setNote(event.target.value)} rows={2} placeholder="Solo visible para el equipo" /><Button size="sm" variant="outline" isLoading={isSaving} onClick={() => void saveNote()}>Guardar</Button></div>
              {selected.notes.map((entry) => <p key={entry.id} className="mt-2 rounded-card bg-amber-50 p-2 text-xs text-ink">{entry.note}</p>)}
            </section>

            <section className="border-t border-line pt-4">
              <FieldLabel>Evidencias protegidas</FieldLabel>
              <input type="file" accept="application/pdf,image/png,image/jpeg,image/webp" className="mb-2 block w-full text-xs" onChange={(event) => { const file = event.target.files?.[0]; if (file) void uploadEvidence(file); event.currentTarget.value = ''; }} />
              {selected.evidences.length === 0 ? <p className="text-sm text-ink-muted">No hay adjuntos.</p> : selected.evidences.map((evidence) => <div key={evidence.id} className="flex items-center justify-between rounded-card bg-surface-muted p-2 text-sm"><span>{evidence.fileName}</span><Button size="sm" variant="ghost" onClick={() => void downloadEvidence(evidence.id, evidence.fileName)}>Descargar</Button></div>)}
            </section>
          </div>
        )}
      </Modal>
    </div>
  );
};

const FieldLabel = ({ children }: { children: React.ReactNode }) => (
  <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-ink-muted">{children}</p>
);

const Field = ({ label, value }: { label: string; value: string }) => (
  <div>
    <FieldLabel>{label}</FieldLabel>
    <p className="text-sm text-ink">{value}</p>
  </div>
);

const Metric = ({ label, value, tone }: { label: string; value: number; tone: 'default' | 'amber' | 'red' }) => (
  <Card className={`p-3 ${tone === 'red' ? 'border-red-200 bg-red-50' : tone === 'amber' ? 'border-amber-200 bg-amber-50' : ''}`}>
    <p className="text-xs text-ink-muted">{label}</p>
    <p className="mt-1 text-xl font-bold text-ink">{value}</p>
  </Card>
);

export default AdminComplaintsPage;
