import { useState } from 'react';
import { Clock3 } from 'lucide-react';
import { ProductMedia } from '@components/ui/ProductMedia';
import { FavoriteButton } from '@features/favorites/components/FavoriteButton';
import type { ProductDetail } from '@features/catalog/types';
import { formatCurrency } from '@lib/format';

export function CatalogCakeHero({
  product,
  price,
  presentation,
  minLeadHours,
}: {
  product: ProductDetail;
  price: number | null;
  presentation: string;
  minLeadHours: number;
}) {
  const [expanded, setExpanded] = useState(false);
  const variantPrices = product.variants.map((variant) => variant.basePrice);
  return (
    <header data-catalog-cake-hero className="mb-5 lg:hidden">
      <ProductMedia
        src={product.imageUrl}
        alt={product.name}
        priority
        zoom={false}
        className="max-h-[42svh] w-full [&>img]:object-contain"
      >
        <FavoriteButton
          product={{
            productId: product.id,
            slug: product.slug,
            name: product.name,
            imageUrl: product.imageUrl,
            priceFrom: variantPrices.length ? Math.min(...variantPrices) : 0,
            type: product.type,
          }}
          className="absolute right-3 top-3 size-11"
        />
      </ProductMedia>
      <div className="space-y-2 px-4 pt-4">
        <h1 className="text-2xl font-bold leading-tight tracking-tight text-ink">{product.name}</h1>
        <p className="cake-price text-xl font-semibold text-ink">
          {price !== null ? formatCurrency(price) : 'Elige una presentación'}
          {presentation && (
            <span className="ml-2 text-xs font-normal text-ink-muted">{presentation}</span>
          )}
        </p>
        {product.description && (
          <div>
            <p
              id="cake-product-description"
              className={`${expanded ? '' : 'line-clamp-3'} text-sm leading-5 text-ink-muted`}
            >
              {product.description}
            </p>
            {product.description.length > 170 && (
              <button
                type="button"
                aria-expanded={expanded}
                aria-controls="cake-product-description"
                onClick={() => setExpanded((value) => !value)}
                className="min-h-11 text-xs font-semibold text-brand-700"
              >
                {expanded ? 'Ver menos' : 'Ver más'}
              </button>
            )}
          </div>
        )}
        <p className="flex items-center gap-1.5 text-xs text-ink-muted">
          <Clock3 className="size-3.5 shrink-0" aria-hidden="true" />
          {product.preparationMode === 'READY_STOCK'
            ? 'Según existencias'
            : `${minLeadHours} h de anticipación`}
        </p>
      </div>
    </header>
  );
}
