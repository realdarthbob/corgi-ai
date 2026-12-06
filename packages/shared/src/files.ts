export const MAX_FILES_PER_JOB = 5;
export const MAX_FILE_BYTES = 10 * 1024 * 1024;
export const MAX_JOB_NAME_LENGTH = 200;
export const MAX_NOTE_LENGTH = 10_000;

export const SUPPORTED_MIME_TYPES = [
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
  'text/plain',
  'text/markdown'
] as const;

const BY_EXTENSION: Record<string, string> = {
  pdf: 'application/pdf',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  txt: 'text/plain',
  md: 'text/markdown',
  markdown: 'text/markdown'
};

export class MimeTypes {
  // Browsers and curl label .md uploads application/octet-stream, so the declared type alone
  // would reject Markdown that is perfectly supported.
  static resolve(filename: string, declared: string): string {
    const base = (declared.split(';')[0] ?? '').trim().toLowerCase();
    if (base !== '' && base !== 'application/octet-stream') return base;
    const extension = filename.split('.').pop()?.toLowerCase() ?? '';
    return BY_EXTENSION[extension] ?? base;
  }

  static isSupported(mimeType: string): boolean {
    return (SUPPORTED_MIME_TYPES as readonly string[]).includes(mimeType);
  }
}
