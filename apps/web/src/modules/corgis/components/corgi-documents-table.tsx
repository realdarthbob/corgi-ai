import type { CorgiDocument } from '@corgi-ai/shared';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow
} from '@/components/ui/table.tsx';

export function CorgiDocumentsTable({ documents }: { documents: CorgiDocument[] }) {
  if (documents.length === 0) return <p>No documents.</p>;

  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Filename</TableHead>
          <TableHead>Title</TableHead>
          <TableHead>Kind</TableHead>
          <TableHead>Date</TableHead>
          <TableHead>Submitted</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {documents.map((document) => (
          <TableRow key={document.documentId}>
            <TableCell>{document.filename}</TableCell>
            <TableCell>{document.title ?? '—'}</TableCell>
            <TableCell>{document.documentKind ?? '—'}</TableCell>
            <TableCell>{document.documentDate ?? '—'}</TableCell>
            <TableCell>{document.submittedAt}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
