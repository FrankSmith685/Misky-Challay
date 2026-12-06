export const CART_ITEM_THUMBNAIL_SIZES = '(min-width: 640px) 116px, 80px';

/** Avoid repeating segments when a presentation already includes servings. */
export const compactCartVariantName = (value: string) => Array.from(
  new Set(value.split('\u00b7').map((part) => part.trim()).filter(Boolean)),
).join(' \u00b7 ');

export const quotedCartVariantName = (quoted: string | undefined, current: string) =>
  quoted && /\bporciones\b/i.test(quoted) ? quoted : current;
