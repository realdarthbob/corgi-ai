import type { IndexingJobStatus, JobStatus } from '@corgi-ai/shared';
import { Badge } from '@/components/ui/badge.tsx';

const variants = {
  pending: 'secondary',
  processing: 'outline',
  succeeded: 'default',
  partially_completed: 'secondary',
  failed: 'destructive'
} as const;

export function JobStatusBadge({ status }: { status: JobStatus | IndexingJobStatus }) {
  return <Badge variant={variants[status]}>{status.replace('_', ' ')}</Badge>;
}
