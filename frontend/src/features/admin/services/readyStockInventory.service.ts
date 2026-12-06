import { api } from '@services/api/client';
import type { ApiSuccess } from '@/types/api';
import type { RecipeInventoryItem } from '@features/cakes/cakes.service';

export interface StockConnectionLine { inventoryItemId: number; quantity: number; wastePercent: number }
export interface StockConnectionDraft { yieldQuantity: number; items: StockConnectionLine[] }
export type StockConnectionMode = 'CONTENT' | 'PACKAGE' | 'MANUAL';
export interface FinishedStockItem extends RecipeInventoryItem {
  enabledInBranch: boolean; available: number; valuationCost: number | null;
  costSource: 'AVERAGE' | 'REFERENCE' | 'MISSING';
}
export interface ReadyStockInventory {
  branchId: number; commissionRate: number; inventoryItems: FinishedStockItem[];
  connections: Array<{ variantId: number; version: number; assortment?: { totalUnits: number; ready: boolean; available: boolean } | null; recipe: (StockConnectionDraft & { isActive: boolean }) | null }>;
}
export const readyStockInventoryApi = {
  async read(productId: number, branchId: number, signal?: AbortSignal) {
    const { data } = await api.get<ApiSuccess<ReadyStockInventory>>(`/admin/catalog/products/${productId}/inventory`, { params: { branchId }, signal });
    return data.data;
  },
  async save(variantId: number, expectedVariantVersion: number, draft: StockConnectionDraft, mode: StockConnectionMode) {
    await api.put(`/admin/catalog/variants/${variantId}/inventory`, { expectedVariantVersion, ...draft, mode });
  },
};

const round = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;
export const stockConnectionPreview = (draft: StockConnectionDraft, items: FinishedStockItem[], price: number, commissionRate: number) => {
  const lines = draft.items.map(line => {
    const item = items.find(row => row.id === line.inventoryItemId);
    const rawConsumption = line.quantity * (1 + line.wastePercent / 100) / draft.yieldQuantity;
    const consumption = round(rawConsumption);
    return { ...line, item, consumption, rawConsumption };
  });
  const valid = Number.isInteger(draft.yieldQuantity) && draft.yieldQuantity >= 1 && draft.yieldQuantity <= 1000 && lines.length > 0 && lines.length <= 100
    && new Set(lines.map(line => line.inventoryItemId)).size === lines.length
    && lines.every(line => line.item && Number.isFinite(line.quantity) && line.quantity > 0 && line.quantity <= 100000
      && Math.abs(line.quantity * 100 - Math.round(line.quantity * 100)) < 1e-6
      && Number.isFinite(line.wastePercent) && line.wastePercent >= 0 && line.wastePercent <= 100 && line.consumption > 0);
  const available = valid ? Math.max(0, Math.min(...lines.map(line => Math.floor((Math.max(0, line.item!.available) + 1e-8) / line.rawConsumption)))) : null;
  const cost = valid && lines.every(line => line.item!.valuationCost !== null)
    ? round(lines.reduce((total, line) => total + line.consumption * line.item!.valuationCost!, 0)) : null;
  const commission = Number.isFinite(price) && price > 0 ? round(price * commissionRate) : null;
  return { lines, valid, available, cost, commission, remainder: cost !== null && commission !== null ? round(price - cost - commission) : null };
};
