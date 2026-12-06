import { z } from 'zod';
import { ApiError } from '@shared/errors/ApiError';

export const customerDetailsSchema = z.object({
  notes: z.boolean(), inscription: z.boolean(), occasion: z.boolean(), finish: z.boolean(),
}).strict();
export type CustomerDetails = z.infer<typeof customerDetailsSchema>;
type Context = { family?: string; preparationMode?: string; type?: string; catalogOptionsManaged?: boolean; customerDetailsJson?: CustomerDetails | null };

export function customerDetailsFor(product: Context): CustomerDetails {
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

export function validateCustomerDetails(product: Context, fields: CustomerDetails | null | undefined) {
  if (fields && (product.family !== 'CAKE' || product.preparationMode === 'READY_STOCK')
    && (fields.inscription || fields.occasion || fields.finish)) {
    throw ApiError.unprocessable('La dedicatoria, ocasión y acabado corresponden a tortas por encargo. Para este producto puedes habilitar indicaciones generales.');
  }
}

export function customerOrderDetails(product: Context, input: {
  specialInstructions?: string;
  designDetails?: { inscription: string; occasion: string; finish: string };
}) {
  const fields = customerDetailsFor(product);
  const designDetails = {
    inscription: fields.inscription ? input.designDetails?.inscription ?? '' : '',
    occasion: fields.occasion ? input.designDetails?.occasion ?? '' : '',
    finish: fields.finish ? input.designDetails?.finish ?? '' : '',
  };
  return {
    specialInstructions: fields.notes ? input.specialInstructions : undefined,
    designDetails: Object.values(designDetails).some(Boolean) ? designDetails : undefined,
  };
}
