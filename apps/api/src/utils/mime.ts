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

// Browsers and curl label .md uploads application/octet-stream, so the declared type alone
// would reject Markdown that is perfectly supported.
export function resolveMimeType(filename: string, declared: string): string {
  const base = (declared.split(';')[0] ?? '').trim().toLowerCase();
  if (base !== '' && base !== 'application/octet-stream') return base;
  const extension = filename.split('.').pop()?.toLowerCase() ?? '';
  return BY_EXTENSION[extension] ?? base;
}

export function isSupportedMimeType(mimeType: string): boolean {
  return (SUPPORTED_MIME_TYPES as readonly string[]).includes(mimeType);
}
