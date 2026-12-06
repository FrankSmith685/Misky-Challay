import type { QueryInterface } from 'sequelize';
import type { MigrationParams } from 'umzug';

/** Campaña pública de la tarjeta navideña. Se crea una sola vez en cada base. */
export const up = async ({ context: q }: MigrationParams<QueryInterface>): Promise<void> => {
  await q.sequelize.query(`
    INSERT INTO coupons
      (code, description, discount_type, value, min_order_amount, max_discount_amount,
       valid_from, valid_until, usage_limit, usage_limit_per_user, used_count, is_active,
       version, rules_json, stack_mode, budget_amount, budget_used, archived_at, created_at, updated_at)
    SELECT
      'NAVIDAD10', '10% de descuento de tu tarjeta navideña', 'PERCENT', 10, 30, 15,
      NULL, NULL, 500, 1, 0, 1, 1, NULL, 'EXCLUSIVE', NULL, 0, NULL, NOW(), NOW()
    FROM DUAL
    WHERE NOT EXISTS (SELECT 1 FROM coupons WHERE code = 'NAVIDAD10')
  `);
};

export const down = async ({ context: q }: MigrationParams<QueryInterface>): Promise<void> => {
  await q.sequelize.query(`
    DELETE coupons
    FROM coupons
    LEFT JOIN coupon_redemptions ON coupon_redemptions.coupon_id = coupons.id
    WHERE coupons.code = 'NAVIDAD10'
      AND coupon_redemptions.id IS NULL
  `);
};
