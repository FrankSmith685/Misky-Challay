import { useState } from 'react';
import { InventoryItemCreateModal, createInventoryItemDraft, type InventorySaleReference } from '@features/admin/components/InventoryItemCreateModal';
import type { Branch } from '@features/geo/types';
import type { RecipeInventoryItem } from '../cakes.service';

interface Props {
  inline?: boolean;
  contextLabel?: string;
  onBusyChange?: (busy: boolean) => void;
  branchId: number | null;
  branches: Branch[];
  finishedProduct: boolean;
  initialName?: string;
  initialImageUrl?: string | null;
  initialUnit?: string;
  saleReference?: InventorySaleReference;
  onSalePriceChange?: (totalPrice: number) => Promise<void>;
  onClose: () => void;
  onCreated: (item: RecipeInventoryItem) => void;
}

/** Comparte el alta de Inventario y devuelve el artículo a la fila de la receta. */
export const RecipeInventoryItemModal = ({ inline = false, contextLabel, onBusyChange, branchId, branches, finishedProduct, initialName = '', initialImageUrl = '', initialUnit, saleReference, onSalePriceChange, onClose, onCreated }: Props) => {
  const [draft, setDraft] = useState(() => createInventoryItemDraft({
    name: initialName, imageUrl: initialImageUrl ?? '', itemType: finishedProduct ? 'FINISHED_PRODUCT' : 'INGREDIENT', unit: initialUnit ?? (finishedProduct ? 'und' : 'g'),
  }));
  return <InventoryItemCreateModal inline={inline} contextLabel={contextLabel} onBusyChange={onBusyChange} isOpen branchId={branchId} branches={branches} draft={draft} onDraftChange={setDraft}
    fixedItemType={finishedProduct ? 'FINISHED_PRODUCT' : 'INGREDIENT'} saleReference={saleReference} onSalePriceChange={onSalePriceChange} selectOnCreate onClose={onClose} onCreated={onCreated} />;
};
