import type { CorgiListItem } from '@corgi-ai/shared';
import { Link } from 'react-router';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow
} from '@/components/ui/table.tsx';

export function CorgisTable({ corgis }: { corgis: CorgiListItem[] }) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Name</TableHead>
          <TableHead>Breed</TableHead>
          <TableHead>Created</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {corgis.map((corgi) => (
          <TableRow key={corgi.id}>
            <TableCell>
              <Link to={`/corgis/${corgi.id}`} className="underline">
                {corgi.name}
              </Link>
            </TableCell>
            <TableCell>{corgi.breed ?? '—'}</TableCell>
            <TableCell>{corgi.createdAt}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
