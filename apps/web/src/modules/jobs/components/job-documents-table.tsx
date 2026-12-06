import type { JobDocument } from '@corgi-ai/shared';
import { Link } from 'react-router';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow
} from '@/components/ui/table.tsx';
import { JobRetryHint } from '@/modules/jobs/components/job-retry-hint.tsx';
import { JobStatusBadge } from '@/modules/jobs/components/job-status-badge.tsx';

interface JobDocumentsTableProps {
  documents: JobDocument[];
  maxAttempts: number;
}

export function JobDocumentsTable({ documents, maxAttempts }: JobDocumentsTableProps) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Filename</TableHead>
          <TableHead>Status</TableHead>
          <TableHead>Outcome</TableHead>
          <TableHead>Corgi</TableHead>
          <TableHead>Attempts</TableHead>
          <TableHead>Hint</TableHead>
          <TableHead>Reason</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {documents.map((document) => (
          <TableRow key={document.indexingJobId}>
            <TableCell>{document.filename}</TableCell>
            <TableCell>
              <JobStatusBadge status={document.status} />
            </TableCell>
            <TableCell>{document.outcome ?? '—'}</TableCell>
            <TableCell>
              {document.corgiId ? (
                <Link to={`/corgis/${document.corgiId}`} className="underline">
                  {document.corgiId}
                </Link>
              ) : (
                '—'
              )}
            </TableCell>
            <TableCell>
              <div className="flex items-center gap-2">
                {document.attempts} / {maxAttempts}
                <JobRetryHint
                  status={document.status}
                  attempts={document.attempts}
                  maxAttempts={maxAttempts}
                />
              </div>
            </TableCell>
            <TableCell>{document.hint ?? '—'}</TableCell>
            <TableCell>{document.reason ?? '—'}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
