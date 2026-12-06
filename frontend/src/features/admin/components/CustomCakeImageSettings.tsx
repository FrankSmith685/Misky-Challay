import { Link } from 'react-router-dom';
import { Image } from 'lucide-react';
import { Button } from '@components/ui/Button';
import { ProductMedia } from '@components/ui/ProductMedia';
import { ROUTES } from '@constants/routes';
import { useCustomCakeProduct } from '@features/cakes/hooks/useCustomCakeProduct';

/** La imagen se edita en Catálogo para no mantener dos copias independientes. */
export function CustomCakeImageSettings() {
  const { product, loading, error, retry } = useCustomCakeProduct();

  return (
    <section
      aria-label="Imagen compartida de Crea tu torta"
      aria-busy={loading}
      className="mb-5 rounded-card border border-brand-100 bg-brand-50/50 p-4"
    >
      <h3 className="flex items-center gap-2 text-sm font-bold text-ink">
        <Image className="size-4 shrink-0 text-brand-700" aria-hidden="true" />
        Imagen de «Crea tu torta»
      </h3>
      {loading ? (
        <p role="status" className="mt-3 text-sm text-ink-muted">
          Cargando imagen del producto…
        </p>
      ) : error ? (
        <div className="mt-3 space-y-3">
          <p role="alert" className="text-sm text-ink-muted">
            No pudimos consultar la imagen del producto. {error}
          </p>
          <Button type="button" size="sm" variant="outline" onClick={retry}>
            Reintentar
          </Button>
        </div>
      ) : product ? (
        <div className="mt-3 grid min-w-0 grid-cols-[5rem_minmax(0,1fr)] items-start gap-3 sm:grid-cols-[8rem_minmax(0,1fr)] sm:gap-4">
          <ProductMedia
            src={product.imageUrl}
            alt={product.name}
            ratio="4/3"
            compact
            zoom={false}
            className="w-full rounded-field border border-line"
          />
          <div className="min-w-0 flex-1">
            <p className="break-words text-sm font-semibold text-ink">{product.name}</p>
            <p className="mt-1 text-xs leading-5 text-ink-muted sm:text-sm sm:leading-6">
              Se comparte con el inicio. Para cambiarla, edita la foto del producto y pulsa «Guardar
              datos».
            </p>
          </div>
          <Button
            type="button"
            component={Link}
            to={`${ROUTES.adminCatalog}?producto=${product.id}&paso=details`}
            size="sm"
            variant="outline"
            className="col-span-2 w-full sm:col-start-2 sm:w-auto sm:justify-self-start"
          >
            Cambiar imagen en Catálogo
          </Button>
        </div>
      ) : (
        <div className="mt-3 space-y-3">
          <p className="text-sm leading-6 text-ink-muted">
            Publica una torta personalizable en Catálogo para mostrar su imagen aquí y en el inicio.
          </p>
          <Button
            type="button"
            component={Link}
            to={ROUTES.adminCatalog}
            size="sm"
            variant="outline"
          >
            Abrir Catálogo
          </Button>
        </div>
      )}
    </section>
  );
}
