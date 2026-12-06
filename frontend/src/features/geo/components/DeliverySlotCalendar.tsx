import { useEffect, useMemo, useRef, useState } from 'react';
import { CalendarDays, Check, ChevronLeft, ChevronRight, Clock3, LoaderCircle } from 'lucide-react';
import type { DeliverySlot } from '../types';

const zone = 'America/Lima';
const datesPerPage = 7;
const dateParts = new Intl.DateTimeFormat('en-US', {
  timeZone: zone,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});
const dayKey = (value: string) => {
  const parts = dateParts.formatToParts(new Date(value));
  const part = (type: string) => parts.find((entry) => entry.type === type)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')}`;
};
const dateFromKey = (key: string) => new Date(`${key}T12:00:00Z`);
const weekdayLabel = (key: string) =>
  new Intl.DateTimeFormat('es-PE', {
    weekday: 'short',
    timeZone: 'UTC',
  })
    .format(dateFromKey(key))
    .replace('.', '');
const monthLabel = (key: string) =>
  new Intl.DateTimeFormat('es-PE', {
    month: 'short',
    timeZone: 'UTC',
  })
    .format(dateFromKey(key))
    .replace('.', '');
const fullDateLabel = (key: string) =>
  new Intl.DateTimeFormat('es-PE', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  }).format(dateFromKey(key));
const timeLabel = (value: string) =>
  new Intl.DateTimeFormat('es-PE', {
    timeZone: zone,
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(value));
const compactTimeLabel = (value: string) =>
  new Intl.DateTimeFormat('es-PE', {
    timeZone: zone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(new Date(value));
const isAllDaySlot = (slot: Pick<DeliverySlot, 'startsAt' | 'endsAt'>) =>
  new Date(slot.endsAt).getTime() - new Date(slot.startsAt).getTime() >= 23 * 60 * 60 * 1000;

interface DeliverySlotCalendarProps {
  id: string;
  deliveryType?: 'DELIVERY' | 'PICKUP';
  slots: DeliverySlot[];
  value: number | null;
  onChange: (id: number) => void;
  disabled?: boolean;
  loading?: boolean;
  refreshing?: boolean;
  loadError?: boolean;
  onRetry?: () => void;
  error?: string;
  hint?: string;
  emptyMessage?: string;
}

export const DeliverySlotCalendar = ({
  id,
  deliveryType = 'DELIVERY',
  slots,
  value,
  onChange,
  disabled = false,
  loading = false,
  refreshing = false,
  loadError = false,
  onRetry,
  error,
  hint,
  emptyMessage,
}: DeliverySlotCalendarProps) => {
  const fulfillment = deliveryType === 'PICKUP' ? 'recojo' : 'entrega';
  const available = useMemo(() => slots.filter((slot) => slot.available > 0), [slots]);
  const slotsByDay = useMemo(() => {
    const grouped = new Map<string, DeliverySlot[]>();
    for (const slot of available) {
      const key = dayKey(slot.startsAt);
      grouped.set(key, [...(grouped.get(key) ?? []), slot]);
    }
    for (const daySlots of grouped.values()) {
      daySlots.sort((a, b) => a.startsAt.localeCompare(b.startsAt));
    }
    return grouped;
  }, [available]);
  const dates = useMemo(() => [...slotsByDay.keys()].sort(), [slotsByDay]);
  const selected = available.find((slot) => slot.id === value);
  const selectedDay = selected ? dayKey(selected.startsAt) : null;
  const [day, setDay] = useState<string | null>(() => selectedDay ?? dates[0] ?? null);

  useEffect(() => {
    setDay((current) => (current && dates.includes(current) ? current : (dates[0] ?? null)));
  }, [dates]);

  useEffect(() => {
    if (selectedDay) setDay(selectedDay);
  }, [selectedDay]);

  const viewedDay = day && dates.includes(day) ? day : (selectedDay ?? dates[0] ?? null);
  const dayIndex = Math.max(0, dates.indexOf(viewedDay ?? ''));
  const pageStart = Math.floor(dayIndex / datesPerPage) * datesPerPage;
  const visibleDates = dates.slice(pageStart, pageStart + datesPerPage);
  const daySlots = viewedDay ? (slotsByDay.get(viewedDay) ?? []) : [];
  const dateStrip = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const strip = dateStrip.current;
    const active = strip?.querySelector<HTMLButtonElement>('[aria-pressed="true"]');
    if (!strip || !active) return;
    const left = active.offsetLeft;
    const right = left + active.offsetWidth;
    if (left < strip.scrollLeft) strip.scrollTo({ left: Math.max(0, left - 2) });
    else if (right > strip.scrollLeft + strip.clientWidth)
      strip.scrollTo({ left: right - strip.clientWidth + 2 });
  }, [viewedDay, pageStart, dates, loading, loadError]);

  return (
    <div
      id={id}
      role="group"
      aria-label={`Fechas y horarios de ${fulfillment}`}
      aria-busy={loading || refreshing}
      className="w-full min-w-0 max-w-full [contain:inline-size]"
      style={{ boxSizing: 'border-box' }}
    >
      {refreshing && (
        <p role="status" className="mb-3 text-xs text-ink-muted">
          Actualizando disponibilidad…
        </p>
      )}

      {loading ? (
        <div
          role="status"
          className="flex items-center gap-3 rounded-card border border-line bg-white p-4 text-sm text-ink-muted"
        >
          <LoaderCircle className="size-5 shrink-0 animate-spin text-brand-700" />
          Buscando fechas y horarios con cupo…
        </div>
      ) : loadError ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-card border border-line bg-white p-4"
        >
          <div className="flex items-start gap-3">
            <CalendarDays className="mt-0.5 size-5 shrink-0 text-brand-700" />
            <div>
              <p className="text-sm font-bold text-ink">No pudimos cargar los horarios</p>
              <p className="mt-1 text-xs leading-5 text-ink-muted">
                Comprueba tu conexión y vuelve a intentarlo.
              </p>
            </div>
          </div>
          {onRetry && (
            <button
              type="button"
              onClick={onRetry}
              className="min-h-10 rounded-field border border-brand-200 bg-white px-3 text-xs font-bold text-brand-700 transition-colors hover:bg-brand-50"
            >
              Reintentar
            </button>
          )}
        </div>
      ) : dates.length === 0 ? (
        <div className="flex items-start gap-3 rounded-card border border-line bg-white p-4">
          <CalendarDays className="mt-0.5 size-5 shrink-0 text-brand-700" />
          <div>
            <p className="text-sm font-bold text-ink">No hay horarios con cupo por ahora</p>
            <p className="mt-1 text-xs leading-5 text-ink-muted">
              {emptyMessage || 'Prueba otro local o vuelve a consultar más tarde.'}
            </p>
          </div>
        </div>
      ) : (
        <div className="min-w-0 space-y-4">
          <div className="min-w-0">
            <div className="mb-2 flex min-h-11 items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-ink">Fecha de {fulfillment}</h3>
                <p className="mt-0.5 text-xs text-ink-muted">
                  {dates.length} {dates.length === 1 ? 'fecha disponible' : 'fechas disponibles'}
                </p>
              </div>
              {dates.length > datesPerPage && (
                <div className="flex shrink-0 items-center gap-1.5">
                  <span className="mr-1 hidden text-xs text-ink-muted sm:inline">
                    {pageStart + 1}–{Math.min(pageStart + datesPerPage, dates.length)} de{' '}
                    {dates.length}
                  </span>
                  <button
                    type="button"
                    aria-label="Fechas anteriores"
                    title="Fechas anteriores"
                    disabled={disabled || pageStart === 0}
                    onClick={() => setDay(dates[pageStart - datesPerPage])}
                    className="grid size-11 shrink-0 place-items-center rounded-field border border-line bg-white text-ink transition-colors hover:border-brand-400 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <ChevronLeft className="size-4" />
                  </button>
                  <button
                    type="button"
                    aria-label="Fechas siguientes"
                    title="Fechas siguientes"
                    disabled={disabled || pageStart + datesPerPage >= dates.length}
                    onClick={() => setDay(dates[pageStart + datesPerPage])}
                    className="grid size-11 shrink-0 place-items-center rounded-field border border-line bg-white text-ink transition-colors hover:border-brand-400 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <ChevronRight className="size-4" />
                  </button>
                </div>
              )}
            </div>
            <div
              ref={dateStrip}
              role="group"
              aria-label="Fechas disponibles"
              className="relative grid min-w-0 grid-flow-col auto-cols-[minmax(64px,1fr)] gap-2 overflow-x-auto overscroll-x-contain rounded-card p-0.5 pb-2 [scrollbar-width:thin]"
            >
              {visibleDates.map((date) => {
                const isViewed = viewedDay === date;
                const isChosen = selectedDay === date;
                return (
                  <button
                    key={date}
                    type="button"
                    aria-label={`Ver horarios del ${fullDateLabel(date)}`}
                    aria-pressed={isViewed}
                    disabled={disabled}
                    onClick={() => setDay(date)}
                    style={{ boxSizing: 'border-box' }}
                    className={`relative flex h-[80px] min-w-0 flex-col items-center justify-center gap-0.5 rounded-card border px-2 py-1.5 text-center transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-700 disabled:cursor-not-allowed disabled:opacity-50 ${isViewed ? 'border-brand-700 bg-brand-700 text-white shadow-sm' : 'border-line bg-white text-ink hover:border-brand-400 hover:bg-brand-50'}`}
                  >
                    {isChosen && (
                      <Check className="absolute right-1 top-1 size-3" aria-hidden="true" />
                    )}
                    <span
                      className={`text-label-xs font-extrabold uppercase tracking-[.12em] ${isViewed ? 'text-white/75' : 'text-ink-muted'}`}
                    >
                      {weekdayLabel(date)}
                    </span>
                    <strong className="text-xl font-extrabold leading-none">
                      {Number(date.slice(-2))}
                    </strong>
                    <span
                      className={`text-xs capitalize ${isViewed ? 'text-white/85' : 'text-ink-muted'}`}
                    >
                      {monthLabel(date)}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="min-w-0 border-t border-line pt-4">
            <h3 className="flex items-center gap-2 text-sm font-bold text-ink">
              <Clock3 className="size-4 text-brand-700" aria-hidden="true" /> Horario de {fulfillment}
            </h3>
            <p className="mt-1 text-xs capitalize text-ink-muted">
              {viewedDay ? fullDateLabel(viewedDay) : 'Selecciona una fecha'}
            </p>
            <div className="mt-3 grid grid-cols-[repeat(auto-fit,minmax(min(100%,9rem),1fr))] gap-2">
              {daySlots.map((slot) => {
                const isChosen = value === slot.id;
                const allDay = isAllDaySlot(slot);
                return (
                  <button
                    key={slot.id}
                    type="button"
                    aria-pressed={isChosen}
                    aria-label={allDay ? 'Todo el día' : `${timeLabel(slot.startsAt)} – ${timeLabel(slot.endsAt)}`}
                    disabled={disabled}
                    onClick={() => onChange(slot.id)}
                    className={`flex min-h-12 min-w-0 items-center justify-between gap-1.5 rounded-field border px-2.5 py-2 text-left text-sm font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-700 disabled:cursor-not-allowed disabled:opacity-50 ${isChosen ? 'border-brand-700 bg-brand-50 text-brand-800' : 'border-line bg-white text-ink hover:border-brand-400 hover:bg-brand-50/50'}`}
                  >
                    <span className="whitespace-nowrap">
                      {allDay ? 'Todo el día' : `${compactTimeLabel(slot.startsAt)} – ${compactTimeLabel(slot.endsAt)}`}
                    </span>
                    <span
                      className={`grid size-4 shrink-0 place-items-center rounded-full border ${isChosen ? 'border-brand-700 bg-brand-700 text-white' : 'border-line'}`}
                      aria-hidden="true"
                    >
                      {isChosen && <Check className="size-3" />}
                    </span>
                  </button>
                );
              })}
            </div>
            <p className="mt-3 text-xs leading-5 text-ink-muted" aria-live="polite">
              {selected && selectedDay === viewedDay
                ? 'Horario elegido para tu pedido.'
                : selected
                  ? 'Tu horario anterior sigue guardado hasta que elijas otro.'
                  : 'Elige una franja para continuar con tu pedido.'}
            </p>
          </div>
        </div>
      )}

      {hint && <p className="mt-4 text-xs leading-5 text-ink-muted">{hint}</p>}
      {error && (
        <p role="alert" className="mt-3 text-xs text-red-700">
          {error}
        </p>
      )}
    </div>
  );
};
