import { jobListQuerySchema } from '@corgi-ai/shared';
import { useSearchParams } from 'react-router';
import { Pager } from '@/components/pager.tsx';
import { Button } from '@/components/ui/button.tsx';
import { Paging } from '@/lib/paging.ts';
import { JobStatusFilterControl } from '@/modules/jobs/components/job-status-filter.tsx';
import { JobsTable } from '@/modules/jobs/components/jobs-table.tsx';
import { NewJobSheet } from '@/modules/jobs/components/new-job-sheet.tsx';
import { useJobList } from '@/modules/jobs/hooks/use-job-list.ts';

export function JobsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const raw: Record<string, string> = {};
  const rawPage = searchParams.get('page');
  const rawStatus = searchParams.get('status');
  if (rawPage !== null) raw.page = rawPage;
  if (rawStatus !== null) raw.status = rawStatus;
  const parsed = jobListQuerySchema.safeParse(raw);
  const query = parsed.success ? parsed.data : jobListQuerySchema.parse({});

  const { data, error, loading, reload } = useJobList(query);

  function changePage(page: number) {
    const next = new URLSearchParams(searchParams);
    next.set('page', String(page));
    setSearchParams(next);
  }

  return (
    <main className="space-y-4 p-4">
      <h1 className="text-2xl font-semibold">Jobs</h1>
      <div className="flex items-center justify-between gap-2">
        <JobStatusFilterControl
          value={query.status ?? 'all'}
          onChange={(status) => {
            const next = new URLSearchParams(searchParams);
            next.delete('page');
            if (status === 'all') next.delete('status');
            else next.set('status', status);
            setSearchParams(next);
          }}
        />
        <div className="flex gap-2">
          <NewJobSheet />
          <Button variant="outline" onClick={reload}>
            Refresh
          </Button>
        </div>
      </div>
      {loading && <p role="status">Loading jobs…</p>}
      {!loading && error !== undefined && <p role="alert">Could not load jobs.</p>}
      {data?.total === 0 && <p>No jobs found.</p>}
      {data && data.total > 0 && (
        <>
          <JobsTable jobs={data.items} />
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
