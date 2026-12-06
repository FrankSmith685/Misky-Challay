import { useEffect, useRef, useState } from 'react';
import { ImagePlus, Trash2 } from 'lucide-react';
import { Button } from '@components/ui/Button';
import { Dropzone } from '@components/ui/Dropzone';
import { CakeReferenceQuality } from './CakeReferenceQuality';
import { CakeReferenceViewer } from './CakeReferenceViewer';

const ACCEPT = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_BYTES = 5_000_000;

export const CakeReferenceUpload = ({ file, onChange, disabled = false, existingDataUrl, largePreview = false }: {
  file: File | null;
  onChange: (file: File | null) => void;
  disabled?: boolean;
  existingDataUrl?: string | null;
  largePreview?: boolean;
}) => {
  const input = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    if (!file) { setPreview(''); return; }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  const select = (next: File) => {
    if (!ACCEPT.includes(next.type) || next.size === 0 || next.size > MAX_BYTES) {
      setError('Elige una imagen JPG, PNG o WebP de hasta 5 MB.');
      return;
    }
    setError('');
    onChange(next);
  };

  const source = preview || existingDataUrl;
  const fileSize = file && (file.size >= 1_000_000
    ? `${(file.size / 1_000_000).toFixed(1)} MB`
    : `${Math.max(1, Math.round(file.size / 1000))} KB`);

  return <div className="min-w-0">
    {(file || existingDataUrl) ? <div className="overflow-hidden rounded-field border border-line bg-white">
      <div className={`min-w-0 gap-3 p-3 sm:p-4 ${largePreview ? 'grid' : 'flex items-start'}`}>
        {source && (
          <CakeReferenceViewer
            title="Imagen de referencia"
            alt="Imagen de referencia seleccionada"
            src={source}
            showLabel
            label="Ampliar"
            triggerClassName={largePreview ? 'cake-reference-preview' : 'group block w-16 shrink-0 text-center sm:w-20'}
          >
            <img
              src={source}
              alt={largePreview ? 'Imagen de referencia seleccionada' : ''}
              className={largePreview ? undefined : 'size-16 rounded-lg border border-line bg-surface-muted object-contain sm:size-20'}
            />
          </CakeReferenceViewer>
        )}
        <div className={largePreview ? 'order-first flex min-w-0 items-center justify-between gap-3' : 'min-w-0 flex-1'}>
          <p className={`text-sm font-medium leading-5 text-ink ${largePreview ? 'min-w-0 truncate' : 'break-all'}`} title={largePreview ? file?.name : undefined}>
            {file?.name ?? 'Foto de tu torta guardada'}
          </p>
          {fileSize && <p className={`text-xs text-ink-muted ${largePreview ? 'shrink-0' : 'mt-1'}`}>{fileSize}</p>}
          {!largePreview && <p className="mt-2 text-xs leading-5 text-ink-muted">Usaremos esta imagen para orientar el estilo de tu propuesta.</p>}
        </div>
      </div>
      <div className="px-3 pb-3 empty:hidden sm:px-4"><CakeReferenceQuality source={source} /></div>
      <div className="flex flex-nowrap gap-2 border-t border-line p-3">
        <Button type="button" size="sm" variant="outline" leftIcon={<ImagePlus className="size-4" />} onClick={() => input.current?.click()} disabled={disabled} className="min-w-0 flex-1">
          <span>Cambiar<span className="hidden sm:inline"> imagen</span></span>
        </Button>
        <Button type="button" size="sm" variant="ghost" leftIcon={<Trash2 className="size-4" />} onClick={() => { onChange(null); setError(''); }} disabled={disabled} className="min-w-0 flex-1">
          <span>Quitar<span className="hidden sm:inline"> imagen</span></span>
        </Button>
      </div>
      <input ref={input} type="file" aria-label="Elige una imagen de referencia" accept={ACCEPT.join(',')} disabled={disabled} className="hidden" onChange={(event) => { const next = event.target.files?.[0]; if (next) select(next); event.target.value = ''; }} />
    </div> : <Dropzone
      accept={ACCEPT}
      maxSizeMb={5}
      disabled={disabled}
      className={largePreview ? 'cake-reference-dropzone' : undefined}
      label="Elige una imagen de referencia"
      hint="JPG, PNG o WebP · hasta 5 MB."
      onSelect={select}
    />}
    {error && <p role="alert" className="mt-2 text-xs leading-5 text-red-700">{error}</p>}
  </div>;
};
