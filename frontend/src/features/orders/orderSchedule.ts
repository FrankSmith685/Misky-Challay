const LIMA = 'America/Lima';

const dateFormatter = new Intl.DateTimeFormat('es-PE', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  timeZone: LIMA,
});

const timeFormatter = new Intl.DateTimeFormat('es-PE', {
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
  timeZone: LIMA,
});

const validDate = (value: string | null | undefined): Date | null => {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
};

/** Ventana legible para el cliente: "Jue 3 dic · 12:00–12:30". */
export const formatOrderSchedule = (startsAt: string | null | undefined, endsAt?: string | null) => {
  const start = validDate(startsAt);
  if (!start) return 'Fecha por confirmar';

  const parts = dateFormatter.formatToParts(start);
  const weekday = parts.find((part) => part.type === 'weekday')?.value ?? '';
  const day = parts.find((part) => part.type === 'day')?.value ?? '';
  const month = parts.find((part) => part.type === 'month')?.value ?? '';
  const date = `${weekday.charAt(0).toUpperCase()}${weekday.slice(1)}. ${day} ${month}.`;
  const startTime = timeFormatter.format(start);
  const end = validDate(endsAt);
  const endTime = end ? timeFormatter.format(end) : null;
  return `${date} · ${startTime}${endTime ? `–${endTime}` : ''}`;
};
