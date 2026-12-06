import type { MigrationParams } from 'umzug';
import type { QueryInterface } from 'sequelize';
import { DataTypes } from 'sequelize';
import { addColumnIfMissing, addIndexIfMissing } from '../migrationHelpers';

export const up = async ({ context }: MigrationParams<QueryInterface>) => {
  await addColumnIfMissing(context, 'orders', 'contact_email', { type: DataTypes.STRING(255), allowNull: true });
  await addColumnIfMissing(context, 'orders', 'guest_access_token_hash', { type: DataTypes.STRING(64), allowNull: true });
  await addColumnIfMissing(context, 'orders', 'guest_access_token_expires_at', { type: DataTypes.DATE, allowNull: true });
  await addIndexIfMissing(context, 'orders', ['guest_access_token_hash'], { name: 'orders_guest_access_token_hash', unique: true });
};

export const down = async ({ context }: MigrationParams<QueryInterface>) => {
  await context.removeIndex('orders', 'orders_guest_access_token_hash');
  await context.removeColumn('orders', 'guest_access_token_expires_at');
  await context.removeColumn('orders', 'guest_access_token_hash');
  await context.removeColumn('orders', 'contact_email');
};
