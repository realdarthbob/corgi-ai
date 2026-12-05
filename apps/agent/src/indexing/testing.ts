import {
  EMBEDDING_DIMENSIONS,
  type ClaimedJob,
  type IndexingJob,
  type JobResult
} from '@corgi-ai/shared';
import type { BaseLanguageModelInput } from '@langchain/core/language_models/base';
import type { BaseMessage } from '@langchain/core/messages';
import { RunnableLambda } from '@langchain/core/runnables';
import { FakeListChatModel } from '@langchain/core/utils/testing';
import type { Embedder } from '@/indexing/embedder.ts';
import type { IndexingDeps } from '@/indexing/process-job.ts';
import type { CorgiStore, StoreFailure, StoreResult } from '@/indexing/store.ts';

export const claimedJob = (overrides: Partial<ClaimedJob> = {}): ClaimedJob => ({
  jobId: 'job-1',
  documentId: 'doc-1',
  filename: 'biscuit.txt',
  mimeType: 'text/plain',
  notes: null,
  contentBase64: Buffer.from('Biscuit is a Pembroke Welsh Corgi. Vaccinated in May.').toString(
    'base64'
  ),
  attempts: 1,
  ...overrides
});

export const indexingJob = (overrides: Partial<IndexingJob> = {}): IndexingJob => ({
  id: 'job-1',
  documentId: 'doc-1',
  status: 'pending',
  outcome: null,
  reason: null,
  corgiId: null,
  attempts: 0,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  ...overrides
});

export interface FakeStore extends CorgiStore {
  claims: string[];
  recorded: { jobId: string; result: JobResult }[];
}

export interface FakeStoreOptions {
  pending?: IndexingJob[];
  claim?: StoreResult<ClaimedJob>;
  job?: StoreResult<IndexingJob>;
  record?: StoreResult<IndexingJob>;
  list?: () => StoreResult<IndexingJob[]>;
}

const unavailable = { ok: false, failure: 'unavailable' } as const satisfies {
  ok: false;
  failure: StoreFailure;
};

export function fakeStore(options: FakeStoreOptions = {}): FakeStore {
  const store: FakeStore = {
    claims: [],
    recorded: [],
    listPendingJobs: () =>
      Promise.resolve(options.list?.() ?? { ok: true, value: options.pending ?? [] }),
    getJob: () =>
      Promise.resolve(
        options.job ?? {
          ok: true,
          value: indexingJob({ status: 'succeeded', outcome: 'accepted', corgiId: 'corgi-1' })
        }
      ),
    claimJob: (jobId) => {
      store.claims.push(jobId);
      return Promise.resolve(options.claim ?? { ok: true, value: claimedJob({ jobId }) });
    },
    recordResult: (jobId, result) => {
      store.recorded.push({ jobId, result });
      return Promise.resolve(
        options.record ?? {
          ok: true,
          value: indexingJob({
            id: jobId,
            status: result.kind === 'failed' ? 'failed' : 'succeeded',
            outcome: result.kind === 'accepted' || result.kind === 'rejected' ? result.kind : null,
            reason: result.kind === 'accepted' ? null : result.reason,
            corgiId: result.kind === 'accepted' ? 'corgi-1' : null
          })
        }
      );
    }
  };
  return store;
}

export const downStore = (): FakeStore =>
  fakeStore({ claim: unavailable, job: unavailable, record: unavailable, list: () => unavailable });

export const fakeEmbedder = (): Embedder & { calls: string[][] } => {
  const calls: string[][] = [];
  return {
    calls,
    embed: (texts) => {
      calls.push(texts);
      return Promise.resolve(
        texts.map(() => Array.from({ length: EMBEDDING_DIMENSIONS }, () => 0.1))
      );
    }
  };
};

export const fakeDeps = (store: CorgiStore = fakeStore()): IndexingDeps => ({
  store,
  embedder: fakeEmbedder()
});

export interface FakeStructuredOptions {
  // Where Anthropic puts the stop reason: response_metadata for a whole response,
  // additional_kwargs when it was streamed.
  stopReason?: { location: 'response_metadata' | 'additional_kwargs'; value: string };
}

// FakeListChatModel ignores `includeRaw`, but the parse step needs the raw message to read its stop
// reason. This returns { raw, parsed } like a real model, with parsed null when the reply is not
// JSON, as a reply cut off at the output budget is.
export class FakeStructuredModel extends FakeListChatModel {
  constructor(
    responses: string[],
    private readonly options: FakeStructuredOptions = {}
  ) {
    super({ responses });
  }

  override async _generate(
    messages: BaseMessage[],
    options: Parameters<FakeListChatModel['_generate']>[1],
    runManager?: Parameters<FakeListChatModel['_generate']>[2]
  ) {
    const result = await super._generate(messages, options, runManager);
    const message = result.generations[0]?.message;
    const stop = this.options.stopReason;
    if (message !== undefined && stop !== undefined) {
      message[stop.location] = { stop_reason: stop.value };
    }
    return result;
  }

  override withStructuredOutput(schema: unknown, config?: { includeRaw?: boolean }): never {
    if (config?.includeRaw !== true) {
      return super.withStructuredOutput(schema as never, config as never) as never;
    }
    return RunnableLambda.from(async (input: BaseLanguageModelInput, runConfig) => {
      const raw = await this.invoke(input, runConfig);
      let parsed: unknown = null;
      try {
        parsed = JSON.parse(raw.text);
      } catch {
        // parsed stays null
      }
      return { raw, parsed };
    }) as never;
  }
}

export const structuredAnswers = (...responses: unknown[]) =>
  new FakeStructuredModel(responses.map((response) => JSON.stringify(response)));
