export interface CustomerDetails { notes: boolean; inscription: boolean; occasion: boolean; finish: boolean }
export type CustomerDetailsContext = { family?: string; preparationMode?: string; type?: string; catalogOptionsManaged?: boolean; customerDetailsJson?: CustomerDetails | null };

export function customerDetailsFor(product: CustomerDetailsContext): CustomerDetails {
  const cakeByOrder = product.family === 'CAKE' && product.preparationMode !== 'READY_STOCK';
  const saved = product.customerDetailsJson;
  const design = product.type === 'CUSTOMIZABLE' && !product.catalogOptionsManaged;
  return {
    notes: saved?.notes ?? cakeByOrder,
    inscription: cakeByOrder && (saved?.inscription ?? design),
    occasion: cakeByOrder && (saved?.occasion ?? design),
    finish: cakeByOrder && (saved?.finish ?? design),
  };
}
