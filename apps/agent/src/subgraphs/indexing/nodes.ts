import { AIMessage, HumanMessage, type BaseMessage } from '@langchain/core/messages';
import type { BaseChatModel } from '@langchain/core/language_models/chat_models';
import type { ConditionalEdgeRouter, GraphNode } from '@langchain/langgraph';
import { CORGI_JOB_ID_KEY, type IndexingResult } from '@corgi-ai/shared';
import { INDEXING_REPLY } from '@/constants.ts';
import {
  isPermanentReason,
  processIndexingJob,
  resultOfFinishedIndexingJob,
  type DocumentResult,
  type IndexingDeps,
  type ProcessedIndexingJob
} from '@/indexing/process-job.ts';
import type { IndexingState } from '@/subgraphs/indexing/state.ts';

// UUID only: a looser pattern read "Great job: thanks" as a job id.
const JOB_ID_IN_TEXT =
  /\bjob\s*id\s*[:=]\s*([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\b/i;

export function findJobId(messages: BaseMessage[]): string | undefined {
  const latest = messages.findLast((message) => HumanMessage.isInstance(message));
  if (latest === undefined) return undefined;
  const attached: unknown = latest.additional_kwargs[CORGI_JOB_ID_KEY];
  if (typeof attached === 'string' && attached.length > 0) return attached;
  return JOB_ID_IN_TEXT.exec(latest.text)?.[1];
}

export const resolveJob: GraphNode<typeof IndexingState> = (state) => ({
  jobId: findJobId(state.messages)
});

export const hasJob: ConditionalEdgeRouter<{
  InputSchema: typeof IndexingState;
  Nodes: 'process' | 'noDocument';
}> = (state) => (state.jobId === undefined ? 'noDocument' : 'process');

// indexingResults is checkpointed, so it is cleared rather than left from an earlier turn.
export const noDocument: GraphNode<typeof IndexingState> = () => ({
  indexingResults: [],
  messages: [new AIMessage(INDEXING_REPLY.NO_DOCUMENT)]
});

const replyFor = (result: DocumentResult, name?: string, exhausted = false): string => {
  if (result.status === 'failed') {
    if (isPermanentReason(result.reason)) {
      return `I could not store this document. ${result.reason ?? ''} Trying again will not change that.`;
    }
    if (exhausted) {
      return `I could not store this document: it has used all its processing attempts and will not be retried.${result.reason ? ` The last problem was: ${result.reason}` : ''}`;
    }
    return INDEXING_REPLY.FAILED;
  }
  if (result.outcome === 'rejected') {
    return `I did not store this document: ${result.reason ?? 'it is not about a corgi.'}`;
  }
  return name === undefined
    ? 'I stored the information from this document.'
    : `I stored the information about ${name}.`;
};

interface Outcome {
  result?: DocumentResult;
  reply: string;
}

async function settle(
  model: BaseChatModel,
  deps: IndexingDeps,
  processed: ProcessedIndexingJob,
  retried = false
): Promise<Outcome> {
  if (processed.kind === 'finished') {
    return { result: processed.result, reply: replyFor(processed.result, processed.profileName) };
  }
  return afterRefusedClaim(model, deps, processed, retried);
}

async function afterRefusedClaim(
  model: BaseChatModel,
  deps: IndexingDeps,
  processed: Extract<ProcessedIndexingJob, { kind: 'not_claimed' }>,
  retried: boolean
): Promise<Outcome> {
  const { indexingJobId, failure } = processed;
  if (failure === 'unavailable') {
    return {
      result: { indexingJobId, status: 'failed', reason: INDEXING_REPLY.FAILED },
      reply: INDEXING_REPLY.FAILED
    };
  }
  if (failure === 'not_found') return { reply: INDEXING_REPLY.UNKNOWN_JOB };

  const existing = await deps.store.getIndexingJob(indexingJobId);
  if (!existing.ok) {
    return {
      result: { indexingJobId, status: 'failed', reason: INDEXING_REPLY.FAILED },
      reply: INDEXING_REPLY.FAILED
    };
  }
  const result = resultOfFinishedIndexingJob(existing.value);
  if (result === undefined) return { reply: INDEXING_REPLY.IN_PROGRESS };
  if (result.status === 'failed' && !retried) {
    // A failed job under the attempt cap is claimable, so the refusal may have come from another
    // processor that has since recorded a transient failure; claim once more before calling it final.
    return settle(model, deps, await processIndexingJob(model, deps, indexingJobId), true);
  }
  return {
    result,
    reply: `This document was already processed. ${replyFor(result, undefined, true)}`
  };
}

export const processSubmittedJob = (
  model: BaseChatModel,
  deps: IndexingDeps
): GraphNode<typeof IndexingState> => {
  return async (state) => {
    const jobId = state.jobId;
    if (jobId === undefined) return noDocument(state, {});

    const job = await deps.store.getJob(jobId);
    if (!job.ok) {
      const reply =
        job.failure === 'not_found' ? INDEXING_REPLY.UNKNOWN_JOB : INDEXING_REPLY.JOB_UNREADABLE;
      return { indexingResults: [], messages: [new AIMessage(reply)] };
    }

    const lines: string[] = [];
    const indexingResults: IndexingResult[] = [];
    for (const document of job.value.documents) {
      const processed = await processIndexingJob(model, deps, document.indexingJobId);
      const { result, reply } = await settle(model, deps, processed);
      lines.push(`${document.filename}: ${reply}`);
      if (result !== undefined) indexingResults.push({ jobId, ...result });
    }

    return { indexingResults, messages: [new AIMessage(lines.join('\n'))] };
  };
};
