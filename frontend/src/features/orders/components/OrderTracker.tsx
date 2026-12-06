import { CheckCircle2, XCircle } from 'lucide-react';
import { Timeline, type TimelineItem } from '@components/ui/Timeline';
import { formatDate } from '@lib/format';
import { cn } from '@lib/cn';
import { formatOrderSchedule } from '../orderSchedule';

/**
 * Seguimiento visual del pedido: la linea feliz de estados con la hora real de cada
 * paso alcanzado. Los pasos futuros van apagados; el actual, destacado arriba.
 *
 * La linea se ramifica por tipo de entrega: el recojo en tienda no pasa por
 * "En camino" y su paso final es "Recogido", no "Entregado".
 *
 * Se dibuja de dos formas segun el ancho: barra horizontal en movil (la vertical
 * gastaba media pantalla justo en lo que se venia a mirar) y linea de tiempo con
 * horas en escritorio. Solo una existe a la vez, asi que no se duplica el contenido.
 */
const DELIVERY_STEPS = [
  'PENDING_PAYMENT',
  'CONFIRMED',
  'PREPARING',
  'READY',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
] as const;

const PICKUP_STEPS = ['PENDING_PAYMENT', 'CONFIRMED', 'PREPARING', 'READY', 'DELIVERED'] as const;

const STEP_LABEL: Record<string, string> = {
  PENDING_PAYMENT: 'Pedido recibido',
  CONFIRMED: 'Pago confirmado',
  PREPARING: 'En preparación',
  READY: 'Listo',
  OUT_FOR_DELIVERY: 'En camino',
  DELIVERED: 'Entregado',
};

const TERMINAL = ['CANCELLED', 'REFUNDED'];

const currentStatusCopy = (order: TrackedOrder): { title: string; description: string } => {
  if (order.status === 'CANCELLED') return { title: 'Pedido cancelado', description: order.cancelReason || 'El pedido ya no continuará en preparación ni entrega.' };
  if (order.status === 'REFUNDED') return { title: 'Pedido reembolsado', description: 'El pedido fue cerrado y el importe quedó reembolsado.' };
  if (order.status === 'DELIVERED') {
    return order.deliveryType === 'PICKUP'
      ? { title: 'Pedido recogido', description: 'El pedido fue entregado en el taller.' }
      : { title: 'Pedido entregado', description: 'El pedido llegó a la dirección indicada.' };
  }
  if (order.status === 'OUT_FOR_DELIVERY') return { title: 'Pedido en camino', description: 'El repartidor ya lleva tu pedido.' };
  if (order.status === 'READY') {
    return order.deliveryType === 'PICKUP'
      ? { title: 'Listo para recoger', description: 'Tu pedido está preparado y te espera en el taller.' }
      : { title: 'Listo para entregar', description: 'Tu pedido está preparado y pasará a la siguiente etapa.' };
  }
  if (order.status === 'PREPARING') return { title: 'En preparación', description: 'Estamos preparando tu pedido.' };
  if (order.status === 'CONFIRMED') return { title: 'Pedido confirmado', description: 'Recibimos tu pago y estamos coordinando el pedido.' };
  return { title: 'Esperando pago', description: 'Completa el pago para continuar con tu pedido.' };
};

export interface TrackedOrder {
  status: string;
  deliveryType: 'DELIVERY' | 'PICKUP';
  serviceMode: 'ASAP' | 'SCHEDULED';
  scheduledAt: string | null;
  scheduledEndsAt?: string | null;
  cancelReason?: string | null;
  statusHistory?: Array<{ toStatus: string; createdAt: string }>;
}

export const OrderTracker = ({ order }: { order: TrackedOrder }) => {
  const history = order.statusHistory ?? [];
  const reachedAt = new Map(history.map((entry) => [entry.toStatus, entry.createdAt]));
  // Los productos preparados pueden pasar de CONFIRMED a READY sin entrar en
  // preparacion. No mostramos una etapa que nunca ocurrio; los pedidos que si
  // registraron PREPARING conservan el flujo completo.
  const reachedPreparation = reachedAt.has('PREPARING') || order.status === 'PREPARING';
  const reachedReadyOrBeyond = ['READY', 'OUT_FOR_DELIVERY', 'DELIVERED'].includes(order.status)
    || ['READY', 'OUT_FOR_DELIVERY', 'DELIVERED'].some((status) => reachedAt.has(status));
  const skipPreparation = !reachedPreparation && reachedReadyOrBeyond;
  const baseSteps = order.deliveryType === 'DELIVERY' ? DELIVERY_STEPS : PICKUP_STEPS;
  const steps = skipPreparation
    ? baseSteps.filter((status) => status !== 'PREPARING')
    : baseSteps;
  const isTerminal = TERMINAL.includes(order.status);

  // El paso final se rotula "Recogido" en recojo en tienda.
  const label = (status: string): string =>
    status === 'DELIVERED' && order.deliveryType === 'PICKUP'
      ? 'Recogido'
      : (STEP_LABEL[status] ?? status);

  // Indice del paso mas avanzado que se alcanzo. Marcar "done" hasta ahi (y no solo
  // los que aparecen en el historial) evita huecos visuales si falta un intermedio,
  // y da el comportamiento normal de una barra de progreso. Para un pedido terminal,
  // el estado CANCELLED/REFUNDED no esta en `steps`, asi que se ignora y quedan
  // marcados solo los pasos que si ocurrieron antes del corte.
  const maxReachedIndex = steps.reduce(
    (max, status, index) => (reachedAt.has(status) ? index : max),
    -1,
  );

  const progress = steps.map((status, index) => ({
    label: label(status),
    meta: reachedAt.get(status) ? formatDate(reachedAt.get(status)!) : undefined,
    done: index <= maxReachedIndex,
  }));
  const items: TimelineItem[] = progress.map((step) => ({
    title: step.label,
    meta: step.meta,
    done: step.done,
  }));

  const reachedCount = maxReachedIndex + 1;
  const nextStep = isTerminal ? undefined : progress[maxReachedIndex + 1]?.label;
  const currentMeta = progress[maxReachedIndex]?.meta;
  const current = currentStatusCopy(order);

  if (isTerminal) {
    const terminalHistory = history
      .filter((entry) => entry.toStatus === order.status)
      .slice(-1)[0];
    const terminalItems: TimelineItem[] = history.map((entry) => ({
      title: entry.toStatus === order.status ? current.title : label(entry.toStatus),
      meta: formatDate(entry.createdAt),
      done: true,
    }));
    return (
      <section className="rounded-card border border-line bg-white p-4 shadow-e1 sm:p-5" aria-label="Seguimiento del pedido">
      <div role="status" aria-live="polite">
        <div className="rounded-xl border border-red-200 bg-red-50/80 p-4">
          <div className="flex items-start gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-red-100 text-red-700">
              <XCircle className="size-5" />
            </span>
            <div className="min-w-0">
              <p className="text-label-xs font-extrabold uppercase tracking-[.14em] text-red-700">Estado final</p>
              <p className="mt-1 text-lg font-black text-ink">{current.title}</p>
              <p className="mt-1 text-sm leading-5 text-ink-muted">{current.description}</p>
              {terminalHistory?.createdAt && (
                <p className="mt-2 text-xs font-semibold text-red-800">Actualizado el {formatDate(terminalHistory.createdAt)}</p>
              )}
            </div>
          </div>
        </div>
        {history.length > 0 && (
          <details className="mt-5 border-t border-line px-1 pt-4">
            <summary className="flex min-h-12 cursor-pointer items-center justify-between gap-3 text-sm font-bold text-ink">
              <span>Ver historial del pedido</span>
              <span className="text-xs font-semibold text-ink-muted">{history.length} eventos</span>
            </summary>
            <div className="py-3">
              <Timeline items={terminalItems} />
            </div>
          </details>
        )}
      </div>
      </section>
    );
  }

  return (
    <section className="rounded-card border border-line bg-white p-4 shadow-e1 sm:p-5" aria-label="Seguimiento del pedido">
      <div
        className={cn(
          'rounded-xl border p-3.5',
          isTerminal ? 'border-red-200 bg-red-50' : 'border-brand-200 bg-brand-50/70',
        )}
        role="status"
        aria-live="polite"
      >
        <div className="flex items-start gap-3">
          <span className={cn(
            'grid size-10 shrink-0 place-items-center rounded-xl',
            isTerminal ? 'bg-red-100 text-red-700' : 'bg-brand-100 text-brand-700',
          )}>
            {isTerminal ? <XCircle className="size-5" /> : <CheckCircle2 className="size-5" />}
          </span>
          <div className="min-w-0">
            <p className={cn('text-[11px] font-black uppercase tracking-[.14em]', isTerminal ? 'text-red-700' : 'text-brand-700')}>
              Estado actual
            </p>
            <p className="mt-1 text-base font-black text-ink">{current.title}</p>
            <p className="mt-1 text-sm leading-5 text-ink-muted">{current.description}</p>
            {order.serviceMode === 'SCHEDULED' && order.scheduledAt && (
              <p className="mt-2 text-xs font-semibold text-brand-800">
                Programado para el {formatOrderSchedule(order.scheduledAt, order.scheduledEndsAt)}
              </p>
            )}
          </div>
        </div>
      </div>

      <div className="mt-5 border-t border-line pt-5">
      <div className="mb-3 flex items-center justify-between gap-3">
        <p className="text-xs font-black uppercase tracking-[.14em] text-ink-muted">Historial del pedido</p>
        <span className="text-xs font-semibold text-ink-muted">{Math.max(reachedCount, 1)} de {progress.length} pasos</span>
      </div>

      <div className="lg:hidden">
        <ol className="flex gap-1" aria-label="Progreso del pedido">
          {progress.map((step) => (
            <li key={step.label} className="min-w-0 flex-1">
              <span
                className={cn('block h-1.5 rounded-xs', step.done ? 'bg-brand-600' : 'bg-line')}
              />
              <span className="sr-only">
                {step.label}: {step.done ? 'completado' : 'pendiente'}
              </span>
            </li>
          ))}
        </ol>
        <p className="mt-2 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-xs text-ink-muted">
          <span className="font-semibold text-ink">Progreso del pedido</span>
          {nextStep ? <span>Sigue: {nextStep}</span> : currentMeta && <span>{currentMeta}</span>}
        </p>
      </div>

      <div className="hidden rounded-xl bg-surface-muted/60 p-3 lg:block">
        <Timeline items={items} />
      </div>
      </div>
    </section>
  );
};
