import assert from 'node:assert/strict';
import { mkdtemp, readFile, rmdir, unlink } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import sharp from 'sharp';
import { isMediaVariantWidth, mediaVariant, removeMediaVariants } from '../modules/media/mediaVariants';

test('crea una miniatura WebP una sola vez y conserva el original para ampliar', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'misky-media-'));
  const source = path.join(directory, 'original.png');
  try {
    await sharp({ create: { width: 1200, height: 600, channels: 4, background: '#a35480' } }).png().toFile(source);
    const original = await readFile(source);
    const [first, second] = await Promise.all([mediaVariant(source, 192), mediaVariant(source, 192)]);
    assert.deepEqual(first, second);
    assert.equal(first.cacheable, true);
    assert.notEqual(first.file, source);
    const thumb = await sharp(await readFile(first.file)).metadata();
    assert.equal(thumb.format, 'webp');
    assert.equal(thumb.width, 192);
    assert.equal(thumb.height, 96);
    assert.deepEqual(await readFile(source), original);
    await unlink(source);
    await assert.rejects(mediaVariant(source, 192), { code: 'ENOENT' });
  } finally {
    await removeMediaVariants(source);
    await unlink(source).catch(() => undefined);
    await rmdir(path.join(directory, '.variants-v1')).catch(() => undefined);
    await rmdir(directory);
  }
});

test('admite únicamente los tamaños publicados', () => {
  assert.equal(isMediaVariantWidth('192'), true);
  assert.equal(isMediaVariantWidth('1600'), true);
  assert.equal(isMediaVariantWidth('0192'), false);
  assert.equal(isMediaVariantWidth('193'), false);
});
