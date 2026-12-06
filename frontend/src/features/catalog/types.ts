import type { ProductProfile, Presentation } from './productProfiles';
import type { CustomerDetails } from './customerDetails';
import type { SaleFormat } from './salePresentation';
import type { PreparationMode, ProductFamily } from './pastry';

export interface Category {
  id: number;
  parentId: number | null;
  name: string;
  slug: string;
  description: string | null;
  sortOrder: number;
  imageUrl: string | null;
}

/** Item del listado del menu. */
export interface Product {
  id: number;
  name: string;
  slug: string;
  description: string | null;
  type: 'FIXED' | 'CUSTOMIZABLE';
  catalogOptionsManaged?: boolean;
  family?: ProductFamily;
  productProfile?: ProductProfile | null;
  linkedProductId?: number | null;
  categorySlug?: string | null;
  preparationMode?: PreparationMode;
  minLeadHours?: number;
  categoryId: number;
  imageUrl: string | null;
  categoryImageUrl?: string | null;
  isFeatured: boolean;
  priceFrom: number;
  /** Variante por defecto, para anadir un producto FIJO al carrito desde la grilla. */
  defaultVariantId: number | null;
  defaultVariantName: string | null;
  defaultVariantPrice: number;
  isAvailable: boolean;
  cakeSaleMode: 'STANDARD' | 'SEMI_CUSTOM' | 'ADVANCED';
  salesCount?: number;
}

export interface ProductVariant {
  id: number;
  name: string;
  sku: string;
  basePrice: number;
  servingSize: number | null;
  servingUnit: string | null;
  saleFormat?: SaleFormat | null;
  presentationJson?: Presentation | null;
  isDefault: boolean;
}

/** Ficha completa del producto. */
export interface ProductDetail {
  customerDetailsJson?: CustomerDetails | null;
  relatedProduct?: { id: number; name: string; slug: string; family: ProductFamily } | null;
  id: number;
  name: string;
  slug: string;
  description: string | null;
  type: 'FIXED' | 'CUSTOMIZABLE';
  catalogOptionsManaged?: boolean;
  family?: ProductFamily;
  productProfile?: ProductProfile | null;
  linkedProductId?: number | null;
  categorySlug?: string | null;
  preparationMode?: PreparationMode;
  minLeadHours?: number;
  categoryId: number;
  imageUrl: string | null;
  /** Imagen compartida de la categoría cuando el producto no tiene foto propia. */
  categoryImageUrl?: string | null;
  isAvailable: boolean;
  cakeSaleMode: 'STANDARD' | 'SEMI_CUSTOM' | 'ADVANCED';
  variants: ProductVariant[];
}
