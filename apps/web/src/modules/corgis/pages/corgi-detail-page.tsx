import type { ReactNode } from 'react';
import { useParams } from 'react-router';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card.tsx';
import { CorgiAvatar } from '@/modules/corgis/components/corgi-avatar.tsx';
import { CorgiDocumentsTable } from '@/modules/corgis/components/corgi-documents-table.tsx';
import { useCorgiDetail } from '@/modules/corgis/hooks/use-corgi-detail.ts';

export function CorgiDetailPage() {
  const { id = '' } = useParams();
  const { data: corgi, error, loading } = useCorgiDetail(id);

  let content: ReactNode;
  if (loading) {
    content = <p role="status">Loading corgi…</p>;
  } else if (error !== undefined) {
    content = <p role="alert">Could not load the corgi.</p>;
  } else if (corgi === null || corgi === undefined) {
    content = <p>Corgi not found.</p>;
  } else {
    content = (
      <div className="space-y-4">
        <Card>
          <CardHeader className="flex items-center gap-4">
            <CorgiAvatar name={corgi.name} imageUrl={corgi.imageUrl} />
            <CardTitle>{corgi.name}</CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-2">
              <dt className="text-muted-foreground">Name</dt>
              <dd>{corgi.name}</dd>
              <dt className="text-muted-foreground">Breed</dt>
              <dd>{corgi.breed ?? '—'}</dd>
              <dt className="text-muted-foreground">Date of birth</dt>
              <dd>{corgi.birthDate ?? '—'}</dd>
              <dt className="text-muted-foreground">Description</dt>
              <dd>{corgi.description}</dd>
              <dt className="text-muted-foreground">Created</dt>
              <dd>{corgi.createdAt}</dd>
              <dt className="text-muted-foreground">Updated</dt>
              <dd>{corgi.updatedAt}</dd>
            </dl>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Documents</CardTitle>
          </CardHeader>
          <CardContent>
            <CorgiDocumentsTable documents={corgi.documents} />
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <main className="space-y-4 p-4">
      <h1 className="text-2xl font-semibold">Corgi {id}</h1>
      {content}
    </main>
  );
}
