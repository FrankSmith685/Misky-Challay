import { z } from 'zod';

/** Solo contiene tamaños con precio. La solicitud a medida se configura aparte. */
export const cakePresentationsSchema = z.array(z.object({
  name: z.string().trim().min(2).max(80),
  servings: z.number().int().min(1).max(500),
  basePrice: z.number().positive().finite(),
}).strict()).min(1).max(30).superRefine((rows, context) => {
  if (new Set(rows.map(row => row.servings)).size !== rows.length) context.addIssue({ code: 'custom', message: 'Cada tamaño debe tener una cantidad de porciones diferente.' });
  if (new Set(rows.map(row => row.name.toLocaleLowerCase())).size !== rows.length) context.addIssue({ code: 'custom', message: 'Usa un nombre diferente para cada tamaño.' });
});

export type CatalogCakeSize = z.infer<typeof cakePresentationsSchema>[number];
