import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, stat, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

const widths = new Set([96, 192, 480, 768, 1200, 1600]);
const pending = new Map<string, Promise<string>>();
const directory = (source: string) => path.join(path.dirname(source), '.variants-v1');
const variantPath = (source: string, width: number) => path.join(directory(source), `${path.basename(source)}-${width}.webp`);

export const isMediaVariantWidth = (value: string) => widths.has(Number(value)) && String(Number(value)) === value;

export async function mediaVariant(source: string, width: number): Promise<{ file: string; cacheable: boolean }> {
  const original = await stat(source);
  const file = variantPath(source, width);
  if (await stat(file).catch(() => null)) return { file, cacheable: true };

  let work = pending.get(file);
  if (!work) {
    if (pending.size >= 4) return { file: source, cacheable: false };
    work = createVariant(source, file, width, original.size).finally(() => pending.delete(file));
    pending.set(file, work);
  }
  try {
    return { file: await work, cacheable: true };
  } catch {
    // Un archivo antiguo o un error temporal de codificación puede servirse con su URL original.
    return { file: source, cacheable: false };
  }
}

async function createVariant(source: string, file: string, width: number, originalBytes: number) {
  const image = sharp(await readFile(source), { limitInputPixels: 40_000_000 });
  const metadata = await image.metadata();
  if ((metadata.pages ?? 1) > 1) return source;
  const bytes = await image.autoOrient().resize({ width, withoutEnlargement: true }).webp({ quality: 84 }).toBuffer();
  if (bytes.length >= originalBytes) return source;
  await mkdir(directory(source), { recursive: true });
  const temporary = `${file}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, bytes);
    await rename(temporary, file);
  } finally {
    await unlink(temporary).catch(() => undefined);
  }
  return file;
}

export async function removeMediaVariants(source: string) {
  await Promise.all([...widths].map(async (width) => {
    const file = variantPath(source, width);
    await pending.get(file)?.catch(() => undefined);
    await unlink(file).catch(() => undefined);
  }));
}
