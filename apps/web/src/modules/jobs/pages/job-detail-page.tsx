import type { ReactNode } from 'react';
import { useParams } from 'react-router';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card.tsx';
import { JobDocumentsTable } from '@/modules/jobs/components/job-documents-table.tsx';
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
              <dt className="text-muted-foreground">Name</dt>
              <dd>{job.name ?? 'Untitled'}</dd>
              <dt className="text-muted-foreground">Notes</dt>
              <dd>{job.notes ?? '—'}</dd>
              <dt className="text-muted-foreground">Status</dt>
              <dd>
                <JobStatusBadge status={job.status} />
              </dd>
              <dt className="text-muted-foreground">Succeeded</dt>
              <dd>{`${String(job.succeededCount)}/${String(job.documentCount)}`}</dd>
              <dt className="text-muted-foreground">Created</dt>
              <dd>{job.createdAt}</dd>
              <dt className="text-muted-foreground">Updated</dt>
              <dd>{job.updatedAt}</dd>
            </dl>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Documents</CardTitle>
          </CardHeader>
          <CardContent>
            <JobDocumentsTable documents={job.documents} maxAttempts={job.maxAttempts} />
          </CardContent>
        </Card>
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
