import assert from 'node:assert/strict';
import { afterEach, mock, test } from 'node:test';
import type { Attributes, CreationAttributes, FindOrCreateOptions, SaveOptions, Transaction } from 'sequelize';
import { BusinessSetting, SettingRevision, sequelize } from '@database/models';
import { decryptSetting } from '@shared/security/settingsEncryption';
import { settingsService } from '@modules/settings/settings.service';
import { publicSocialLinks } from '@modules/settings/socialLinks';

afterEach(() => mock.restoreAll());

const instagram = { platform: 'instagram', url: 'https://instagram.com/pasteleria', enabled: true } as const;
const facebook = { platform: 'facebook', url: 'https://facebook.com/pasteleria', enabled: false } as const;

function mockPersistence() {
  let stored: Attributes<BusinessSetting> | null = null;
  const revisions: Array<CreationAttributes<SettingRevision>> = [];
  const transaction = { LOCK: { UPDATE: 'UPDATE' } } as unknown as Transaction;
  mock.method(sequelize, 'transaction', async (_options: unknown, run: (tx: Transaction) => Promise<unknown>) => {
    const before = stored;
    try {
      return await run(transaction);
    } catch (error) {
      stored = before;
      throw error;
    }
  });
  mock.method(BusinessSetting, 'findOrCreate', async (options: FindOrCreateOptions<Attributes<BusinessSetting>, CreationAttributes<BusinessSetting>>) => {
    assert.equal(options.transaction, transaction);
    assert.equal(options.lock, transaction.LOCK.UPDATE);
    const created = stored === null;
    const row = BusinessSetting.build(stored ?? options.defaults, { isNewRecord: created });
    if (created) assert.ok(row.socialLinksJson, 'La fila inicial debe incluir el atributo del modelo');
    mock.method(row, 'save', async (saveOptions: SaveOptions) => {
      assert.equal(saveOptions.transaction, transaction);
      stored = row.get({ plain: true });
      return row;
    });
    return [row, created];
  });
  mock.method(BusinessSetting, 'findByPk', async () =>
    stored ? BusinessSetting.build(stored, { isNewRecord: false }) : null,
  );
  const saveRevision = mock.method(SettingRevision, 'create', async (values: CreationAttributes<SettingRevision>, options: SaveOptions) => {
    assert.equal(options.transaction, transaction);
    revisions.push(values);
    return SettingRevision.build(values);
  });
  mock.method(SettingRevision, 'findOne', async () => SettingRevision.build(revisions[0]));
  return { revisions, saveRevision };
}

test('guarda perfiles en el atributo persistido, conserva las URL ocultas y permite restaurarlas', async () => {
  const { revisions } = mockPersistence();
  const created = await settingsService.updateBusinessInfo({ socialLinks: [instagram, facebook] }, 7);
  const hidden = { ...instagram, enabled: false };
  const updated = await settingsService.updateBusinessInfo({ socialLinks: [hidden, facebook] }, 7, created.version);
  const unrelated = await settingsService.updateBusinessInfo({ commercialName: 'Misky Challay' }, 7, updated.version);
  const reloaded = await settingsService.getBusinessInfoForAdmin();

  assert.deepEqual(created.business.socialLinks.slice(0, 2), [instagram, facebook]);
  assert.deepEqual(reloaded.business.socialLinks.slice(0, 2), [hidden, facebook]);
  assert.deepEqual(publicSocialLinks(reloaded.business.socialLinks), []);
  assert.deepEqual(JSON.parse(decryptSetting(revisions[0].snapshotEncrypted)), created.business);
  await assert.rejects(
    settingsService.updateBusinessInfo({ socialLinks: [] }, 7, updated.version),
    /cambió mientras la editabas/,
  );
  const restored = await settingsService.rollbackSetting('business', 1, 7, unrelated.version);
  assert.ok('version' in restored);
  assert.equal(restored.version, unrelated.version + 1);
  assert.deepEqual(publicSocialLinks((await settingsService.getBusinessInfo()).socialLinks), [instagram]);
});

test('si falla el historial, el guardado del perfil se revierte y permite reintentar', async () => {
  const { saveRevision } = mockPersistence();
  const created = await settingsService.updateBusinessInfo({ socialLinks: [instagram] }, 7);
  saveRevision.mock.mockImplementationOnce(async () => { throw new Error('No se pudo registrar la versión'); });
  await assert.rejects(
    settingsService.updateBusinessInfo({ socialLinks: [facebook] }, 7, created.version),
    /No se pudo registrar la versión/,
  );
  const unchanged = await settingsService.getBusinessInfoForAdmin();
  assert.equal(unchanged.version, created.version);
  assert.deepEqual(publicSocialLinks(unchanged.business.socialLinks), [instagram]);
  const retried = await settingsService.updateBusinessInfo({ socialLinks: [facebook] }, 7, created.version);
  assert.equal(retried.version, created.version + 1);
  assert.deepEqual(retried.business.socialLinks.find((link) => link.platform === 'facebook'), facebook);
});
