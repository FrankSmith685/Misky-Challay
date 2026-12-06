import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Loader2, ZoomIn } from 'lucide-react';
import { getApiErrorMessage } from '@services/api/client';
import { Modal } from '@components/ui/Modal';
import { Button } from '@components/ui/Button';

interface CakeReferenceViewerProps {
  title: string;
  alt?: string;
  src?: string | null;
  load?: () => Promise<Blob>;
  children: ReactNode;
  triggerClassName?: string;
  showLabel?: boolean;
  triggerButton?: boolean;
  label?: string;
}

/** Visor común para referencias locales y privadas descargadas desde la API. */
export const CakeReferenceViewer = ({
  title,
  alt = title,
  src,
  load,
  children,
  triggerClassName = 'group block',
  showLabel = false,
  triggerButton = false,
  label = 'Ampliar imagen',
}: CakeReferenceViewerProps) => {
  const [open, setOpen] = useState(false);
  const [resolvedSrc, setResolvedSrc] = useState<string | null>(src ?? null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const objectUrl = useRef<string | null>(null);
  const request = useRef(0);

  useEffect(() => {
    if (src) setResolvedSrc(src);
  }, [src]);

  useEffect(() => () => {
    request.current += 1;
    if (objectUrl.current) URL.revokeObjectURL(objectUrl.current);
  }, []);

  const openViewer = async () => {
    setOpen(true);
    setError('');
    if (src || resolvedSrc || !load) return;
    const current = ++request.current;
    setLoading(true);
    try {
      const url = URL.createObjectURL(await load());
      if (current !== request.current) {
        URL.revokeObjectURL(url);
        return;
      }
      objectUrl.current = url;
      setResolvedSrc(url);
    } catch (cause) {
      if (current === request.current) setError(getApiErrorMessage(cause));
    } finally {
      if (current === request.current) setLoading(false);
    }
  };

  return <>
    {triggerButton ? <Button type="button" size="sm" variant="outline" className={triggerClassName} onClick={() => void openViewer()} aria-label={`Ampliar ${title.toLocaleLowerCase('es')}`}>
      {children}
    </Button> : <button type="button" className={triggerClassName} onClick={() => void openViewer()} aria-label={`Ampliar ${title.toLocaleLowerCase('es')}`}>
      {children}
      {showLabel && <span className="mt-1 inline-flex items-center gap-1 text-label font-semibold text-brand-700"><ZoomIn className="size-3.5" aria-hidden="true" />{label}</span>}
    </button>}
    <Modal isOpen={open} onClose={() => setOpen(false)} title={title} maxWidth="lg">
      <div className="flex min-h-40 items-center justify-center rounded-lg bg-surface-muted p-3 sm:min-h-64">
        {loading && <p role="status" className="flex items-center gap-2 text-sm text-ink-muted"><Loader2 className="size-4 animate-spin" />Cargando imagen…</p>}
        {!loading && error && <p role="alert" className="text-sm text-red-700">{error}</p>}
        {!loading && !error && resolvedSrc && <img src={resolvedSrc} alt={alt} className="max-h-[75vh] w-full object-contain" />}
      </div>
    </Modal>
  </>;
};
