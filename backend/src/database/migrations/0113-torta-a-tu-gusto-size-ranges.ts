import { QueryTypes, type QueryInterface } from 'sequelize';
import type { MigrationParams } from 'umzug';

type ProductRow = { id: number; custom_servings_json: unknown };
type VariantRow = { id: number; serving_size: number | string | null; presentation_json: unknown };

const parseJson = (value: unknown): Record<string, any> => {
  if (typeof value === 'string') {
    try { return JSON.parse(value) as Record<string, any>; } catch { return {}; }
  }
  return value && typeof value === 'object' ? value as Record<string, any> : {};
};

/** Configures the commercial ranges for the public "Torta a tu gusto" product. */
export const up = async ({ context: q }: MigrationParams<QueryInterface>): Promise<void> => {
  const products = await q.sequelize.query<ProductRow>(`
    SELECT p.id, cpp.custom_servings_json
    FROM products p
    INNER JOIN cake_product_profiles cpp ON cpp.product_id = p.id
    WHERE p.slug = 'torta-a-tu-gusto'
      AND p.family = 'CAKE'
      AND p.preparation_mode = 'MADE_TO_ORDER'
    LIMIT 1
  `, { type: QueryTypes.SELECT });

  for (const product of products) {
    const variants = await q.sequelize.query<VariantRow>(`
      SELECT id, serving_size, presentation_json
      FROM product_variants
      WHERE product_id = :productId
        AND is_active = 1
        AND deleted_at IS NULL
        AND serving_unit = 'porciones'
        AND (sale_format IS NULL OR sale_format = 'UNIT')
      ORDER BY serving_size ASC, id ASC
      LIMIT 3
    `, { type: QueryTypes.SELECT, replacements: { productId: product.id } });

    if (variants.length !== 3) continue;

    const config = parseJson(product.custom_servings_json);
    const previousGuides = Array.isArray(config.sizeGuides) ? config.sizeGuides : [];
    const ranges = [[8, 14], [15, 26], [27, 31]] as const;
    const guides = variants.map((variant, index) => {
      const presentation = parseJson(variant.presentation_json);
      const previous = previousGuides.find((guide: any) => Number(guide?.variantId) === Number(variant.id));
      const diameter = Number(previous?.diameterCm ?? presentation.diameterCm);
      return {
        variantId: Number(variant.id),
        diameterCm: Number.isFinite(diameter) && diameter >= 8 && diameter <= 80 ? diameter : null,
        minServings: ranges[index][0],
        maxServings: ranges[index][1],
      };
    });
    const next = {
      ...config,
      sizeGuides: guides,
      minServings: guides[2].maxServings + 1,
      maxServings: Math.max(Number(config.maxServings) || 60, guides[2].maxServings + 1),
    };

    await q.sequelize.query(`
      UPDATE cake_product_profiles
      SET custom_servings_json = CAST(:config AS JSON)
      WHERE product_id = :productId
    `, { replacements: { productId: product.id, config: JSON.stringify(next) } });
  }
};

/** Keep the configured ranges on rollback so an administrator's edits are never erased. */
export const down = async (): Promise<void> => undefined;
