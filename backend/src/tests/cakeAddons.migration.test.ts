import assert from 'node:assert/strict';
import { test } from 'node:test';
import { QueryTypes, type QueryInterface } from 'sequelize';
import type { MigrationParams } from 'umzug';
import { up as addExperienceGroup } from '../database/migrations/0114-cake-experience-addons';
import { up as fillAddonList } from '../database/migrations/0115-default-cake-addons-list';

type QueryOptions = { type?: QueryTypes; replacements?: Record<string, unknown> };

const migrationContext = (query: (sql: string, options: QueryOptions) => Promise<unknown>) =>
  ({ context: { sequelize: { query } } }) as unknown as MigrationParams<QueryInterface>;

test('0114 usa el identificador de MySQL al crear el grupo de adicionales', async () => {
  const createdOptions: unknown[] = [];
  const params = migrationContext(async (sql, { type, replacements }) => {
    if (sql.startsWith('INSERT INTO customization_groups')) {
      assert.equal(type, QueryTypes.INSERT);
      return [41, 1];
    }
    if (sql.includes('customization_options')) {
      assert.equal(replacements?.groupId, 41);
      if (sql.startsWith('SELECT MAX')) return [{ max_sort_order: null }];
      if (sql.startsWith('INSERT')) createdOptions.push(replacements?.name);
    }
    return [];
  });

  await addExperienceGroup(params);
  assert.deepEqual(createdOptions, [
    'Experiencia: canción personalizada',
    'Experiencia: video personalizado',
    'Invitación digital',
  ]);
});

test('0115 conserva la opción de un intento anterior e incluye los identificadores de las nuevas', async () => {
  const createdIds: number[] = [];
  let activeIds: unknown;
  const params = migrationContext(async (sql, { type, replacements } = {}) => {
    if (sql.startsWith('SELECT id FROM customization_groups')) return [{ id: 41 }];
    if (sql.includes('FROM customization_options')) {
      return [{ id: 100, name: 'Cupcakes con la misma temática', image_url: null, status: 'ACTIVE' }];
    }
    if (sql.startsWith('INSERT INTO customization_options')) {
      assert.equal(type, QueryTypes.INSERT);
      assert.equal(replacements?.groupId, 41);
      assert.notEqual(replacements?.name, 'Cupcakes con la misma temática');
      const id = 101 + createdIds.length;
      createdIds.push(id);
      return [id, 1];
    }
    if (sql.includes('id NOT IN (:targetIds)')) activeIds = replacements?.targetIds;
    return [];
  });

  await fillAddonList(params);
  assert.equal(createdIds.length, 5);
  assert.deepEqual(activeIds, [100, ...createdIds]);
});
