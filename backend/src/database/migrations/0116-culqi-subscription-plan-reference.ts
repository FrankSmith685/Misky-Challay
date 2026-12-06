import { DataTypes, type QueryInterface } from 'sequelize';
import type { MigrationParams } from 'umzug';
import { addColumnIfMissing, removeColumnIfPresent } from '../migrationHelpers';

/** Guarda el plan equivalente creado en Culqi para reutilizarlo en nuevas altas. */
export const up = async ({ context: q }: MigrationParams<QueryInterface>): Promise<void> => {
  await addColumnIfMissing(q, 'subscription_plans', 'provider_plan_id', {
    type: DataTypes.STRING(100), allowNull: true,
  });
};

export const down = async ({ context: q }: MigrationParams<QueryInterface>): Promise<void> => {
  await removeColumnIfPresent(q, 'subscription_plans', 'provider_plan_id');
};
