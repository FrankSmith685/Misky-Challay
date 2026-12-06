import { useEffect, useRef, useState } from 'react';
import { Button } from '@components/ui/Button';
import { Input } from '@components/ui/Input';
import { formatCurrency } from '@lib/format';
import { getApiErrorMessage } from '@services/api/client';
import type { InventorySaleReference } from './InventoryItemCreateModal';
import { inventoryUnitKey, matchesSalePackage } from '@features/catalog/inventorySetup';
import { isGroupedSaleFormat } from '@features/catalog/salePresentation';

export interface SalePriceSaveState { busy: boolean; blocked: boolean }

interface Props {
  reference: InventorySaleReference;
  inventoryUnit: string;
  disabled: boolean;
  onSave?: (totalPrice: number) => Promise<void>;
  onSaveStateChange: (state: SalePriceSaveState) => void;
}

const priceText = (reference: InventorySaleReference) => String(Number((reference.price / reference.quantity).toFixed(8)));

/** Edita el precio comercial y guarda en serie para conservar la última entrada. */
export const InventorySalePriceField = ({ reference, inventoryUnit, disabled, onSave, onSaveStateChange }: Props) => {
  const [unitPrice, setUnitPrice] = useState(() => priceText(reference));
  const [request, setRequest] = useState<{ id: number; price: number | null }>({ id: 0, price: null });
  const [status, setStatus] = useState<'saved' | 'pending' | 'saving' | 'invalid' | 'error'>('saved');
  const [running, setRunning] = useState(false);
  const [error, setError] = useState('');
  const latestId = useRef(0);
  const savedPrice = useRef(reference.price);
  const queue = useRef(Promise.resolve());
  const saveHandler = useRef(onSave);
  const mounted = useRef(true);
  const currentStatus = useRef(status);
  saveHandler.current = onSave;
  currentStatus.current = status;

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  useEffect(() => {
    if (currentStatus.current !== 'saved') return;
    savedPrice.current = reference.price;
    setUnitPrice(String(Number((reference.price / reference.quantity).toFixed(8))));
    setRequest({ id: ++latestId.current, price: null });
  }, [reference.price, reference.quantity, reference.unit]);

  useEffect(() => {
    onSaveStateChange({ busy: running || status === 'pending' || status === 'saving', blocked: status !== 'saved' });
  }, [onSaveStateChange, running, status]);

  useEffect(() => {
    if (request.price === null) return;
    const totalPrice = request.price;
    const timer = window.setTimeout(() => {
      queue.current = queue.current.then(async () => {
        if (!mounted.current || request.id !== latestId.current) return;
        if (totalPrice === savedPrice.current) { setStatus('saved'); return; }
        setRunning(true);
        setStatus('saving');
        try {
          if (!saveHandler.current) throw new Error('No tienes permiso para cambiar el precio de Catálogo.');
          await saveHandler.current(totalPrice);
          savedPrice.current = totalPrice;
          if (mounted.current && request.id === latestId.current) { setStatus('saved'); setError(''); }
        } catch (cause) {
          if (mounted.current && request.id === latestId.current) { setStatus('error'); setError(getApiErrorMessage(cause)); }
        } finally {
          if (mounted.current) setRunning(false);
        }
      });
    }, 700);
    return () => window.clearTimeout(timer);
  }, [request]);

  const changePrice = (raw: string) => {
    setUnitPrice(raw);
    setError('');
    const value = Number(raw);
    const total = Math.round((value * reference.quantity + Number.EPSILON) * 100) / 100;
    const valid = raw.trim() !== '' && Number.isFinite(value) && value > 0 && Number.isFinite(total) && total >= 0.01 && total <= 9_999_999_999.99;
    setRequest({ id: ++latestId.current, price: valid ? total : null });
    setStatus(valid ? 'pending' : 'invalid');
  };
  const totalPrice = request.price ?? reference.price;
  const sameUnit = inventoryUnitKey(inventoryUnit) === inventoryUnitKey(reference.unit);
  const packageMatch = Boolean(reference.saleFormat) && matchesSalePackage(reference.saleFormat, inventoryUnit);
  const perUnit = Number(unitPrice);

  return <div role="note" aria-label="Precio de venta de referencia" className="min-w-0 space-y-3 rounded-card border border-brand-100 bg-brand-50/65 p-4 text-sm leading-6">
    <p className="font-bold text-brand-800">Precio de venta</p>
    <Input label={isGroupedSaleFormat(reference.saleFormat) ? 'Precio equivalente por unidad' : 'Precio de venta por unidad'} shrinkLabel type="number" min="0.00000001" step="any" startAdornment="S/" endAdornment={`/ ${reference.unit}`}
      value={unitPrice} disabled={disabled || !onSave} onChange={event => changePrice(event.target.value)}
      error={status === 'invalid' ? 'Ingresa un precio positivo que dé un total de al menos S/ 0.01.' : undefined}
      hint={onSave ? 'Se calcula desde Catálogo. Al editarlo, el total se guarda automáticamente.' : 'Precio definido en Catálogo por cada unidad de su contenido.'} />
    <p className="break-words">{reference.name}: <strong>{formatCurrency(totalPrice)}</strong> por {reference.quantity} {reference.unit}.</p>
    {Number.isFinite(perUnit) && perUnit > 0 && <p className="break-words">{formatCurrency(totalPrice)} ÷ {reference.quantity} {reference.unit} = <strong>{new Intl.NumberFormat('es-PE', { style: 'currency', currency: 'PEN', minimumFractionDigits: 2, maximumFractionDigits: 8 }).format(perUnit)} por {reference.unit}</strong>.</p>}
    {packageMatch && <p className="text-ink-muted">Precio de venta de cada {inventoryUnit}: {formatCurrency(totalPrice)}. Incluye {reference.quantity} {reference.unit}.</p>}
    {!sameUnit && !packageMatch && <p className="text-ink-muted">Confirma una equivalencia para calcular el precio por {inventoryUnit}.</p>}
    {onSave && <p aria-live="polite" className="text-xs font-semibold text-brand-800">{status === 'pending' || status === 'saving' ? 'Guardando precio en Catálogo…' : status === 'saved' ? 'Precio sincronizado con Catálogo.' : status === 'invalid' ? 'Revisa el precio para continuar.' : 'El precio todavía no se ha guardado.'}</p>}
    {error && <div role="alert"><p className="text-red-800">{error}</p><Button size="sm" variant="outline" className="mt-2" onClick={() => { setRequest(current => ({ ...current, id: ++latestId.current })); setStatus('pending'); setError(''); }}>Reintentar guardado del precio</Button></div>}
  </div>;
};
