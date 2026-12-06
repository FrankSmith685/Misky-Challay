import { useEffect, useState } from 'react';
import { Image as ImageIcon, Loader2, X } from 'lucide-react';
import { getApiErrorMessage } from '@services/api/client';
import { Button } from '@components/ui/Button';
import { cakesApi } from '../cakes.service';
import { CakeReferenceViewer } from './CakeReferenceViewer';

export interface OrderDesignImage { id: number; kind: 'CUSTOMER_REFERENCE' | 'AI_PROPOSAL'; position: number }

function PrivateImage({ orderNumber, itemId, image }: { orderNumber: string; itemId: number; image: OrderDesignImage }) {
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const title = image.kind === 'AI_PROPOSAL' ? 'Propuesta con IA' : `Referencia del cliente${image.position ? ` ${image.position + 1}` : ''}`;
  useEffect(() => {
    let active = true;
    let objectUrl: string | null = null;
    setUrl(null); setError('');
    const request = image.id ? cakesApi.orderImage(orderNumber, itemId, image.id) : cakesApi.orderReference(orderNumber, itemId);
    void request.then((blob) => {
      if (!active) return;
      objectUrl = URL.createObjectURL(blob); setUrl(objectUrl);
    }).catch((cause) => { if (active) setError(getApiErrorMessage(cause)); });
    return () => { active = false; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [orderNumber, itemId, image.id, retry]);
  return <figure className="min-w-0 rounded-lg border border-line bg-white p-3">
    <figcaption className="mb-2 text-xs font-bold text-ink">{title}</figcaption>
    {url ? <CakeReferenceViewer title={title} alt={title} src={url} showLabel triggerClassName="block w-full"><img src={url} alt="" className="h-44 w-full rounded-md object-contain" /></CakeReferenceViewer> : error ? <div role="alert" className="text-xs text-red-700"><p>{error}</p><button type="button" onClick={() => setRetry((value) => value + 1)} className="mt-2 min-h-9 font-semibold underline">Reintentar imagen</button></div> : <p role="status" className="flex items-center gap-2 py-8 text-xs text-ink-muted"><Loader2 className="size-4 animate-spin" /> Cargando imagen…</p>}
    {image.kind === 'AI_PROPOSAL' && <p className="mt-2 text-label leading-5 text-ink-muted">Guía visual generada con IA. Preparar según los sabores, porciones e indicaciones del pedido; el acabado se confirma con el cliente.</p>}
  </figure>;
}

export const OrderCakeReference = ({ orderNumber, itemId, images, hasReference = true }: { orderNumber: string; itemId: number; images?: OrderDesignImage[]; hasReference?: boolean }) => {
  const [open, setOpen] = useState(false);
  const entries = images?.length ? [...images].sort((a, b) => Number(a.kind === 'AI_PROPOSAL') - Number(b.kind === 'AI_PROPOSAL') || a.position - b.position) : hasReference ? [{ id: 0, kind: 'CUSTOMER_REFERENCE' as const, position: 0 }] : [];
  if (!entries.length) return null;
  return <div className="mt-3" aria-label="Imágenes del diseño del pedido">
    <Button type="button" size="sm" variant="outline" aria-expanded={open} onClick={() => setOpen(!open)} leftIcon={open ? <X className="size-4" /> : <ImageIcon className="size-4" />}>{open ? 'Cerrar imágenes del diseño' : `Ver imágenes del diseño (${entries.length})`}</Button>
    {open && <div className="mt-3 grid gap-3 sm:grid-cols-2">{entries.map((image) => <PrivateImage key={image.id} orderNumber={orderNumber} itemId={itemId} image={image} />)}</div>}
  </div>;
};
