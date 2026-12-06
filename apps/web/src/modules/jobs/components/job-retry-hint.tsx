import type { IndexingJobStatus } from '@corgi-ai/shared';
import { Badge } from '@/components/ui/badge.tsx';
import type { RetryHint } from '@/modules/jobs/types.ts';

const labels: Record<RetryHint, string> = {
  'will-retry': 'Will retry',
  'retries-exhausted': 'Retries exhausted'
};

interface JobRetryHintProps {
  status: IndexingJobStatus;
  attempts: number;
  maxAttempts: number;
}

export function JobRetryHint({ status, attempts, maxAttempts }: JobRetryHintProps) {
  if (status !== 'failed') return null;
  const hint: RetryHint = attempts < maxAttempts ? 'will-retry' : 'retries-exhausted';
  return <Badge variant="outline">{labels[hint]}</Badge>;
}
