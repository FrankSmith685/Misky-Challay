import { DataTypes, type QueryInterface } from 'sequelize';
import type { MigrationParams } from 'umzug';

/**
 * Ocultar avisos de la bandeja sin borrar la evidencia de comunicaciones.
 * Solo los avisos ya leídos pueden pasar a este estado.
 */
export const up = async ({ context: q }: MigrationParams<QueryInterface>): Promise<void> => {
  const table = await q.describeTable('notifications');
  if (!table.dismissed_at) await q.addColumn('notifications', 'dismissed_at', { type: DataTypes.DATE, allowNull: true });

  const indexes = await q.showIndex('notifications') as Array<{ name: string }>;
  if (!indexes.some((index) => index.name === 'idx_notifications_dismissed')) {
    await q.addIndex('notifications', ['user_id', 'dismissed_at', 'read_at', 'channel', 'status'], { name: 'idx_notifications_dismissed' });
  }
};

export const down = async ({ context: q }: MigrationParams<QueryInterface>): Promise<void> => {
  const indexes = await q.showIndex('notifications') as Array<{ name: string }>;
  if (indexes.some((index) => index.name === 'idx_notifications_dismissed')) await q.removeIndex('notifications', 'idx_notifications_dismissed');
  const table = await q.describeTable('notifications');
  if (table.dismissed_at) await q.removeColumn('notifications', 'dismissed_at');
};
