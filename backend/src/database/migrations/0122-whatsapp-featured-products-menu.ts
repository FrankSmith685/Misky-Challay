import { DataTypes, type QueryInterface } from 'sequelize';
import type { MigrationParams } from 'umzug';
import { addColumnIfMissing, removeColumnIfPresent } from '../migrationHelpers';

/** Guarda el submenú que espera la siguiente respuesta del bot. */
export const up = async ({ context }: MigrationParams<QueryInterface>): Promise<void> => {
  await addColumnIfMissing(context, 'whatsapp_conversations', 'bot_state', {
    type: DataTypes.STRING(30),
    allowNull: false,
    defaultValue: 'MENU',
  });
};

export const down = async ({ context }: MigrationParams<QueryInterface>): Promise<void> => {
  await removeColumnIfPresent(context, 'whatsapp_conversations', 'bot_state');
};
