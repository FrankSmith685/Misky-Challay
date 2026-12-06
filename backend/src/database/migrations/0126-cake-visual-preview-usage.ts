import { DataTypes, type QueryInterface } from 'sequelize';
import type { MigrationParams } from 'umzug';
import { tableExists } from '../migrationHelpers';

export const up = async ({ context }: MigrationParams<QueryInterface>) => {
  if (await tableExists(context, 'cake_visual_preview_usage')) return;
  await context.createTable('cake_visual_preview_usage', {
    user_id: {
      type: DataTypes.BIGINT.UNSIGNED,
      primaryKey: true,
      references: { model: 'users', key: 'id' },
      onDelete: 'CASCADE',
    },
    usage_day: { type: DataTypes.DATEONLY, allowNull: false },
    used: { type: DataTypes.TINYINT.UNSIGNED, allowNull: false },
  });
};

export const down = async ({ context }: MigrationParams<QueryInterface>) => {
  await context.dropTable('cake_visual_preview_usage');
};
