import { DataTypes, InferAttributes, InferCreationAttributes, Model } from 'sequelize';
import { sequelize } from '../connection';

export class CakeVisualPreviewUsage extends Model<InferAttributes<CakeVisualPreviewUsage>, InferCreationAttributes<CakeVisualPreviewUsage>> {
  declare userId: number;
  declare usageDay: string;
  declare used: number;
}

CakeVisualPreviewUsage.init({
  userId: {
    type: DataTypes.BIGINT.UNSIGNED,
    primaryKey: true,
    references: { model: 'users', key: 'id' },
    onDelete: 'CASCADE',
  },
  usageDay: { type: DataTypes.DATEONLY, allowNull: false },
  used: { type: DataTypes.TINYINT.UNSIGNED, allowNull: false },
}, { sequelize, tableName: 'cake_visual_preview_usage', timestamps: false });
