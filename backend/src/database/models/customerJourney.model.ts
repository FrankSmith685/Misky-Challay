import {
  CreationOptional,
  DataTypes,
  InferAttributes,
  InferCreationAttributes,
  Model,
} from 'sequelize';
import { sequelize } from '../connection';

export interface ChannelPreferences {
  email: boolean;
  whatsapp: boolean;
  push: boolean;
}
export class CustomerWorkspace extends Model<
  InferAttributes<CustomerWorkspace>,
  InferCreationAttributes<CustomerWorkspace>
> {
  declare userId: number;
  declare revision: CreationOptional<number>;
  declare cartJson: CreationOptional<unknown[]>;
  declare favoritesJson: CreationOptional<unknown[]>;
  declare draftsJson: CreationOptional<Record<string, unknown>>;
  declare channelsJson: CreationOptional<ChannelPreferences>;
  declare updatedAt: CreationOptional<Date>;
}
CustomerWorkspace.init(
  {
    userId: { type: DataTypes.BIGINT.UNSIGNED, primaryKey: true, references: { model: 'users', key: 'id' } },
    revision: { type: DataTypes.INTEGER.UNSIGNED, defaultValue: 1, allowNull: false },
    cartJson: { type: DataTypes.JSON, defaultValue: [], allowNull: false },
    favoritesJson: { type: DataTypes.JSON, defaultValue: [], allowNull: false },
    draftsJson: { type: DataTypes.JSON, defaultValue: {}, allowNull: false },
    channelsJson: {
      type: DataTypes.JSON,
      defaultValue: { email: true, whatsapp: true, push: true },
      allowNull: false,
    },
    updatedAt: { type: DataTypes.DATE, allowNull: false },
  },
  { sequelize, tableName: 'customer_workspaces', modelName: 'CustomerWorkspace', createdAt: false },
);

export class CustomerMedia extends Model<
  InferAttributes<CustomerMedia>,
  InferCreationAttributes<CustomerMedia>
> {
  declare id: string;
  declare userId: number;
  declare hash: string;
  declare mime: string;
  declare bytes: Buffer;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;
}
CustomerMedia.init(
  {
    id: { type: DataTypes.STRING(36), primaryKey: true },
    userId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, references: { model: 'users', key: 'id' } },
    hash: { type: DataTypes.STRING(64), allowNull: false },
    mime: { type: DataTypes.STRING(40), allowNull: false },
    bytes: { type: DataTypes.BLOB('medium'), allowNull: false },
    createdAt: { type: DataTypes.DATE, allowNull: false },
    updatedAt: { type: DataTypes.DATE, allowNull: false },
  },
  {
    sequelize,
    tableName: 'customer_media',
    modelName: 'CustomerMedia',
    indexes: [
      { name: 'uq_customer_media_owner_hash', unique: true, fields: ['user_id', 'hash'] },
    ],
  },
);

export interface CaseMessage {
  id: string;
  author: 'CUSTOMER' | 'STAFF';
  text: string;
  createdAt: string;
}
export class CustomerOrderCase extends Model<
  InferAttributes<CustomerOrderCase>,
  InferCreationAttributes<CustomerOrderCase>
> {
  declare id: CreationOptional<number>;
  declare orderId: number;
  declare userId: number;
  declare branchId: number;
  declare kind: 'SUPPORT' | 'CHANGE' | 'DESIGN';
  declare status: CreationOptional<
    'OPEN' | 'AWAITING_CUSTOMER' | 'ACCEPTED' | 'REJECTED' | 'CLOSED'
  >;
  declare version: CreationOptional<number>;
  declare payloadJson: Record<string, unknown>;
  declare messagesJson: CaseMessage[];
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;
}
CustomerOrderCase.init(
  {
    id: { type: DataTypes.BIGINT.UNSIGNED, primaryKey: true, autoIncrement: true },
    orderId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, references: { model: 'orders', key: 'id' } },
    userId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, references: { model: 'users', key: 'id' } },
    branchId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, references: { model: 'branches', key: 'id' } },
    kind: { type: DataTypes.STRING(20), allowNull: false },
    status: { type: DataTypes.STRING(30), defaultValue: 'OPEN', allowNull: false },
    version: { type: DataTypes.INTEGER.UNSIGNED, defaultValue: 1, allowNull: false },
    payloadJson: { type: DataTypes.JSON, allowNull: false },
    messagesJson: { type: DataTypes.JSON, allowNull: false },
    createdAt: { type: DataTypes.DATE, allowNull: false },
    updatedAt: { type: DataTypes.DATE, allowNull: false },
  },
  {
    sequelize,
    tableName: 'customer_order_cases',
    modelName: 'CustomerOrderCase',
    indexes: [
      { fields: ['order_id', 'id'] },
      { fields: ['branch_id', 'status'] },
      { name: 'user_id', fields: ['user_id'] },
    ],
  },
);

export class CustomerCarePolicy extends Model<
  InferAttributes<CustomerCarePolicy>,
  InferCreationAttributes<CustomerCarePolicy>
> {
  declare id: CreationOptional<number>;
  declare version: CreationOptional<number>;
  declare content: string;
  declare productInstructionsJson: Record<string, string>;
  declare updatedAt: CreationOptional<Date>;
}
CustomerCarePolicy.init(
  {
    id: { type: DataTypes.INTEGER.UNSIGNED, primaryKey: true, defaultValue: () => 1 },
    version: { type: DataTypes.INTEGER.UNSIGNED, defaultValue: () => 1, allowNull: false },
    content: { type: DataTypes.TEXT, allowNull: false },
    productInstructionsJson: { type: DataTypes.JSON, allowNull: false },
    updatedAt: { type: DataTypes.DATE, allowNull: false },
  },
  {
    sequelize,
    tableName: 'customer_care_policies',
    modelName: 'CustomerCarePolicy',
    createdAt: false,
  },
);
