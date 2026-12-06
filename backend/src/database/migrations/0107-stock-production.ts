import { DataTypes, type QueryInterface } from 'sequelize';
import type { MigrationParams } from 'umzug';

export const up = async ({ context: q }: MigrationParams<QueryInterface>) => {
  const tables = (await q.showAllTables()).map(String);
  if (!tables.includes('stock_production_recipes')) await q.createTable('stock_production_recipes', {
    id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
    output_inventory_item_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, unique: true },
    yield_quantity: { type: DataTypes.DECIMAL(12, 2), allowNull: false }, items_json: { type: DataTypes.JSON, allowNull: false },
    version: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 1 },
    created_at: { type: DataTypes.DATE, allowNull: false }, updated_at: { type: DataTypes.DATE, allowNull: false },
  });
  if (!tables.includes('stock_production_batches')) {
    await q.createTable('stock_production_batches', {
      id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true }, branch_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false },
      output_inventory_item_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false }, recipe_version: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
      batch_count: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false }, output_quantity: { type: DataTypes.DECIMAL(12, 2), allowNull: false },
      items_json: { type: DataTypes.JSON, allowNull: false }, total_cost: { type: DataTypes.DECIMAL(12, 2), allowNull: false },
      actor_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false }, idempotency_key: { type: DataTypes.STRING(80), allowNull: false }, request_hash: { type: DataTypes.STRING(64), allowNull: false },
      created_at: { type: DataTypes.DATE, allowNull: false }, updated_at: { type: DataTypes.DATE, allowNull: false },
    });
    await q.addIndex('stock_production_batches', ['branch_id', 'idempotency_key'], { name: 'uq_production_retry', unique: true });
  }
  await q.changeColumn('inventory_movements', 'type', { type: DataTypes.ENUM('PURCHASE', 'RESERVE', 'RELEASE', 'CONSUME', 'WASTE', 'ADJUSTMENT', 'TRANSFER_OUT', 'TRANSFER_IN', 'PRODUCTION_IN', 'PRODUCTION_OUT'), allowNull: false });
};
// Los movimientos de producción forman parte del historial: la reversión no los borra.
export const down = async () => undefined;
