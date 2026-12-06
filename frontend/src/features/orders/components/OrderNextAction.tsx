import { CalendarClock, CreditCard } from 'lucide-react';
import { Button } from '@components/ui/Button';
import { formatCurrency } from '@lib/format';
import type { OrderWithPayment } from '@features/checkout/types';
import { formatOrderSchedule } from '../orderSchedule';

export function OrderNextAction({
  data,
  onPay,
  onDirectPayment,
  mobileFixedAction = false,
  busy,
}: {
  data: OrderWithPayment;
  onPay: () => void;
  onDirectPayment?: () => void;
  mobileFixedAction?: boolean;
  busy: boolean;
}) {
  const { order, payment } = data;
  const state = payment?.directPayment?.state;
  const pending = order.status === 'PENDING_PAYMENT';
  const terminal = ['CANCELLED', 'REFUNDED'].includes(order.status);
  if (terminal) return null;
  const needsPaymentHelp = state === 'EXPIRED' || state === 'REJECTED';
  const title = terminal
    ? order.status === 'REFUNDED'
      ? 'Pedido reembolsado'
      : 'Pedido cancelado'
    : state === 'REVIEW'
      ? 'Estamos verificando tu pago'
      : state === 'OBSERVED'
        ? 'Revisa los datos de tu pago'
        : needsPaymentHelp
          ? state === 'EXPIRED'
            ? 'El plazo de pago venció'
            : 'Revisa tu reporte con el taller'
          : pending
            ? 'Completa tu pago'
            : ((
                {
                  CONFIRMED: 'Tu pedido está confirmado',
                  PREPARING: 'Estamos preparando tu pedido',
                  READY:
                    order.deliveryType === 'PICKUP'
                      ? 'Tu pedido está listo para recoger'
                      : 'Tu pedido está listo',
                  OUT_FOR_DELIVERY: 'Tu pedido está en camino',
                  DELIVERED:
                    order.deliveryType === 'PICKUP' ? 'Pedido recogido' : 'Pedido entregado',
                } as Record<string, string>
              )[order.status] ?? 'Estado de tu pedido');
  const direct = Boolean(payment?.directPayment);
  const canPayOnline =
    pending && !direct && ['culqi', 'stripe', 'mercadopago', 'mock'].includes(payment?.provider ?? '');
  return (
    <section
      aria-label="Estado y siguiente paso"
      className="relative mt-5 flex min-w-0 flex-col gap-4 overflow-hidden rounded-2xl border border-brand-200 bg-white p-4 shadow-e2 sm:flex-row sm:items-center sm:justify-between sm:p-5"
    >
      <div className="flex min-w-0 items-start gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-brand-600 text-white shadow-sm">
          <CreditCard className="size-5" aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <p className="text-label-xs font-extrabold uppercase tracking-[.14em] text-brand-700">Siguiente paso</p>
          <h2 className="mt-1 text-lg font-black text-ink">{title}</h2>
        {!terminal && (
          <p className="mt-1 text-sm text-ink-muted">
            {state === 'REVIEW'
              ? 'Recibimos tu reporte. Te avisaremos cuando se confirme.'
              : state === 'OBSERVED'
                ? 'Corrige el reporte de la misma transferencia.'
                : needsPaymentHelp
                  ? 'Si ya transferiste, consulta al taller antes de volver a pagar.'
                  : pending && payment
                    ? `${formatCurrency(payment.amount ?? payment.directPayment?.amount ?? order.grandTotal)} ${payment.stage === 'DEPOSIT' ? 'de anticipo' : 'por pagar'}`
                    : 'Consulta aquí los avances de tu pedido.'}
          </p>
        )}
        {order.scheduledAt && !terminal && (
          <p className="mt-2 flex items-center gap-2 text-sm font-semibold text-brand-800">
            <CalendarClock className="size-4 shrink-0" />
            {formatOrderSchedule(order.scheduledAt, order.slot?.endsAt)}
          </p>
        )}
        </div>
      </div>
      {canPayOnline && (
        <Button className="w-full shrink-0 sm:w-auto" isLoading={busy} onClick={onPay} leftIcon={<CreditCard className="size-4" />}>
          Pagar pedido
        </Button>
      )}
      {direct && !terminal && ['AWAITING_PAYMENT', 'OBSERVED'].includes(state ?? '') && (
        <Button
          variant="outline"
          className={mobileFixedAction ? 'hidden w-full shrink-0 lg:inline-flex lg:w-auto' : 'w-full shrink-0 sm:w-auto'}
          onClick={onDirectPayment ?? (() =>
            document
              .getElementById('order-payment')
              ?.scrollIntoView({ behavior: 'smooth', block: 'start' }))}
        >
          {state === 'OBSERVED' ? 'Corregir reporte' : 'Ver datos de pago'}
        </Button>
      )}
    </section>
  );
}
