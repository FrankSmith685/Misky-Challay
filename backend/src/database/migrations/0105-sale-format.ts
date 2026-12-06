import { DataTypes, type QueryInterface } from 'sequelize';
import type { MigrationParams } from 'umzug';
import { addColumnIfMissing, removeColumnIfPresent } from '../migrationHelpers';

/** El formato no se deduce del nombre ni de las cajas registradas anteriormente. */
export const up = async ({ context }: MigrationParams<QueryInterface>): Promise<void> => {
  await addColumnIfMissing(context, 'product_variants', 'sale_format', {
    type: DataTypes.ENUM('UNIT', 'BOX', 'PACK'), allowNull: true, defaultValue: null,
  });
};

export const down = async ({ context }: MigrationParams<QueryInterface>): Promise<void> => {
  await removeColumnIfPresent(context, 'product_variants', 'sale_format');
};
