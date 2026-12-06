import { DataTypes, type QueryInterface } from 'sequelize';
import type { MigrationParams } from 'umzug';
import { addColumnIfMissing, removeColumnIfPresent } from '../migrationHelpers';
export const up = async ({ context: q }: MigrationParams<QueryInterface>) => {
  await addColumnIfMissing(q, 'products', 'catalog_options_managed', { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false });
  await q.sequelize.query(`UPDATE products p SET p.catalog_options_managed = 1 WHERE EXISTS (SELECT 1 FROM product_customization_groups l JOIN customization_groups g ON g.id = l.group_id WHERE l.product_id = p.id AND g.code LIKE 'CAT-%')`);
};
export const down = async ({ context: q }: MigrationParams<QueryInterface>) => removeColumnIfPresent(q, 'products', 'catalog_options_managed');
