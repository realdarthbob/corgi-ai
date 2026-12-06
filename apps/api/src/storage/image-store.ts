import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { CorgiPhoto } from '@corgi-ai/shared';

export interface StoredImage {
  mimeType: 'image/jpeg';
  content: Buffer;
}

export interface ImageStore {
  save(corgiId: string, documentId: string, photo: CorgiPhoto): Promise<string>;
  read(imagePath: string): Promise<StoredImage | null>;
  remove(imagePath: string): Promise<void>;
}

export class LocalImageStore implements ImageStore {
  constructor(private readonly root: string) {}

  async save(corgiId: string, documentId: string, photo: CorgiPhoto) {
    const relative = `${corgiId}/${documentId}.jpg`;
    const file = this.resolve(relative);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, Buffer.from(photo.contentBase64, 'base64'));
    return relative;
  }

  async read(relative: string) {
    try {
      return { mimeType: 'image/jpeg' as const, content: await readFile(this.resolve(relative)) };
    } catch (err) {
      if (err instanceof Error && 'code' in err && err.code === 'ENOENT') return null;
      throw err;
    }
  }

  async remove(relative: string) {
    await rm(this.resolve(relative), { force: true });
  }

  // A stored path that resolves outside the root must never be read or removed.
  private resolve(relative: string) {
    const root = path.resolve(this.root);
    const file = path.resolve(root, relative);
    if (!file.startsWith(`${root}${path.sep}`)) throw new Error('Image path escapes the store');
    return file;
  }
}
