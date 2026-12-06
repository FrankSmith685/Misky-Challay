import { useState } from 'react';
import { Package } from 'lucide-react';
import { cn } from '@lib/cn';

/** Usa la foto de Inventario y mantiene el espacio cuando falta o no carga. */
export const RecipeInventoryImage = ({ imageUrl, className }: { imageUrl?: string | null; className?: string }) => {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  return <span aria-hidden="true" className={cn('grid size-12 shrink-0 place-items-center overflow-hidden rounded-card bg-brand-50 text-brand-600', className)}>
    {imageUrl && imageUrl !== failedUrl
      ? <img src={imageUrl} alt="" loading="lazy" className="size-full object-cover" onError={() => setFailedUrl(imageUrl)} />
      : <Package className="size-5" />}
  </span>;
};
