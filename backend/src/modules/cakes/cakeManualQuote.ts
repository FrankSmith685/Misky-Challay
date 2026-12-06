import type { CakeCustomServings } from '@database/models/cakeProduction.model';

export const allowsCakeManualQuote = (
  product: { family: string; preparationMode: string; catalogOptionsManaged?: boolean } | null,
  profile: { saleMode: string; customServingsJson?: CakeCustomServings | null } | null,
) => Boolean(product?.family === 'CAKE' && product.preparationMode === 'MADE_TO_ORDER'
  && profile && ['STANDARD', 'SEMI_CUSTOM'].includes(profile.saleMode)
  && (profile.saleMode === 'SEMI_CUSTOM' && !product?.catalogOptionsManaged
    || !profile.customServingsJson?.enabled && profile.customServingsJson?.quoteEnabled !== false));
