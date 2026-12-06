import { isCakeConfigurator } from '@features/catalog/pastry';
import type { Product } from '@features/catalog/types';

/** La portada y el acceso al personalizador deben resolver el mismo producto. */
export const selectCustomCakeProduct = (products: Product[]): Product | null =>
  products
    .filter((product) => isCakeConfigurator(product) && product.cakeSaleMode === 'SEMI_CUSTOM')
    .sort((a, b) => Number(b.isFeatured) - Number(a.isFeatured) || a.id - b.id)[0] ?? null;
