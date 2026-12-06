import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { QueryInterface } from 'sequelize';
import type { MigrationParams } from 'umzug';
import { up, down } from '../database/migrations/0109-tray-bag-sale-formats';

test('amplía los formatos sin borrar presentaciones y protege la reversión si ya se utilizan', async () => {
  const changes: Array<{ type: { values: string[] }; allowNull: boolean }> = [];
  let total = 1;
  const params = { context: {
    changeColumn: async (table: string, column: string, attributes: typeof changes[number]) => {
      assert.equal(table, 'product_variants'); assert.equal(column, 'sale_format'); changes.push(attributes);
    },
    sequelize: { query: async () => [[{ total }], {}] },
  } } as unknown as MigrationParams<QueryInterface>;
  await up(params);
  assert.deepEqual(changes[0].type.values, ['UNIT', 'BOX', 'PACK', 'TRAY', 'BAG']);
  assert.equal(changes[0].allowNull, true);
  await assert.rejects(down(params), /Hay presentaciones/);
  assert.equal(changes.length, 1);
  total = 0;
  await down(params);
  assert.deepEqual(changes[1].type.values, ['UNIT', 'BOX', 'PACK']);
});
