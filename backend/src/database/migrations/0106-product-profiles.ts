import { DataTypes, type QueryInterface } from 'sequelize';
import type { MigrationParams } from 'umzug';
import { addColumnIfMissing, removeColumnIfPresent } from '../migrationHelpers';

export const up = async ({ context: q }: MigrationParams<QueryInterface>) => {
  await addColumnIfMissing(q, 'categories', 'product_profile', { type: DataTypes.STRING(20), allowNull: true });
  await addColumnIfMissing(q, 'products', 'product_profile', { type: DataTypes.STRING(20), allowNull: true });
  await addColumnIfMissing(q, 'products', 'linked_product_id', { type: DataTypes.BIGINT.UNSIGNED, allowNull: true });
  await addColumnIfMissing(q, 'product_variants', 'presentation_json', { type: DataTypes.JSON, allowNull: true });
  await addColumnIfMissing(q, 'cake_product_profiles', 'enabled_stations_json', { type: DataTypes.JSON, allowNull: true });
  await q.sequelize.query(`UPDATE categories SET product_profile = CASE WHEN slug = 'kekes' THEN 'KEKE' WHEN slug = 'fatias' THEN 'SLICE' ELSE family END WHERE product_profile IS NULL`);
  await q.sequelize.query(`UPDATE products p JOIN categories c ON c.id = p.category_id SET p.product_profile = c.product_profile WHERE p.product_profile IS NULL`);
  // Las fichas con personalización de torta conservan su comportamiento anterior.
  await q.sequelize.query(`UPDATE products p LEFT JOIN cake_product_profiles cp ON cp.product_id = p.id SET p.family = 'DESSERT' WHERE p.product_profile IN ('KEKE','SLICE') AND p.type = 'FIXED' AND (cp.sale_mode IS NULL OR cp.sale_mode = 'STANDARD')`);
  await q.sequelize.query(`UPDATE categories SET family = 'DESSERT' WHERE product_profile IN ('KEKE','SLICE')`);
  await q.sequelize.query(`UPDATE products SET product_profile = 'CAKE' WHERE product_profile IN ('KEKE','SLICE') AND type = 'CUSTOMIZABLE' AND family = 'CAKE'`);
};
export const down = async ({ context: q }: MigrationParams<QueryInterface>) => {
  await removeColumnIfPresent(q, 'cake_product_profiles', 'enabled_stations_json');
  await removeColumnIfPresent(q, 'product_variants', 'presentation_json');
  await removeColumnIfPresent(q, 'products', 'linked_product_id');
  await removeColumnIfPresent(q, 'products', 'product_profile');
  await removeColumnIfPresent(q, 'categories', 'product_profile');
};
