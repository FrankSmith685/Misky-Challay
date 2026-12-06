import { DataTypes, type QueryInterface } from 'sequelize';
import type { MigrationParams } from 'umzug';

export const up = async ({ context: q }: MigrationParams<QueryInterface>) => {
  await q.changeColumn('product_variants', 'sale_format', {
    type: DataTypes.ENUM('UNIT', 'BOX', 'PACK', 'TRAY', 'BAG'), allowNull: true, defaultValue: null,
  });
};

export const down = async ({ context: q }: MigrationParams<QueryInterface>) => {
  const [rows] = await q.sequelize.query("SELECT COUNT(*) AS total FROM product_variants WHERE sale_format IN ('TRAY', 'BAG')");
  if (Number((rows as Array<{ total: number }>)[0]?.total) > 0) throw new Error('Hay presentaciones en bandejas o bolsas. Revisa sus formatos antes de revertir esta migración.');
  await q.changeColumn('product_variants', 'sale_format', {
    type: DataTypes.ENUM('UNIT', 'BOX', 'PACK'), allowNull: true, defaultValue: null,
  });
};
