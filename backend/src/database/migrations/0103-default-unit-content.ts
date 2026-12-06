import { type QueryInterface } from 'sequelize';
import type { MigrationParams } from 'umzug';

/** Las presentaciones de postres y bocaditos representan una unidad vendible por defecto. */
export const up = async ({ context }: MigrationParams<QueryInterface>): Promise<void> => {
  await context.sequelize.query(`
    UPDATE product_variants AS variants
    INNER JOIN products AS products ON products.id = variants.product_id
    SET variants.serving_size = 1,
        variants.serving_unit = COALESCE(NULLIF(variants.serving_unit, ''), 'unidades'),
        variants.updated_at = NOW()
    WHERE products.family <> 'CAKE'
      AND variants.serving_size IS NULL
  `);
};

export const down = async (): Promise<void> => undefined;
