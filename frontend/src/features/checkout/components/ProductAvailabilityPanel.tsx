import { useEffect, useId, useMemo, useRef, useState } from 'react';
import axios from 'axios';
import { CalendarClock, CheckCircle2, Clock3, MapPin, RefreshCw } from 'lucide-react';
import { Button } from '@components/ui/Button';
import { useAppState } from '@context/AppStateContext';
import { DeliverySlotCalendar } from '@features/geo/components/DeliverySlotCalendar';
import type { DeliverySlot } from '@features/geo/types';
import { useLiveRefresh } from '@services/realtime';
import { checkoutApi } from '../services/checkout.service';
import type { CheckoutInput, CheckoutItemInput, OrderQuote } from '../types';
import { deliveryDestinationKey, deliverySelectionKey, deliverySlotLabel, hasDeliveryDestination, type DeliveryPreference } from '../deliveryPreference';

const reasonText = (reasons: Array<{ code: string; message: string }>) => {
  if (reasons.some(reason => reason.code === 'NO_CAR_FLEET' || reason.code === 'CAR_CAPACITY'))
    return 'No hay entrega en auto con cupo para esta selección. Puedes consultar recojo en taller u otra fecha.';
  if (reasons.some(reason => reason.code === 'PRODUCTION_CAPACITY'))
    return 'No encontramos fechas con cupo de preparación para esta selección. Prueba otra cantidad o ubicación.';
  return 'No encontramos fechas disponibles para esta selección y ubicación. Puedes cambiar la cantidad, consultar otro taller o intentarlo más tarde.';
};

type Result = { key: string; slots: DeliverySlot[]; leadHours: number; error: boolean; refreshError?: boolean; emptyMessage: string };
type ImmediateResult = { key: string; quote?: OrderQuote; unavailable?: boolean; refreshError?: boolean };

/** Consulta exactamente las mismas reglas de insumos, producción y entrega que el checkout. */
export const ProductAvailabilityPanel = ({ item, minLeadHours = 0, readyStock = false, initialPreference, onChange }: {
  item: CheckoutItemInput | null;
  minLeadHours?: number;
  readyStock?: boolean;
  initialPreference?: DeliveryPreference;
  onChange: (value: DeliveryPreference | undefined) => void;
}) => {
  const context = useAppState();
  const { branchId, address, pickupBranch, deliveryType, openLocationModal } = context;
  const id = useId();
  const destinationKey = deliveryDestinationKey(context);
  const hasDestination = hasDeliveryDestination(context);
  const [opened, setOpened] = useState(Boolean(initialPreference));
  const [candidate, setCandidate] = useState(initialPreference ? { id: initialPreference.slotId, destinationKey: initialPreference.destinationKey } : null);
  const [result, setResult] = useState<Result>();
  const [immediateResult, setImmediateResult] = useState<ImmediateResult>();
  const [settledImmediateRequest, setSettledImmediateRequest] = useState('');
  const [settledRequest, setSettledRequest] = useState('');
  const [retry, setRetry] = useState(0);
  const inputKey = item && hasDestination ? JSON.stringify({
    items: [item], branchId: branchId ?? undefined, deliveryType, serviceMode: 'ASAP',
    address: deliveryType === 'DELIVERY' ? address ?? undefined : undefined, useWallet: false,
  } satisfies CheckoutInput) : '';
  const requestKey = `${inputKey}:${retry}`;
  const current = result?.key === inputKey ? result : undefined;
  const checking = Boolean(opened && inputKey && settledRequest !== requestKey);
  const loading = checking && (!current || current.error);
  const refreshing = checking && Boolean(current && !current.error);
  const immediate = immediateResult?.key === inputKey ? immediateResult : undefined;
  const checkingImmediate = Boolean(readyStock && inputKey && settledImmediateRequest !== requestKey);
  const canUseAsap = Boolean(immediate?.quote?.isOpenNow && !immediate.quote.requiresScheduledDelivery && !immediate.quote.schedulePending && !immediate.refreshError);
  const fulfillment = deliveryType === 'PICKUP' ? 'recojo' : 'entrega';
  const previousDestination = useRef(destinationKey);
  const slot = opened && !loading && !current?.error && candidate?.destinationKey === destinationKey
    ? current?.slots.find(entry => entry.id === candidate.id) : undefined;
  const quantity = item?.quantity;
  const selectionKey = item ? deliverySelectionKey(item) : '';
  const preference = useMemo<DeliveryPreference | undefined>(() => slot && branchId && quantity ? {
    slotId: slot.id, startsAt: slot.startsAt, endsAt: slot.endsAt,
    branchId, destinationKey, quantity, selectionKey,
  } : undefined, [slot, branchId, destinationKey, quantity, selectionKey]);

  useEffect(() => { onChange(preference); }, [preference, onChange]);
  useEffect(() => {
    if (previousDestination.current === destinationKey) return;
    previousDestination.current = destinationKey;
    setCandidate(null);
    if (readyStock) setOpened(false);
  }, [destinationKey, readyStock]);
  useLiveRefresh(['availability', 'production', 'delivery', 'coverage', 'inventory', 'catalog'],
    () => setRetry(value => value + 1), { enabled: (readyStock || opened) && Boolean(inputKey), intervalMs: 60000 });

  // Cotizar comprueba existencias, atención y reglas vigentes sin reservar ni crear pedidos.
  useEffect(() => {
    if (!readyStock || !inputKey) return;
    let active = true;
    const timer = window.setTimeout(() => {
      void checkoutApi.quote(JSON.parse(inputKey) as CheckoutInput).then(quote => {
        if (!active) return;
        setImmediateResult({ key: inputKey, quote });
        setSettledImmediateRequest(requestKey);
      }).catch(error => {
        if (!active) return;
        const unavailable = axios.isAxiosError(error) && error.response?.status === 422;
        setImmediateResult(previous => !unavailable && previous?.key === inputKey && previous.quote
          ? { ...previous, refreshError: true } : { key: inputKey, unavailable });
        setSettledImmediateRequest(requestKey);
      });
    }, 350);
    return () => { active = false; window.clearTimeout(timer); };
  }, [readyStock, inputKey, requestKey]);

  useEffect(() => {
    if (!opened || !inputKey) return;
    let active = true;
    const timer = window.setTimeout(() => {
      void checkoutApi.availability(JSON.parse(inputKey) as CheckoutInput).then(response => {
        if (!active) return;
        setResult({ key: inputKey, slots: response.slots.filter(entry => entry.available > 0 && new Date(entry.startsAt).getTime() > Date.now()),
          leadHours: response.leadHours, error: false, emptyMessage: readyStock
            ? 'No encontramos horarios programados con cupo. Puedes consultar la opción «Lo antes posible» al finalizar la compra.'
            : reasonText(response.reasons) });
        setSettledRequest(requestKey);
      }).catch(error => {
        if (!active) return;
        const unavailable = axios.isAxiosError(error) && error.response?.status === 422;
        setResult(previous => !unavailable && previous?.key === inputKey && !previous.error
          ? { ...previous, refreshError: true }
          : { key: inputKey, slots: [], leadHours: minLeadHours, error: !unavailable,
            emptyMessage: 'No hay disponibilidad para esta selección. Prueba otra cantidad o cambia la entrega o el recojo.' });
        setSettledRequest(requestKey);
      });
    }, 350);
    return () => { active = false; window.clearTimeout(timer); };
  }, [opened, inputKey, requestKey, minLeadHours, readyStock]);

  return <section aria-label="Disponibilidad de tu selección" className="min-w-0 rounded-card border border-brand-200 bg-white p-4 sm:p-5">
    <div className="flex items-start gap-3">
      <CalendarClock className="mt-0.5 size-5 shrink-0 text-brand-700" />
      <div className="min-w-0 flex-1">
        <h2 className="text-base font-bold text-ink">{readyStock ? `Disponibilidad para ${fulfillment}` : deliveryType === 'PICKUP' ? '¿Cuándo lo recogerás?' : '¿Cuándo lo necesitas?'}</h2>
        <p className="mt-1 text-sm leading-6 text-ink-muted">{readyStock
          ? 'Según las existencias y el horario del local.'
          : 'Consulta fechas con cupo para la presentación, cantidad y opciones que elegiste.'}</p>
        {!readyStock && (current?.leadHours ?? minLeadHours) > 0 && <p className="mt-1 text-xs text-brand-800">Anticipación mínima: {current?.leadHours ?? minLeadHours} horas.</p>}
      </div>
      {readyStock && !opened && <Button size="sm" variant="ghost" className="size-9 shrink-0 p-0" aria-label="Actualizar disponibilidad" title="Actualizar disponibilidad" disabled={checkingImmediate || !inputKey} onClick={() => setRetry(value => value + 1)}><RefreshCw className={`size-4 ${checkingImmediate ? 'animate-spin' : ''}`} /></Button>}
    </div>
    <div className="mt-3 flex flex-wrap items-center gap-3 rounded-field bg-surface-muted/60 p-3">
      <MapPin className="size-4 shrink-0 text-brand-700" />
      <p className="min-w-0 flex-1 basis-40 break-words text-xs leading-5 text-ink-muted">{hasDestination
        ? `${deliveryType === 'PICKUP' ? 'Recojo en' : 'Entrega en'} ${deliveryType === 'PICKUP' ? pickupBranch?.name : address?.line1}`
        : 'Elige dónde recibir tu pedido para consultar fechas.'}</p>
      <Button size="sm" variant="outline" onClick={() => openLocationModal()}>{hasDestination ? 'Cambiar entrega o recojo' : 'Elegir ubicación'}</Button>
      {opened && current && !current.error && <Button size="sm" variant="ghost" disabled={checking || checkingImmediate} onClick={() => setRetry(value => value + 1)}>Actualizar disponibilidad</Button>}
    </div>
    {!item && <p className="mt-3 text-sm text-ink-muted">Completa la presentación y las opciones obligatorias para consultar tu selección.</p>}
    {readyStock && !opened && item && hasDestination && <div role="status" className="mt-3 rounded-field bg-surface-muted/60 p-3 text-sm leading-6">
      {checkingImmediate ? <span className="flex items-center gap-2 text-ink-muted"><Clock3 className="size-4 shrink-0" />Comprobando existencias y horario…</span>
        : !immediate?.quote || immediate.refreshError ? <div>
          <p className="font-semibold text-ink">{immediate?.unavailable ? 'No hay disponibilidad para esta selección.' : 'No pudimos comprobar la disponibilidad inmediata.'}</p>
          <p className="mt-1 text-xs text-ink-muted">{immediate?.unavailable ? 'Revisa la cantidad o consulta otro local.' : 'Vuelve a consultar antes de continuar.'}</p>
          <Button className="mt-2" size="sm" variant="outline" onClick={() => setRetry(value => value + 1)}>Reintentar disponibilidad</Button>
        </div>
        : immediate.quote.requiresScheduledDelivery ? <p className="font-semibold text-ink">Esta selección requiere programar el {fulfillment}.</p>
        : !immediate.quote.isOpenNow ? <><p className="font-semibold text-ink">El local está cerrado.</p><p className="text-xs text-ink-muted">Programa tu {fulfillment} en un horario disponible.</p></>
        : canUseAsap ? <><p className="flex items-center gap-2 font-semibold text-green-900"><CheckCircle2 className="size-4 shrink-0" />{deliveryType === 'PICKUP' ? (readyStock ? 'Recojo estimado' : 'Recojo lo antes posible') : 'Entrega lo antes posible'}</p>{immediate.quote.etaMinutes > 0 && <p className="mt-1 text-xs text-ink-muted">{deliveryType === 'PICKUP' ? (readyStock ? 'Disponible para recojo en aproximadamente' : 'Preparación estimada') : 'Tiempo estimado'}: {immediate.quote.etaMinutes} min.</p>}</>
        : <p className="font-semibold text-ink">Programa tu {fulfillment} en un horario disponible.</p>}
    </div>}
    {!opened && <Button className="mt-3 w-full sm:w-auto" size="sm" variant="outline" disabled={!item || !hasDestination} onClick={() => setOpened(true)}>{readyStock ? `Programar ${fulfillment}` : 'Consultar fechas y horarios'}</Button>}
    {readyStock && opened && <Button className="mt-3 w-full sm:w-auto" size="sm" variant="outline" onClick={() => { setCandidate(null); setOpened(false); }}>{canUseAsap ? deliveryType === 'PICKUP' ? 'Recoger lo antes posible' : 'Recibir lo antes posible' : 'Ver disponibilidad inmediata'}</Button>}
    {opened && item && hasDestination && <div className="mt-4">
      {current && !current.error && candidate?.destinationKey === destinationKey && !slot && <p role="status" className="mb-3 rounded-field border border-amber-200 bg-amber-50 p-3 text-sm leading-6 text-amber-900">La fecha que elegiste ya no tiene cupo para esta selección. Elige otra fecha u horario disponible.</p>}
      {current?.refreshError && <p role="status" className="mb-3 rounded-field border border-amber-200 bg-amber-50 p-3 text-sm leading-6 text-amber-900">No pudimos actualizar los horarios. Mostramos la última consulta; pulsa «Actualizar disponibilidad» para comprobarlos de nuevo.</p>}
      <DeliverySlotCalendar id={id} deliveryType={deliveryType} slots={current?.slots ?? []} value={slot?.id ?? null}
        onChange={value => setCandidate({ id: value, destinationKey })} loading={loading} refreshing={refreshing}
        loadError={current?.error} onRetry={() => setRetry(value => value + 1)} emptyMessage={current?.emptyMessage} />
      {slot && !current?.refreshError && <p role="status" className="mt-3 flex items-start gap-2 rounded-field border border-green-200 bg-green-50 p-3 text-sm leading-6 text-green-900"><CheckCircle2 className="mt-1 size-4 shrink-0" /><span>Hay disponibilidad para tu selección: <strong>{deliverySlotLabel(slot)}</strong>.</span></p>}
    </div>}
    {(opened || !readyStock) && <p className="mt-3 text-xs leading-5 text-ink-muted">Disponibilidad al momento de consultar. El cupo se reserva al crear el pedido. Al finalizar la compra comprobaremos todos los productos juntos.</p>}
  </section>;
};
