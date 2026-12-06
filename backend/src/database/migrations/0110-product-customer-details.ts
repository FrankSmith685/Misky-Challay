import { DataTypes, type QueryInterface } from 'sequelize';
import type { MigrationParams } from 'umzug';
import { addColumnIfMissing, removeColumnIfPresent } from '../migrationHelpers';

export const up = async ({ context }: MigrationParams<QueryInterface>) =>
  addColumnIfMissing(context, 'products', 'customer_details_json', { type: DataTypes.JSON, allowNull: true });
export const down = async ({ context }: MigrationParams<QueryInterface>) =>
  removeColumnIfPresent(context, 'products', 'customer_details_json');
