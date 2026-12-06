import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rmdir, unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import type { CreationAttributes } from 'sequelize';
import {
  BuilderPreset, CakeTheme, Category, CustomizationOption, InventoryItem, LocalPaymentSetting,
  MediaAsset, Product,
} from '@database/models';

test('la biblioteca conserva el PNG original y registra el QR publicado como imagen en uso', async (context) => {
  const directory = await mkdtemp(path.join(tmpdir(), 'payment-qr-'));
  const previousDirectory = process.env.MEDIA_DIR;
  process.env.MEDIA_DIR = directory;
  context.after(async () => {
    if (previousDirectory === undefined) delete process.env.MEDIA_DIR;
    else process.env.MEDIA_DIR = previousDirectory;
    for (const file of await readdir(directory)) await unlink(path.join(directory, file));
    await rmdir(directory);
  });

  const { mediaService, resolveMediaFile } = await import('../modules/media/media.service');
  const { localPaymentsBody } = await import('../modules/settings/settings.routes');
  assert.equal(path.dirname(resolveMediaFile('00000000-0000-4000-8000-000000000001.png')), directory);
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Z1eAAAAAASUVORK5CYII=';
  context.mock.method(MediaAsset, 'findOne', async () => null);
  let stored!: MediaAsset;
  context.mock.method(MediaAsset, 'create', async (values: CreationAttributes<MediaAsset>) => {
    stored = MediaAsset.build({ ...values, id: 42 });
    return stored;
  });
  const uploaded = await mediaService.upload({
    fileName: 'qr-yape.png',
    mimeType: 'image/png',
    dataUrl: `data:image/png;base64,${png}`,
    altText: 'QR de Yape',
    category: 'payment-qr',
  });
  assert.equal(uploaded.category, 'payment-qr');
  assert.deepEqual(await readFile(resolveMediaFile(stored.filename)), Buffer.from(png, 'base64'));
  assert.ok(localPaymentsBody.safeParse({
    yapeEnabled: true, yapePhone: '999111222', yapeRecipient: 'Titular de prueba',
    yapeQrImageUrl: uploaded.url, plinEnabled: false, plinPhone: '', plinRecipient: '', plinQrImageUrl: '',
    instructions: 'Verifica el importe y el destinatario.',
  }).success);

  context.mock.method(MediaAsset, 'findAndCountAll', async () => ({ rows: [stored], count: 1 }));
  context.mock.method(MediaAsset, 'findAll', async () => [stored]);
  context.mock.method(LocalPaymentSetting, 'findByPk', async () => ({ yapeQrImageUrl: uploaded.url }));
  for (const model of [BuilderPreset, CakeTheme, Category, CustomizationOption, InventoryItem, Product]) {
    context.mock.method(model, 'findAll', async () => []);
  }
  const listed = await mediaService.listPaged({ category: 'payment-qr' });
  assert.deepEqual(listed.items[0].usage.paymentQrs, ['QR de Yape']);
  assert.equal((await mediaService.health()).unused.count, 0);
});
