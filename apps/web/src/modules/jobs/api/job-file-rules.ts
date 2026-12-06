import { MAX_FILE_BYTES, MimeTypes } from '@corgi-ai/shared';

export class JobFileRules {
  static problem(file: File): string | null {
    if (!MimeTypes.isSupported(MimeTypes.resolve(file.name, file.type))) {
      return 'Unsupported file type.';
    }
    if (file.size > MAX_FILE_BYTES) {
      return `Larger than ${String(MAX_FILE_BYTES / 1024 / 1024)} MB.`;
    }
    return null;
  }
}
