import { corgiListQuerySchema } from '@corgi-ai/shared';
import { useSearchParams } from 'react-router';
import { Pager } from '@/components/pager.tsx';
import { Button } from '@/components/ui/button.tsx';
import { Paging } from '@/lib/paging.ts';
import { CorgiSearch } from '@/modules/corgis/components/corgi-search.tsx';
import { CorgisTable } from '@/modules/corgis/components/corgis-table.tsx';
import { useCorgiList } from '@/modules/corgis/hooks/use-corgi-list.ts';

export function CorgisPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const raw: Record<string, string> = {};
  const rawPage = searchParams.get('page');
  const rawQ = searchParams.get('q');
  if (rawPage !== null) raw.page = rawPage;
  if (rawQ !== null) raw.q = rawQ;
  const parsed = corgiListQuerySchema.safeParse(raw);
  const query = parsed.success ? parsed.data : corgiListQuerySchema.parse({});

  const { data, error, loading, reload } = useCorgiList(query);

  function changePage(page: number) {
    const next = new URLSearchParams(searchParams);
    next.set('page', String(page));
    setSearchParams(next);
  }

  return (
    <main className="space-y-4 p-4">
      <h1 className="text-2xl font-semibold">Corgis</h1>
      <div className="flex items-center justify-between gap-2">
        <CorgiSearch
          value={query.q ?? ''}
          onSearch={(text) => {
            const next = new URLSearchParams(searchParams);
            next.delete('page');
            if (text === '') next.delete('q');
            else next.set('q', text);
            setSearchParams(next);
          }}
        />
        <Button variant="outline" onClick={reload}>
          Refresh
        </Button>
      </div>
      {loading && <p role="status">Loading corgis…</p>}
      {!loading && error !== undefined && <p role="alert">Could not load corgis.</p>}
      {data?.total === 0 && <p>No corgis match.</p>}
      {data && data.total > 0 && (
        <>
          <CorgisTable corgis={data.items} />
          <Pager
            page={data.page}
            pageCount={Paging.pageCount(data.total, data.pageSize)}
            onPageChange={changePage}
          />
        </>
      )}
    </main>
  );
}
