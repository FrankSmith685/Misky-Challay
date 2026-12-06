import { DataTypes, QueryTypes, type QueryInterface } from 'sequelize';
import type { MigrationParams } from 'umzug';
import { addColumnIfMissing, removeColumnIfPresent } from '../migrationHelpers';

/** La categoría define la familia comercial que heredarán sus productos. */
export const up = async ({ context: q }: MigrationParams<QueryInterface>): Promise<void> => {
  await addColumnIfMissing(q, 'categories', 'family', {
    type: DataTypes.ENUM('CAKE', 'DESSERT', 'NOUGAT', 'BITES'),
    allowNull: false,
    defaultValue: 'CAKE',
  });

  await q.sequelize.query(
    `UPDATE categories SET family = 'DESSERT' WHERE slug IN ('postres', 'fatias')`,
    { type: QueryTypes.UPDATE },
  );
  await q.sequelize.query(
    `UPDATE categories SET family = 'NOUGAT' WHERE slug LIKE '%turron%'`,
    { type: QueryTypes.UPDATE },
  );
  await q.sequelize.query(
    `UPDATE categories SET family = 'BITES' WHERE slug LIKE '%bocad%'`,
    { type: QueryTypes.UPDATE },
  );
};

export const down = async ({ context: q }: MigrationParams<QueryInterface>): Promise<void> => {
  await removeColumnIfPresent(q, 'categories', 'family');
};
