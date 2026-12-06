import type { QueryInterface } from 'sequelize';
import type { MigrationParams } from 'umzug';

/**
 * La torta personalizable estándar se puede solicitar con un día de
 * anticipación. Solo ajustamos el valor histórico de 72 h que provenía del
 * valor inicial; los plazos personalizados distintos se conservan.
 */
export const up = async ({ context: q }: MigrationParams<QueryInterface>): Promise<void> => {
  await q.sequelize.query(
    "UPDATE cake_product_profiles SET min_lead_hours = 24, updated_at = NOW() WHERE sale_mode = 'SEMI_CUSTOM' AND min_lead_hours = 72",
  );
  await q.sequelize.query(
    "UPDATE cake_themes SET min_lead_hours = 24, updated_at = NOW() WHERE min_lead_hours = 72 AND product_id IN (SELECT product_id FROM cake_product_profiles WHERE sale_mode = 'SEMI_CUSTOM')",
  );
};

export const down = async ({ context: q }: MigrationParams<QueryInterface>): Promise<void> => {
  await q.sequelize.query(
    "UPDATE cake_product_profiles SET min_lead_hours = 72, updated_at = NOW() WHERE sale_mode = 'SEMI_CUSTOM' AND min_lead_hours = 24",
  );
  await q.sequelize.query(
    "UPDATE cake_themes t JOIN cake_product_profiles p ON p.product_id = t.product_id SET t.min_lead_hours = 72, t.updated_at = NOW() WHERE t.min_lead_hours = 24 AND p.sale_mode = 'SEMI_CUSTOM'",
  );
};
