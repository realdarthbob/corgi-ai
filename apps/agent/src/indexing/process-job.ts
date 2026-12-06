import type { BaseChatModel } from '@langchain/core/language_models/chat_models';
import { HumanMessage, SystemMessage, BaseMessage } from '@langchain/core/messages';
import { z } from 'zod';
import {
  classifierOutputSchema,
  corgiProfileSchema,
  documentKindSchema,
  indexingJobResultSchema,
  parsedDocumentSchema,
  type ClaimedIndexingJob,
  type IndexingJob,
  type IndexingResult,
  type IndexingJobResult,
  type ParsedDocument
} from '@corgi-ai/shared';
import {
  IMAGE_TYPES,
  MODEL_INPUT_CHARS,
  NOSTREAM_TAG,
  PARSE_MAX_OUTPUT_TOKENS
} from '@/constants.ts';
import { CLASSIFIER_PROMPT, EXTRACTOR_PROMPT, PARSE_PROMPT } from '@/prompts/indexing.ts';
import { chunkMarkdown } from '@/indexing/chunk.ts';
import { PhotoCrops, type PhotoLocation } from '@/indexing/photo.ts';
import type { Embedder } from '@/indexing/embedder.ts';
import type { CorgiStore, StoreFailure } from '@/indexing/store.ts';
import { countTokens } from '@/indexing/tokens.ts';

export type DocumentResult = Omit<IndexingResult, 'jobId'>;

export interface IndexingDeps {
  store: CorgiStore;
  embedder: Embedder;
}

export type ProcessedIndexingJob =
  | { kind: 'not_claimed'; indexingJobId: string; failure: StoreFailure }
  | { kind: 'finished'; result: DocumentResult; profileName?: string };

// Failure reasons are fixed strings: they are stored on the job and shown to the user, so raw
// error text (which can carry keys or connection strings) must never reach them.
const REASON = {
  PARSE: 'The document could not be read.',
  NO_CONTENT: 'No readable content was found in the document.',
  CLASSIFY: 'The document could not be classified.',
  EXTRACT: 'The corgi profile could not be read from the document.',
  TOO_LONG: 'The document is too long to index.',
  NO_CHUNKS: 'The document has no content to index.',
  EMBED: 'The document could not be embedded.',
  BUILD: 'The result could not be built from the document.',
  STORE: 'The result could not be stored.',
  UNEXPECTED: 'The document could not be processed.'
} as const;

// Reasons that a retry cannot change: the same document fails the same way, so the reply says why
// instead of suggesting another attempt.
const PERMANENT_REASONS = new Set<string>([REASON.TOO_LONG, REASON.NO_CONTENT, REASON.NO_CHUNKS]);

export const isPermanentReason = (reason: string | undefined): boolean =>
  reason !== undefined && PERMANENT_REASONS.has(reason);

class PipelineFailure extends Error {
  constructor(readonly reason: string) {
    super(reason);
  }
}

const TEXT_TYPES = new Set(['text/plain', 'text/markdown']);

const parseOutputSchema = z.object({
  readable: z.boolean(),
  markdown: z.string(),
  title: parsedDocumentSchema.shape.title,
  documentKind: documentKindSchema,
  documentDate: parsedDocumentSchema.shape.documentDate,
  photo: z
    .object({
      page: z.number().int(),
      box: z.object({ x: z.number(), y: z.number(), w: z.number(), h: z.number() })
    })
    .nullish()
});

// PDFs and images go as LangChain standard blocks, which ChatAnthropic converts to its own
// document and image sources. Anthropic takes base64 documents only for PDF, so text is decoded.
function fileContent(job: ClaimedIndexingJob): HumanMessage['content'] {
  const mimeType = PhotoCrops.baseMimeType(job);
  if (mimeType === 'application/pdf') {
    return [{ type: 'file', mimeType, data: job.contentBase64 }];
  }
  if (IMAGE_TYPES.has(mimeType)) {
    return [{ type: 'image', mimeType, data: job.contentBase64 }];
  }
  if (TEXT_TYPES.has(mimeType)) {
    const text = Buffer.from(job.contentBase64, 'base64').toString('utf8');
    if (countTokens(text) > PARSE_MAX_OUTPUT_TOKENS) throw new PipelineFailure(REASON.TOO_LONG);
    return [{ type: 'text', text }];
  }
  throw new PipelineFailure(REASON.PARSE);
}

const withNotes = (job: ClaimedIndexingJob, markdown: string) => {
  const notes = job.notes?.trim();
  return notes ? `Notes from the user: ${notes}\n\n${markdown}` : markdown;
};

// Anthropic reports the stop reason in response_metadata for a whole response and in
// additional_kwargs when the response was streamed, which is how it arrives inside a graph run.
const stoppedAtOutputLimit = (message: BaseMessage): boolean =>
  message.response_metadata.stop_reason === 'max_tokens' ||
  message.additional_kwargs.stop_reason === 'max_tokens' ||
  message.response_metadata.finish_reason === 'length';

// includeRaw keeps the model's message when its JSON could not be parsed, which is exactly what a
// reply cut off at the output budget looks like; `parsed` is then null.
const rawResultSchema = z.object({
  raw: z.custom<BaseMessage>((value) => BaseMessage.isInstance(value)),
  parsed: z.unknown()
});

async function structured<T>(
  model: BaseChatModel,
  schema: z.ZodType<T>,
  prompt: string,
  input: HumanMessage['content'],
  reason: string,
  truncatedReason?: string
): Promise<T> {
  // The tag keeps these calls out of the `messages` stream mode: their output is document content
  // or internal JSON, never the reply. A tag is used rather than a callback because callbacks
  // passed in a bound config replace the graph's own instead of adding to them.
  const runnable = model
    .withStructuredOutput(schema, { method: 'jsonSchema', includeRaw: true })
    .withConfig({ tags: [NOSTREAM_TAG] });
  let answer: ReturnType<typeof rawResultSchema.safeParse>;
  try {
    answer = rawResultSchema.safeParse(
      await runnable.invoke([new SystemMessage(prompt), new HumanMessage(input)])
    );
  } catch {
    throw new PipelineFailure(reason);
  }
  if (!answer.success) throw new PipelineFailure(reason);
  const output = answer.data;
  if (truncatedReason !== undefined && stoppedAtOutputLimit(output.raw)) {
    throw new PipelineFailure(truncatedReason);
  }
  const parsed = schema.safeParse(output.parsed);
  if (!parsed.success) throw new PipelineFailure(reason);
  return parsed.data;
}

async function parseDocument(
  model: BaseChatModel,
  job: ClaimedIndexingJob
): Promise<{ parsed: ParsedDocument; photo: PhotoLocation | null | undefined } | undefined> {
  const output = await structured(
    model,
    parseOutputSchema,
    PARSE_PROMPT,
    fileContent(job),
    REASON.PARSE,
    REASON.TOO_LONG
  );
  if (!output.readable || output.markdown.trim().length === 0) return undefined;
  const parsed = parsedDocumentSchema.safeParse(output);
  if (!parsed.success) throw new PipelineFailure(REASON.PARSE);
  return { parsed: parsed.data, photo: output.photo };
}

async function buildResult(
  model: BaseChatModel,
  embedder: Embedder,
  job: ClaimedIndexingJob
): Promise<IndexingJobResult> {
  const parse = await parseDocument(model, job);
  if (parse === undefined) return { kind: 'rejected', reason: REASON.NO_CONTENT };
  const { parsed } = parse;

  const text = withNotes(job, parsed.markdown);
  const input = text.slice(0, MODEL_INPUT_CHARS);
  const verdict = await structured(
    model,
    classifierOutputSchema,
    CLASSIFIER_PROMPT,
    input,
    REASON.CLASSIFY
  );

  if (!verdict.isDog || !verdict.isCorgi) {
    const reason = verdict.reason.trim();
    return {
      kind: 'rejected',
      reason:
        reason.length > 0 ? reason : 'The document is not about a Pembroke or Cardigan Welsh Corgi.'
    };
  }

  const extracted = await structured(
    model,
    corgiProfileSchema,
    EXTRACTOR_PROMPT,
    input,
    REASON.EXTRACT
  );
  const corgi = { ...extracted, breed: extracted.breed ?? verdict.breed ?? null };

  const photo = parse.photo ? await PhotoCrops.cut(job, parse.photo) : null;

  const texts = await chunkMarkdown(text);
  if (texts.length === 0) throw new PipelineFailure(REASON.NO_CHUNKS);
  let vectors: number[][];
  try {
    vectors = await embedder.embed(texts);
  } catch {
    throw new PipelineFailure(REASON.EMBED);
  }
  if (vectors.length !== texts.length) throw new PipelineFailure(REASON.EMBED);

  const candidate = {
    kind: 'accepted',
    corgi,
    parsed,
    ...(photo !== null && { photo }),
    chunks: texts.map((content, chunkIndex) => ({
      chunkIndex,
      content,
      embedding: vectors[chunkIndex]
    }))
  };
  const checked = indexingJobResultSchema.safeParse(candidate);
  if (!checked.success) throw new PipelineFailure(REASON.BUILD);
  return checked.data;
}

export const resultOfFinishedIndexingJob = (job: IndexingJob): DocumentResult | undefined => {
  if (job.status === 'succeeded') {
    return {
      indexingJobId: job.id,
      status: 'succeeded',
      ...(job.outcome !== null && { outcome: job.outcome }),
      ...(job.corgiId !== null && { corgiId: job.corgiId }),
      ...(job.reason !== null && { reason: job.reason })
    };
  }
  if (job.status === 'failed') {
    return {
      indexingJobId: job.id,
      status: 'failed',
      ...(job.reason !== null && { reason: job.reason })
    };
  }
  return undefined;
};

export async function processIndexingJob(
  model: BaseChatModel,
  deps: IndexingDeps,
  indexingJobId: string
): Promise<ProcessedIndexingJob> {
  const claim = await deps.store.claimIndexingJob(indexingJobId);
  if (!claim.ok) return { kind: 'not_claimed', indexingJobId, failure: claim.failure };

  let result: IndexingJobResult;
  try {
    result = await buildResult(model, deps.embedder, claim.value);
  } catch (err) {
    const reason = err instanceof PipelineFailure ? err.reason : REASON.UNEXPECTED;
    result = { kind: 'failed', reason };
  }

  // Another processor may have recorded first, so what the store holds is the truth, not what
  // this run computed.
  const report = (stored: DocumentResult): ProcessedIndexingJob => {
    const name =
      result.kind === 'accepted' && stored.outcome === 'accepted' ? result.corgi.name : undefined;
    return { kind: 'finished', result: stored, ...(name !== undefined && { profileName: name }) };
  };
  const storeFailed = (): ProcessedIndexingJob => ({
    kind: 'finished',
    result: { indexingJobId, status: 'failed', reason: REASON.STORE }
  });

  const recorded = await deps.store.recordIndexingJobResult(indexingJobId, result);
  if (!recorded.ok) {
    // Best effort: a store that took the claim may still take the failure, leaving the job
    // retryable. If the first write committed before the answer was lost, this one returns what
    // is stored, which is then what gets reported.
    if (result.kind !== 'failed') {
      const retried = await deps.store.recordIndexingJobResult(indexingJobId, {
        kind: 'failed',
        reason: REASON.STORE
      });
      const stored = retried.ok ? resultOfFinishedIndexingJob(retried.value) : undefined;
      if (stored !== undefined) return report(stored);
    }
    return storeFailed();
  }

  const stored = resultOfFinishedIndexingJob(recorded.value);
  return stored === undefined ? storeFailed() : report(stored);
}
