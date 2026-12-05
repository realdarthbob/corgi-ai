import type { JobStatus } from '@corgi-ai/shared';
import { Badge } from '@/components/ui/badge.tsx';

const variants = {
  pending: 'secondary',
  processing: 'outline',
  succeeded: 'default',
  failed: 'destructive'
} as const;

export function JobStatusBadge({ status }: { status: JobStatus }) {
  return <Badge variant={variants[status]}>{status}</Badge>;
}
