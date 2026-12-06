import { api } from '@services/api/client';
import type { CustomerDetails } from '@features/catalog/customerDetails';
import type { ProductProfile, Presentation } from '@features/catalog/productProfiles';
import type { ApiSuccess } from '@/types/api';
import type { SaleFormat } from '@features/catalog/salePresentation';
import type { ProductFamily, PreparationMode } from '@features/catalog/pastry';

export interface AdminVariant {
  id: number;
  name: string;
  sku: string;
  basePrice: number;
  servingSize: number | null;
  servingUnit: string | null;
  saleFormat?: SaleFormat | null; presentationJson?: Presentation | null;
  isDefault: boolean;
  isActive: boolean;
  version: number;
}

export interface AdminProduct {
  customerDetailsJson?: CustomerDetails | null;
  id: number;
  name: string;
  slug: string;
  description: string | null;
  type: 'FIXED' | 'CUSTOMIZABLE';
  catalogOptionsManaged?: boolean;
  family: ProductFamily;
  productProfile?: ProductProfile | null;
  linkedProductId?: number | null;
  preparationMode: PreparationMode;
  status: 'DRAFT' | 'ACTIVE' | 'INACTIVE';
  archivedAt: string | null;
  isFeatured: boolean;
  imageUrl: string | null;
  imageAlt: string | null;
  version: number;
  category?: { id: number; name: string };
  /** El menú público de tortas exige un perfil activo además del estado Publicado. */
  cakeProfile?: { isActive: boolean; saleMode: 'STANDARD' | 'SEMI_CUSTOM' | 'ADVANCED'; minLeadHours: number } | null;
  variants: AdminVariant[];
}

export interface CatalogMeta {
  categories: Array<{
    id: number;
    name: string;
    slug: string;
    family: ProductFamily;
  productProfile?: ProductProfile | null;
    imageUrl: string | null;
    productCount: number;
    sortOrder: number;
    isActive: boolean;
    version: number;
  }>;
  health?: {
    total: number;
    active: number;
    drafts: number;
    inactive: number;
    withoutImage: number;
    withoutActiveVariant: number;
  };
}

export interface DemoProductPurgePlan {
  product: { id: number; name: string; slug: string; status: string; deleted_at: string };
  variants: Array<{ id: number; sku: string }>;
  orderItems: number;
  variantOrderItems: number;
  productAuditLogs: number;
  variantAuditLogs: number;
}

const BASE = '/admin/catalog';

export const catalogAdminApi = {
  async products(filters: { search?: string; status?: string; archived?: boolean } = {}): Promise<AdminProduct[]> {
    const { data } = await api.get<ApiSuccess<AdminProduct[]>>(`${BASE}/products`, {
      params: filters,
    });
    return data.data;
  },

  async meta(): Promise<CatalogMeta> {
    const { data } = await api.get<ApiSuccess<CatalogMeta>>(`${BASE}/meta`);
    return data.data;
  },

  async categories(): Promise<CatalogMeta['categories']> {
    const { data } = await api.get<ApiSuccess<CatalogMeta['categories']>>(`${BASE}/categories`);
    return data.data;
  },

  async createProduct(input: {
    customerDetailsJson?: CustomerDetails | null;
    name: string;
    categoryId: number;
    type: 'FIXED' | 'CUSTOMIZABLE';
    family?: ProductFamily;
    productProfile?: ProductProfile;
    linkedProductId?: number | null;
    preparationMode?: PreparationMode;
    minLeadHours?: number;
    servingSize?: number | null;
    servingUnit?: string;
    saleFormat?: SaleFormat | null; presentationJson?: Presentation | null;
    description?: string;
    imageUrl?: string | null;
    imageAlt?: string | null;
    variantName: string;
    basePrice: number;
    cakePresentations?: Array<{ name: string; servings: number; basePrice: number }>;
    cakeQuoteEnabled?: boolean;
  }): Promise<{ id: number; slug: string }> {
    const { data } = await api.post<ApiSuccess<{ id: number; slug: string }>>(`${BASE}/products`, input);
    return data.data;
  },

  async updateProduct(
    productId: number,
    input: {
      name?: string;
      description?: string | null;
      categoryId?: number;
      family?: ProductFamily;
    productProfile?: ProductProfile;
    linkedProductId?: number | null;
      preparationMode?: PreparationMode;
      isFeatured?: boolean;
      imageUrl?: string | null;
      imageAlt?: string | null;
      expectedVersion?: number;
      presentations?: Array<{ id: number; expectedVersion: number; name: string; basePrice: number; saleFormat?: SaleFormat | null; presentationJson: Presentation }>;
    },
  ): Promise<void> {
    await api.patch(`${BASE}/products/${productId}`, input);
  },

  async duplicateProduct(productId: number): Promise<{ id: number; slug: string }> {
    const { data } = await api.post<ApiSuccess<{ id: number; slug: string }>>(`${BASE}/products/${productId}/duplicate`);
    return data.data;
  },

  /** Publicar o retirar del menu (permiso propio). */
  async changeStatus(productId: number, status: 'DRAFT' | 'ACTIVE' | 'INACTIVE', expectedVersion?: number): Promise<void> {
    await api.patch(`${BASE}/products/${productId}/status`, { status, expectedVersion });
  },

  async deleteDraftProduct(productId: number): Promise<void> {
    await api.delete(`${BASE}/products/${productId}`);
  },

  async archiveProduct(productId: number): Promise<void> {
    await api.post(`${BASE}/products/${productId}/archive`);
  },

  async restoreProduct(productId: number): Promise<void> {
    await api.post(`${BASE}/products/${productId}/restore`);
  },

  async previewDemoProductPurge(productId: number): Promise<DemoProductPurgePlan> {
    const { data } = await api.get<ApiSuccess<DemoProductPurgePlan>>(`${BASE}/products/${productId}/purge-preview`);
    return data.data;
  },

  async purgeDemoProduct(productId: number, slug: string): Promise<{ id: number; backup: string }> {
    const { data } = await api.post<ApiSuccess<{ id: number; backup: string }>>(
      `${BASE}/products/${productId}/purge`, { slug }, { timeout: 190_000 },
    );
    return data.data;
  },

  /** Cambiar el PRECIO queda auditado en el backend. */
  async updateVariant(
    variantId: number,
    input: { name?: string; basePrice?: number; servingSize?: number | null; servingUnit?: string; saleFormat?: SaleFormat | null; presentationJson?: Presentation | null; isActive?: boolean; expectedVersion?: number },
  ): Promise<void> {
    await api.patch(`${BASE}/variants/${variantId}`, input);
  },

  async addVariant(productId: number, input: { name: string; basePrice: number; servingSize?: number | null; servingUnit?: string; saleFormat?: SaleFormat | null; presentationJson?: Presentation | null }): Promise<void> {
    await api.post(`${BASE}/products/${productId}/variants`, input);
  },

  async setAvailability(
    productId: number,
    branchId: number,
    isAvailable: boolean,
    reason?: string,
  ): Promise<void> {
    await api.patch(`${BASE}/products/${productId}/availability`, {
      branchId,
      isAvailable,
      reason,
    });
  },

  async createCategory(input: { name: string; family: ProductFamily; productProfile?: ProductProfile; imageUrl?: string | null; sortOrder?: number; isActive?: boolean }): Promise<{ id: number }> {
    const { data } = await api.post<ApiSuccess<{ id: number }>>(`${BASE}/categories`, input);
    return data.data;
  },
  async updateCategory(id: number, input: { name?: string; family?: ProductFamily; productProfile?: ProductProfile; imageUrl?: string | null; sortOrder?: number; isActive?: boolean; expectedVersion?: number }): Promise<void> {
    await api.patch(`${BASE}/categories/${id}`, input);
  },
  async deleteCategory(id: number): Promise<void> {
    await api.delete(`${BASE}/categories/${id}`);
  },
};
