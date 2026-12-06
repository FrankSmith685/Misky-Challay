import { useState, type ComponentPropsWithoutRef } from 'react';
import imageVariants from '@lib/imageVariants.json';

const staticVariants: Record<string, Array<{ width: number; url: string }>> = imageVariants;
const mediaWidths = {
  thumbnail: [96, 192],
  product: [480, 768, 1200],
  banner: [480, 768, 1200, 1600],
};

interface ResponsiveImageProps extends Omit<ComponentPropsWithoutRef<'img'>, 'src' | 'srcSet' | 'fetchPriority' | 'sizes'> {
  src: string;
  sizes: string;
  variant?: keyof typeof mediaWidths;
  priority?: 'high' | 'low';
}

export const PRODUCT_CARD_SIZES = '(min-width: 1536px) 460px, (min-width: 1280px) 32vw, (min-width: 768px) 46vw, calc(100vw - 32px)';
export const PRODUCT_DETAIL_SIZES = '(min-width: 1440px) 720px, (min-width: 1024px) 50vw, 100vw';

export function ResponsiveImage({ src, sizes, variant = 'product', priority, decoding = 'async', onError, ...props }: ResponsiveImageProps) {
  const [failedVariant, setFailedVariant] = useState<string>();
  const pathname = src.split(/[?#]/, 1)[0];
  const candidates = staticVariants[pathname] ?? (/^\/api\/v1\/media\/files\/[a-f0-9-]+\.(?:webp|jpg|png)$/.test(src)
    ? mediaWidths[variant].map((width) => ({ width, url: `${src}/variants/v1/${width}.webp` }))
    : []);
  const srcSet = src !== failedVariant && candidates.length
    ? candidates.map(({ width, url }) => `${url} ${width}w`).join(', ')
    : undefined;

  return (
    <img
      {...props}
      src={src}
      srcSet={srcSet}
      sizes={srcSet ? sizes : undefined}
      decoding={decoding}
      {...(priority && { fetchpriority: priority })}
      onError={(event) => {
        if (srcSet && event.currentTarget.currentSrc !== event.currentTarget.src) setFailedVariant(src);
        else onError?.(event);
      }}
    />
  );
}
