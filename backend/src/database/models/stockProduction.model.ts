import { CreationOptional, DataTypes, InferAttributes, InferCreationAttributes, Model } from 'sequelize';
import { sequelize } from '../connection';

export interface ProductionLine { inventoryItemId: number; quantity: number; wastePercent: number }
export class StockProductionRecipe extends Model<InferAttributes<StockProductionRecipe>, InferCreationAttributes<StockProductionRecipe>> {
  declare id: CreationOptional<number>;
  declare outputInventoryItemId: number;
  declare yieldQuantity: number;
  declare itemsJson: ProductionLine[];
  declare version: CreationOptional<number>;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;
}
StockProductionRecipe.init({
  id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
  outputInventoryItemId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, unique: true },
  yieldQuantity: { type: DataTypes.DECIMAL(12, 2), allowNull: false },
  itemsJson: { type: DataTypes.JSON, allowNull: false },
  version: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 1 },
  createdAt: { type: DataTypes.DATE, allowNull: false }, updatedAt: { type: DataTypes.DATE, allowNull: false },
}, { sequelize, modelName: 'StockProductionRecipe', tableName: 'stock_production_recipes' });

export class StockProductionBatch extends Model<InferAttributes<StockProductionBatch>, InferCreationAttributes<StockProductionBatch>> {
  declare id: CreationOptional<number>;
  declare branchId: number;
  declare outputInventoryItemId: number;
  declare recipeVersion: number;
  declare batchCount: number;
  declare outputQuantity: number;
  declare itemsJson: ProductionLine[];
  declare totalCost: number;
  declare actorId: number;
  declare idempotencyKey: string;
  declare requestHash: string;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;
}
StockProductionBatch.init({
  id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
  branchId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false },
  outputInventoryItemId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false },
  recipeVersion: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false }, batchCount: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
  outputQuantity: { type: DataTypes.DECIMAL(12, 2), allowNull: false }, itemsJson: { type: DataTypes.JSON, allowNull: false },
  totalCost: { type: DataTypes.DECIMAL(12, 2), allowNull: false }, actorId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false },
  idempotencyKey: { type: DataTypes.STRING(80), allowNull: false }, requestHash: { type: DataTypes.STRING(64), allowNull: false },
  createdAt: { type: DataTypes.DATE, allowNull: false }, updatedAt: { type: DataTypes.DATE, allowNull: false },
}, { sequelize, modelName: 'StockProductionBatch', tableName: 'stock_production_batches', indexes: [{ unique: true, fields: ['branch_id', 'idempotency_key'], name: 'uq_production_retry' }] });
