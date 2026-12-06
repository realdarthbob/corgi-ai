export const ROUTER = {
  INDEXING: 'indexing',
  SEARCH: 'search'
} as const;

export const MODEL_INPUT_CHARS = 20000;

export const CHUNK_TOKENS = 512;
export const CHUNK_OVERLAP_TOKENS = 64;

export const PARSE_MAX_OUTPUT_TOKENS = 16000;

export const IMAGE_TYPES = new Set<string>(['image/png', 'image/jpeg', 'image/gif', 'image/webp']);

export const PHOTO_RENDER_SCALE = 2;
export const PHOTO_JPEG_QUALITY = 85;

// LangGraph's `messages` stream mode skips any model call carrying this tag.
export const NOSTREAM_TAG = 'langsmith:nostream';

export const VOYAGE_EMBEDDINGS_URL = 'https://api.voyageai.com/v1/embeddings';
export const VOYAGE_MODEL = 'voyage-4';
export const VOYAGE_MAX_BATCH_INPUTS = 1000;
// Voyage allows 320K tokens per request; the budget is counted with a different tokenizer than
// Voyage's, so it keeps a margin rather than sitting on the limit.
export const VOYAGE_MAX_BATCH_TOKENS = 256_000;
export const VOYAGE_TIMEOUT_MS = 60_000;
export const STORE_TIMEOUT_MS = 30_000;

export const INDEXING_REPLY = {
  NO_DOCUMENT:
    'I could not find a submitted job to store. Please submit your documents first, then ask me to store them and mention the job id.',
  FAILED: 'I could not store the document right now. Nothing was saved, so please try again later.',
  IN_PROGRESS: 'That document is already being processed. Ask me again in a moment.',
  UNKNOWN_JOB: 'I could not find that submission, so nothing was stored.',
  JOB_UNREADABLE:
    'I could not read that submission right now, so nothing was stored. Please try again later.'
} as const;
