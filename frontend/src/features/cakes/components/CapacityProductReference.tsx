import { useEffect, useState } from 'react';
import { Loader2, PackageCheck, RefreshCw } from 'lucide-react';
import { Button } from '@components/ui/Button';
import { getApiErrorMessage } from '@services/api/client';
import { cakesApi, type CakeConfiguration, type Station, type StationCapacity } from '../cakes.service';
import { formatDateOnly } from '@lib/format';

type Product = CakeConfiguration['product'];

/** Conserva el contexto de la receta sin convertir la capacidad en un filtro por producto. */
export const CapacityProductReference = ({ productId, cachedProduct, cachedConfiguration, station, stationLabel, workDate, capacity, capacityLoaded, canRead, onOpen }: {
  productId: number;
  cachedProduct?: Product;
  cachedConfiguration?: CakeConfiguration;
  station: Station;
  stationLabel: string;
  workDate: string;
  capacity?: StationCapacity;
  capacityLoaded: boolean;
  canRead: boolean;
  onOpen?: () => void;
}) => {
  const [configuration, setConfiguration] = useState<CakeConfiguration>();
  const [loading, setLoading] = useState(canRead && cachedConfiguration?.product.id !== productId);
  const [variantId, setVariantId] = useState<number>();
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let active = true;
    setError('');
    if (!canRead || cachedConfiguration?.product.id === productId) {
      setLoading(false);
      return;
    }
    setLoading(true); setConfiguration(undefined);
    void cakesApi.configuration().then(rows => {
      if (active) setConfiguration(rows.find(row => row.product.id === productId));
    }).catch(cause => { if (active) setError(getApiErrorMessage(cause)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [productId, cachedConfiguration, canRead, retry]);

  if (!canRead) return null;
  const row = cachedConfiguration?.product.id === productId ? cachedConfiguration : configuration?.product.id === productId ? configuration : undefined;
  const selected = row?.product ?? (cachedProduct?.id === productId ? cachedProduct : undefined);
  const ready = selected?.preparationMode === 'READY_STOCK';
  const variant = row?.variants.find(entry => entry.id === variantId) ?? row?.variants[0];
  const ownTimes = Object.values(variant?.productionMinutesJson ?? {}).some(value => Number(value) > 0);
  const required = Number((ownTimes ? variant?.productionMinutesJson : row?.profile.baseEffortJson)?.[station] ?? 0);
  const available = capacityLoaded && capacity ? Math.max(0, capacity.capacityMinutes - capacity.reservedMinutes - capacity.confirmedMinutes) : null;
  return <section aria-label="Producto seleccionado en Capacidad" className="mt-3 min-w-0 rounded-card border border-brand-200 bg-white p-3 sm:p-4">
    <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex min-w-0 items-start gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-card bg-brand-50 text-brand-700"><PackageCheck className="size-5" aria-hidden="true" /></span>
        <div className="min-w-0">
          <p className="text-xs font-bold uppercase tracking-wide text-brand-700">Producto seleccionado · Referencia</p>
          <h2 className="mt-1 break-words text-lg font-black text-ink">{selected?.name ?? (loading ? 'Cargando producto…' : error ? 'No pudimos cargar el producto' : 'Producto no disponible')}</h2>
          <p className="mt-1 text-xs leading-5 text-ink-muted">{ready ? 'Este producto se vende ya preparado y su disponibilidad se controla por existencias.' : 'Conservamos este producto para consultar sus tiempos y reglas.'}</p>
        </div>
      </div>
      {loading ? <Loader2 className="size-4 animate-spin text-brand-700" aria-label="Cargando referencia del producto" />
        : error ? <Button className="w-full shrink-0 sm:w-auto" size="sm" variant="outline" leftIcon={<RefreshCw className="size-4" />} onClick={() => setRetry(value => value + 1)}>Reintentar referencia</Button>
          : onOpen && <Button className="w-full shrink-0 sm:w-auto" size="sm" variant="outline" onClick={onOpen}>{selected ? 'Ver tiempos y reglas' : 'Elegir producto'}</Button>}
    </div>
    {error && <p role="alert" className="mt-2 text-xs leading-5 text-red-700">{error} Puedes seguir planificando la capacidad de la sucursal.</p>}
    {row && !ready && <div className="mt-4 border-t border-line pt-3" aria-label="Tiempo del producto y capacidad de la sucursal">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <p className="text-sm font-bold text-ink">{stationLabel} · {formatDateOnly(`${workDate}T12:00:00-05:00`)}</p>
        {row.variants.length > 1 && <label className="text-xs font-semibold text-ink-muted">Presentación de referencia
          <select value={variant?.id} onChange={event => setVariantId(Number(event.target.value))} className="ml-2 min-h-10 max-w-full rounded-field border border-line bg-white px-2 text-sm text-ink">
            {row.variants.map(entry => <option key={entry.id} value={entry.id}>{entry.name}{entry.isActive ? '' : ' · Inactiva'}</option>)}
          </select>
        </label>}
      </div>
      <dl className="mt-3 grid gap-2 sm:grid-cols-3">
        <div className="rounded-field bg-brand-50 p-3"><dt className="text-xs text-ink-muted">Esta presentación requiere</dt><dd className="mt-1 text-lg font-black text-brand-900">{required} min</dd><p className="mt-1 text-xs text-ink-muted">{variant?.name} · {ownTimes ? 'Tiempos propios' : 'Tiempos base'}</p></div>
        <div className="rounded-field border border-line p-3"><dt className="text-xs text-ink-muted">Trabajo planificado de la sucursal</dt><dd className="mt-1 text-lg font-black text-ink">{capacityLoaded ? capacity ? `${capacity.capacityMinutes} min` : 'Sin configurar' : 'Cargando…'}</dd><p className="mt-1 text-xs text-ink-muted">Entre todos los pedidos de esta etapa y día.</p></div>
        <div className="rounded-field border border-line p-3"><dt className="text-xs text-ink-muted">Todavía disponible en la sucursal</dt><dd className="mt-1 text-lg font-black text-ink">{available === null ? '—' : `${available} min`}</dd><p className="mt-1 text-xs text-ink-muted">Después de reservas y confirmaciones.</p></div>
      </dl>
      <p className="mt-2 text-xs leading-5 text-ink-muted">{!required ? `Esta presentación no tiene minutos de ${stationLabel.toLowerCase()} configurados.`
        : available === null ? 'Guarda la capacidad de este día para comparar los minutos disponibles.'
          : available < required ? `Esta etapa no alcanza para una presentación: necesita ${required} min y quedan ${available} min.`
            : `Un pedido de una presentación ocuparía ${required} min de esta etapa; quedarían ${available - required} min disponibles.`}
        {' '}Comparación de tiempos guardados, sin opciones adicionales. Las otras etapas y los insumos también deben tener disponibilidad.</p>
    </div>}
    <p className="mt-3 border-t border-line pt-2 text-xs leading-5 text-ink-muted"><strong className="text-ink">Alcance de la planificación:</strong> los minutos de abajo se comparten entre todos los productos por encargo de la sucursal.</p>
  </section>;
};
