import { z } from 'zod';
import { ApiError } from '@shared/errors/ApiError';
import { isGroupedSaleFormat } from './saleFormats';

export const PRODUCT_PROFILES = ['CAKE', 'DESSERT', 'NOUGAT', 'KEKE', 'BITES', 'SLICE'] as const;
export type ProductProfile = typeof PRODUCT_PROFILES[number];
export const PRESENTATION_KINDS = ['WHOLE', 'HALF', 'SLICE', 'INDIVIDUAL', 'MINI', 'CUP', 'TRAY', 'WEIGHT'] as const;
export const PROFILE_FAMILIES = { CAKE: 'CAKE', DESSERT: 'DESSERT', NOUGAT: 'NOUGAT', KEKE: 'DESSERT', BITES: 'BITES', SLICE: 'DESSERT' } as const;
export const PROFILE_KINDS: Record<ProductProfile, readonly typeof PRESENTATION_KINDS[number][]> = {
  CAKE: ['WHOLE', 'HALF', 'SLICE', 'MINI'], DESSERT: ['INDIVIDUAL', 'CUP', 'TRAY', 'WHOLE', 'SLICE'],
  NOUGAT: ['WEIGHT', 'INDIVIDUAL'], KEKE: ['WHOLE', 'MINI', 'SLICE'], BITES: ['INDIVIDUAL', 'MINI', 'TRAY'], SLICE: ['SLICE'],
};
export const DEFAULT_STAGES: Record<ProductProfile, string[]> = {
  CAKE: ['DESIGN', 'BAKING', 'COOLING', 'FILLING', 'DECORATING', 'QA', 'DISPATCH'],
  DESSERT: ['COOLING', 'FILLING', 'DECORATING', 'QA', 'DISPATCH'], NOUGAT: ['BAKING', 'COOLING', 'FILLING', 'QA', 'DISPATCH'],
  KEKE: ['BAKING', 'COOLING', 'DECORATING', 'QA', 'DISPATCH'], BITES: ['BAKING', 'COOLING', 'FILLING', 'QA', 'DISPATCH'], SLICE: ['QA', 'DISPATCH'],
};
export const presentationSchema = z.object({
  kind: z.enum(PRESENTATION_KINDS), unitsPerSale: z.number().int().min(1).max(10000).default(1),
  servings: z.number().int().min(1).max(1000).nullable().optional(),
  netQuantity: z.number().positive().max(100000).multipleOf(0.01).nullable().optional(), netUnit: z.enum(['g', 'kg', 'ml', 'l']).nullable().optional(),
  diameterCm: z.number().min(1).max(200).nullable().optional(), flavor: z.string().trim().max(80).default(''),
}).strict().superRefine((value, context) => {
  if (Boolean(value.netQuantity) !== Boolean(value.netUnit)) context.addIssue({ code: 'custom', message: 'Completa la cantidad neta y su unidad.' });
  if (value.kind === 'WEIGHT' && !value.netQuantity) context.addIssue({ code: 'custom', message: 'Indica el peso de esta presentación.' });
  if (value.kind === 'WEIGHT' && value.netUnit && !['g', 'kg'].includes(value.netUnit)) context.addIssue({ code: 'custom', message: 'El peso se expresa en gramos o kilogramos.' });
  if (value.kind === 'CUP' && value.netUnit && !['ml', 'l'].includes(value.netUnit)) context.addIssue({ code: 'custom', message: 'El volumen del vaso se expresa en mililitros o litros.' });
});
export type Presentation = z.infer<typeof presentationSchema>;
export const profileFor = (product: { productProfile?: ProductProfile | null; family?: string }): ProductProfile => product.productProfile ?? (PRODUCT_PROFILES.includes(product.family as ProductProfile) ? product.family as ProductProfile : 'DESSERT');
export const validateCategoryProfile = (category: { productProfile?: ProductProfile | null; family?: string }, profile: ProductProfile) => {
  if (profile !== profileFor(category)) throw ApiError.unprocessable('El tipo debe corresponder a la categoría elegida. Cambia la categoría o aplica su tipo y revisa las presentaciones.');
};
export const validatePresentation = (profile: ProductProfile, presentation?: Presentation | null, format?: string | null) => {
  if (!presentation) return;
  if (!PROFILE_KINDS[profile].includes(presentation.kind)) throw ApiError.unprocessable('La presentación no corresponde al tipo de producto.');
  if (format === 'UNIT' && presentation.unitsPerSale !== 1) throw ApiError.unprocessable('Por unidad vende una pieza. Para varias, elige caja, pack, bandeja o bolsa.');
  if (presentation.kind === 'CUP' && presentation.netUnit && !['ml', 'l'].includes(presentation.netUnit)) throw ApiError.unprocessable('El volumen del vaso se expresa en mililitros o litros.');
  if (profile === 'CAKE' && ['WHOLE', 'HALF', 'MINI'].includes(presentation.kind) && !presentation.servings) throw ApiError.unprocessable('Indica cuántas porciones rinde la torta.');
};
/** Los campos anteriores conservan su significado para carrito, recetas y clientes existentes. */
export const presentationContent = (profile: ProductProfile, value: Presentation, format?: string | null) => isGroupedSaleFormat(format) ? { servingSize: value.unitsPerSale, servingUnit: 'unidades' }
  : profile === 'CAKE' && ['WHOLE', 'HALF', 'MINI'].includes(value.kind)
  ? { servingSize: value.servings!, servingUnit: 'porciones' }
  : value.kind === 'WEIGHT' ? { servingSize: value.netQuantity!, servingUnit: value.netUnit! }
    : { servingSize: value.unitsPerSale, servingUnit: 'unidades' };
