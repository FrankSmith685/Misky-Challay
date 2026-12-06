import { QueryTypes, type QueryInterface } from 'sequelize';
import type { MigrationParams } from 'umzug';

type ProfileRow = { product_id: number; custom_servings_json: unknown };
type VariantRow = { id: number; serving_size: number | string | null; serving_unit: string | null; sale_format: string | null; presentation_json: unknown };

const parseJson = (value: unknown): Record<string, unknown> => {
  if (typeof value === 'string') {
    try { return JSON.parse(value) as Record<string, unknown>; } catch { return {}; }
  }
  return value && typeof value === 'object' ? value as Record<string, unknown> : {};
};

/** Backfills exact ranges without changing recipe references or historical orders. */
export const up = async ({ context: q }: MigrationParams<QueryInterface>): Promise<void> => {
  const profiles = await q.sequelize.query<ProfileRow>(`
    SELECT cpp.product_id, cpp.custom_servings_json
    FROM cake_product_profiles cpp
    INNER JOIN products p ON p.id = cpp.product_id
    WHERE p.family = 'CAKE' AND p.preparation_mode = 'MADE_TO_ORDER'
  `, { type: QueryTypes.SELECT });

  for (const profile of profiles) {
    const config = parseJson(profile.custom_servings_json);
    if (Array.isArray(config.sizeGuides) && config.sizeGuides.length > 0) continue;
    const variants = await q.sequelize.query<VariantRow>(`
      SELECT id, serving_size, serving_unit, sale_format, presentation_json
      FROM product_variants
      WHERE product_id = :productId AND is_active = 1 AND deleted_at IS NULL
      ORDER BY serving_size ASC, id ASC
    `, { type: QueryTypes.SELECT, replacements: { productId: profile.product_id } });
    const guides = variants
      .filter((variant) => variant.serving_unit === 'porciones' && (!variant.sale_format || variant.sale_format === 'UNIT'))
      .map((variant) => {
        const servings = Number(variant.serving_size);
        if (!Number.isSafeInteger(servings) || servings < 1 || servings > 500) return null;
        const presentation = parseJson(variant.presentation_json);
        const diameter = Number(presentation.diameterCm);
        return {
          variantId: Number(variant.id),
          diameterCm: Number.isFinite(diameter) && diameter >= 8 && diameter <= 80 ? diameter : null,
          minServings: servings,
          maxServings: servings,
        };
      })
      .filter((guide): guide is NonNullable<typeof guide> => Boolean(guide));
    if (!guides.length) continue;

    await q.sequelize.query(`
      UPDATE cake_product_profiles
      SET custom_servings_json = JSON_SET(COALESCE(custom_servings_json, JSON_OBJECT()), '$.sizeGuides', CAST(:guides AS JSON))
      WHERE product_id = :productId
    `, { replacements: { productId: profile.product_id, guides: JSON.stringify(guides) } });
  }
};

/** The JSON remains intentionally intact on rollback so an administrator's edits are never erased. */
export const down = async (): Promise<void> => undefined;
