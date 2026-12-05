import type { ReactNode } from 'react';
import { Link, useParams } from 'react-router';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card.tsx';
import { JobDocumentCard } from '@/modules/jobs/components/job-document-card.tsx';
import { JobRetryHint } from '@/modules/jobs/components/job-retry-hint.tsx';
import { JobStatusBadge } from '@/modules/jobs/components/job-status-badge.tsx';
import { useJobDetail } from '@/modules/jobs/hooks/use-job-detail.ts';

export function JobDetailPage() {
  const { id = '' } = useParams();
  const { data: job, error, loading } = useJobDetail(id);

  let content: ReactNode;
  if (loading) {
    content = <p role="status">Loading job…</p>;
  } else if (error !== undefined) {
    content = <p role="alert">Could not load the job.</p>;
  } else if (job === null || job === undefined) {
    content = <p>Job not found.</p>;
  } else {
    content = (
      <div className="space-y-4">
        <Card>
          <CardHeader>
            <CardTitle>Job</CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-2">
              <dt className="text-muted-foreground">Status</dt>
              <dd>
                <JobStatusBadge status={job.status} />
              </dd>
              <dt className="text-muted-foreground">Outcome</dt>
              <dd>{job.outcome ?? '—'}</dd>
              <dt className="text-muted-foreground">Reason</dt>
              <dd>{job.reason ?? '—'}</dd>
              <dt className="text-muted-foreground">Corgi</dt>
              <dd>
                {job.corgiId ? (
                  <Link to={`/corgis/${job.corgiId}`} className="underline">
                    {job.corgiId}
                  </Link>
                ) : (
                  '—'
                )}
              </dd>
              <dt className="text-muted-foreground">Attempts</dt>
              <dd className="flex items-center gap-2">
                {job.attempts} / {job.maxAttempts}
                <JobRetryHint
                  status={job.status}
                  attempts={job.attempts}
                  maxAttempts={job.maxAttempts}
                />
              </dd>
              <dt className="text-muted-foreground">Created</dt>
              <dd>{job.createdAt}</dd>
              <dt className="text-muted-foreground">Updated</dt>
              <dd>{job.updatedAt}</dd>
            </dl>
          </CardContent>
        </Card>
        <JobDocumentCard document={job.document} />
      </div>
    );
  }

  return (
    <main className="space-y-4 p-4">
      <h1 className="text-2xl font-semibold">Job {id}</h1>
      {content}
    </main>
  );
}
