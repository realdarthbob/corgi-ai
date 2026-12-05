import type { JobDocument } from '@corgi-ai/shared';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card.tsx';

export function JobDocumentCard({ document }: { document: JobDocument }) {
  const fields: [string, string | null][] = [
    ['Filename', document.filename],
    ['MIME type', document.mimeType],
    ['Size', `${String(document.byteSize)} bytes`],
    ['Title', document.title],
    ['Kind', document.documentKind],
    ['Date', document.documentDate],
    ['Notes', document.notes],
    ['Submitted', document.submittedAt]
  ];

  return (
    <Card>
      <CardHeader>
        <CardTitle>Document</CardTitle>
      </CardHeader>
      <CardContent>
        <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-2">
          {fields.map(([label, value]) => (
            <div key={label} className="contents">
              <dt className="text-muted-foreground">{label}</dt>
              <dd>{value ?? '—'}</dd>
            </div>
          ))}
        </dl>
      </CardContent>
    </Card>
  );
}
