import type { JobDetail, JobListQuery, JobPageResponse } from '@corgi-ai/shared';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useNavigate } from 'react-router';
import { expect, test, vi } from 'vitest';
import { AppRoutes } from '@/app/routes.tsx';
import { JobsApiContext } from '@/modules/jobs/api/jobs-api-context.ts';
import { jobsSeed } from '@/modules/jobs/api/jobs-seed.ts';
import { renderApp } from '@/test-utils.tsx';
import type { JobsApi } from '@/modules/jobs/api/jobs-api.ts';
import { MockJobsApi } from '@/modules/jobs/api/mock-jobs-api.ts';
import { makeDocument, makeJob } from '@/modules/jobs/test-fixtures.ts';

function job(id = 'job-1', overrides: Partial<JobDetail> = {}): JobDetail {
  return makeJob({ id, name: id, ...overrides });
}

const failedDocuments = [makeDocument({ status: 'failed', attempts: 3 })];

function manyJobs(count: number, overrides: Partial<JobDetail> = {}): JobDetail[] {
  return Array.from({ length: count }, (_, i) => {
    const n = String(i + 1).padStart(3, '0');
    return job(`job-${n}`, {
      createdAt: `2026-11-01T10:${String(i).padStart(2, '0')}:00Z`,
      ...overrides
    });
  });
}

function pageOf(items: JobDetail[], query: JobListQuery): JobPageResponse {
  return { items, total: items.length, page: query.page, pageSize: query.pageSize };
}

function listedIds() {
  const table = screen.getByRole('table');
  return within(table)
    .getAllByRole('link')
    .map((link) => link.textContent);
}

function filter(name: string) {
  return screen.getByRole('radio', { name });
}

function pageIndicator() {
  return screen.getByText(/^Page \d+ of \d+$/).textContent;
}

test('lists newest first and breaks a createdAt tie by id descending', async () => {
  const api = new MockJobsApi(
    [
      job('job-a', { createdAt: '2026-11-02T10:00:00Z' }),
      job('job-old', { createdAt: '2026-11-01T10:00:00Z' }),
      job('job-b', { createdAt: '2026-11-02T10:00:00Z' }),
      job('job-new', { createdAt: '2026-11-03T10:00:00Z' })
    ],
    0
  );
  renderApp('/jobs', { jobsApi: api });

  await screen.findByRole('table');

  expect(listedIds()).toEqual(['job-new', 'job-b', 'job-a', 'job-old']);
});

test('pages with next and previous and shows the page count', async () => {
  renderApp('/jobs', { jobsApi: new MockJobsApi(manyJobs(25), 0) });

  await screen.findByRole('table');
  expect(pageIndicator()).toBe('Page 1 of 2');
  expect(listedIds()).toHaveLength(20);
  expect(screen.getByRole('button', { name: 'Previous' }).hasAttribute('disabled')).toBe(true);

  fireEvent.click(screen.getByRole('button', { name: 'Next' }));

  await waitFor(() => {
    expect(pageIndicator()).toBe('Page 2 of 2');
  });
  expect(listedIds()).toHaveLength(5);
  expect(screen.getByRole('button', { name: 'Previous' }).hasAttribute('disabled')).toBe(false);
  expect(screen.getByRole('button', { name: 'Next' }).hasAttribute('disabled')).toBe(true);

  fireEvent.click(screen.getByRole('button', { name: 'Previous' }));

  await waitFor(() => {
    expect(pageIndicator()).toBe('Page 1 of 2');
  });
});

const mixedSeed = [
  job('job-processing', {
    documents: [makeDocument({ status: 'pending' })],
    createdAt: '2026-11-01T10:01:00Z'
  }),
  job('job-succeeded', {
    documents: [makeDocument({ status: 'succeeded', attempts: 1 })],
    createdAt: '2026-11-01T10:02:00Z'
  }),
  job('job-partial', {
    documents: [
      makeDocument({ indexingJobId: 'ij-1', status: 'succeeded', attempts: 1 }),
      makeDocument({ indexingJobId: 'ij-2', status: 'failed', attempts: 3 })
    ],
    createdAt: '2026-11-01T10:03:00Z'
  }),
  job('job-failed', { documents: failedDocuments, createdAt: '2026-11-01T10:04:00Z' })
];

test.each([
  ['processing', 'job-processing'],
  ['succeeded', 'job-succeeded'],
  ['partially completed', 'job-partial'],
  ['failed', 'job-failed']
])('the %s filter lists only jobs of that derived status', async (label, id) => {
  renderApp('/jobs', { jobsApi: new MockJobsApi(mixedSeed, 0) });
  await screen.findByRole('table');
  expect(listedIds()).toHaveLength(4);

  fireEvent.click(filter(label));

  await waitFor(() => {
    expect(listedIds()).toEqual([id]);
  });
  expect(filter(label).getAttribute('aria-checked')).toBe('true');
});

test('a failed document with attempts left keeps its job processing, not failed', async () => {
  const retrying = job('job-retrying', {
    documents: [makeDocument({ status: 'failed', attempts: 2 })]
  });
  renderApp('/jobs?status=processing', { jobsApi: new MockJobsApi([retrying], 0) });

  await screen.findByRole('link', { name: 'job-retrying' });

  fireEvent.click(filter('failed'));

  await screen.findByText('No jobs found.');
});

test('a job without a name is listed as Untitled and opens its detail page', async () => {
  renderApp('/jobs', { jobsApi: new MockJobsApi([makeJob({ id: 'job-anon' })], 0) });

  fireEvent.click(await screen.findByRole('link', { name: 'Untitled' }));

  await screen.findByRole('heading', { level: 1, name: 'Job job-anon' });
});

test('selecting all lists every status again', async () => {
  renderApp('/jobs?status=failed', { jobsApi: new MockJobsApi(mixedSeed, 0) });
  await waitFor(() => {
    expect(listedIds()).toEqual(['job-failed']);
  });

  fireEvent.click(filter('all'));

  await waitFor(() => {
    expect(listedIds()).toHaveLength(4);
  });
});

test('the total page count reflects only the filtered jobs', async () => {
  const seed = [...manyJobs(25), job('job-failed', { documents: failedDocuments })];
  renderApp('/jobs', { jobsApi: new MockJobsApi(seed, 0) });
  await screen.findByRole('table');
  expect(pageIndicator()).toBe('Page 1 of 2');

  fireEvent.click(filter('failed'));

  await waitFor(() => {
    expect(pageIndicator()).toBe('Page 1 of 1');
  });
});

test('changing the filter returns to the first page', async () => {
  const seed = [...manyJobs(25), job('job-failed', { documents: failedDocuments })];
  renderApp('/jobs?status=processing&page=2', { jobsApi: new MockJobsApi(seed, 0) });
  await waitFor(() => {
    expect(pageIndicator()).toBe('Page 2 of 2');
  });

  fireEvent.click(filter('failed'));

  await waitFor(() => {
    expect(pageIndicator()).toBe('Page 1 of 1');
  });
  expect(listedIds()).toEqual(['job-failed']);
});

test('a deep link opens the second page of failed jobs with the filter selected', async () => {
  const seed = [...manyJobs(25, { documents: failedDocuments }), job('job-pending')];
  renderApp('/jobs?status=failed&page=2', { jobsApi: new MockJobsApi(seed, 0) });

  await screen.findByRole('table');

  expect(pageIndicator()).toBe('Page 2 of 2');
  expect(listedIds()).toHaveLength(5);
  expect(filter('failed').getAttribute('aria-checked')).toBe('true');
});

test.each(['/jobs?page=0', '/jobs?page=abc', '/jobs?status=bogus', '/jobs?status=failed&page=-1'])(
  '%s falls back to the unfiltered first page',
  async (path) => {
    const list = vi.fn((query: JobListQuery) => Promise.resolve(pageOf([job()], query)));
    const api: JobsApi = { list, get: vi.fn(), create: vi.fn() };
    renderApp(path, { jobsApi: api });

    await screen.findByRole('table');

    expect(list).toHaveBeenCalledWith({ page: 1, pageSize: 20 }, expect.any(AbortSignal));
    expect(filter('all').getAttribute('aria-checked')).toBe('true');
  }
);

test('Refresh requests the same query again and shows the new data', async () => {
  const list = vi
    .fn<JobsApi['list']>()
    .mockImplementationOnce((query) => Promise.resolve(pageOf([job('job-old')], query)))
    .mockImplementationOnce((query) => Promise.resolve(pageOf([job('job-new')], query)));
  renderApp('/jobs?status=failed&page=1', { jobsApi: { list, get: vi.fn(), create: vi.fn() } });
  await screen.findByRole('link', { name: 'job-old' });

  fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));

  await screen.findByRole('link', { name: 'job-new' });
  expect(list).toHaveBeenCalledTimes(2);
  expect(list.mock.calls[1]?.[0]).toEqual(list.mock.calls[0]?.[0]);
  expect(list.mock.calls[1]?.[0]).toEqual({ page: 1, pageSize: 20, status: 'failed' });
});

test('does not request the list again without Refresh', async () => {
  const list = vi.fn((query: JobListQuery) => Promise.resolve(pageOf([job()], query)));
  renderApp('/jobs', { jobsApi: { list, get: vi.fn(), create: vi.fn() } });
  await screen.findByRole('table');

  await new Promise((resolve) => setTimeout(resolve, 100));

  expect(list).toHaveBeenCalledTimes(1);
});

test('shows a loading state until the request resolves', async () => {
  const list = vi.fn(() => new Promise<JobPageResponse>(() => undefined));
  renderApp('/jobs', { jobsApi: { list, get: vi.fn(), create: vi.fn() } });

  expect(screen.getByRole('status').textContent).toMatch(/loading/i);
  expect(screen.queryByRole('table')).toBeNull();
});

test('shows a failure message without the error text, and Refresh requests again', async () => {
  const list = vi
    .fn<JobsApi['list']>()
    .mockRejectedValueOnce(new Error('connection string postgres://secret'))
    .mockImplementationOnce((query) => Promise.resolve(pageOf([job()], query)));
  renderApp('/jobs', { jobsApi: { list, get: vi.fn(), create: vi.fn() } });

  const alert = await screen.findByRole('alert');

  expect(alert.textContent).not.toMatch(/secret|postgres/);
  expect(screen.queryByRole('table')).toBeNull();

  fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));

  await screen.findByRole('table');
  expect(list).toHaveBeenCalledTimes(2);
});

test('discards a stale response that resolves after a newer request', async () => {
  const resolvers = new Map<string | undefined, (page: JobPageResponse) => void>();
  const list = vi.fn(
    (query: JobListQuery) =>
      new Promise<JobPageResponse>((resolve) => {
        resolvers.set(query.status, resolve);
      })
  );
  renderApp('/jobs', { jobsApi: { list, get: vi.fn(), create: vi.fn() } });

  fireEvent.click(filter('failed'));
  await waitFor(() => {
    expect(list).toHaveBeenCalledTimes(2);
  });
  const failedQuery: JobListQuery = { page: 1, pageSize: 20, status: 'failed' };
  resolvers.get('failed')?.(pageOf([job('job-failed')], failedQuery));
  await screen.findByRole('link', { name: 'job-failed' });

  resolvers.get(undefined)?.(pageOf([job('job-stale')], { page: 1, pageSize: 20 }));
  await new Promise((resolve) => setTimeout(resolve, 50));

  expect(screen.queryByRole('link', { name: 'job-stale' })).toBeNull();
  expect(screen.getByRole('link', { name: 'job-failed' })).toBeTruthy();
});

test('states that there are no jobs instead of an empty table', async () => {
  renderApp('/jobs', { jobsApi: new MockJobsApi([], 0) });

  await screen.findByText('No jobs found.');

  expect(screen.queryByRole('table')).toBeNull();
});

test('a seed that breaks the contract shows the failure message, not the data', async () => {
  const malformed = job('job-bad', { createdAt: 'yesterday' });
  renderApp('/jobs', { jobsApi: new MockJobsApi([malformed], 0) });

  await screen.findByRole('alert');

  expect(screen.queryByText('job-bad')).toBeNull();
});

function BackButton() {
  const navigate = useNavigate();
  return (
    <button type="button" onClick={() => void navigate(-1)}>
      Back
    </button>
  );
}

test('going back in history restores the previous page and filter', async () => {
  const seed = manyJobs(25, { documents: failedDocuments });
  render(
    <JobsApiContext value={new MockJobsApi(seed, 0)}>
      <MemoryRouter initialEntries={['/jobs']}>
        <BackButton />
        <AppRoutes />
      </MemoryRouter>
    </JobsApiContext>
  );
  await screen.findByRole('table');

  fireEvent.click(filter('failed'));
  await waitFor(() => {
    expect(filter('failed').getAttribute('aria-checked')).toBe('true');
  });
  fireEvent.click(await screen.findByRole('button', { name: 'Next' }));
  await waitFor(() => {
    expect(pageIndicator()).toBe('Page 2 of 2');
  });

  fireEvent.click(screen.getByRole('button', { name: 'Back' }));
  await waitFor(() => {
    expect(pageIndicator()).toBe('Page 1 of 2');
  });
  expect(filter('failed').getAttribute('aria-checked')).toBe('true');

  fireEvent.click(screen.getByRole('button', { name: 'Back' }));
  await waitFor(() => {
    expect(filter('all').getAttribute('aria-checked')).toBe('true');
  });
});

test('each row shows name, status, succeeded out of total and creation time', async () => {
  const biscuit = job('job-row', {
    name: 'Biscuit records',
    createdAt: '2026-11-01T10:00:00Z',
    documents: [
      makeDocument({ indexingJobId: 'ij-1', status: 'succeeded', attempts: 1 }),
      makeDocument({ indexingJobId: 'ij-2', status: 'succeeded', attempts: 1 }),
      makeDocument({ indexingJobId: 'ij-3', status: 'pending' })
    ]
  });
  renderApp('/jobs', { jobsApi: new MockJobsApi([biscuit], 0) });

  const row = (await screen.findByRole('link', { name: 'Biscuit records' })).closest('tr');

  expect(row?.textContent).toContain('processing');
  expect(row?.textContent).toContain('2/3');
  expect(row?.textContent).toContain('2026-11-01T10:00:00Z');
});

const derivedCases = [
  [
    'succeeded',
    [makeDocument({ status: 'succeeded', outcome: 'rejected', attempts: 1 })],
    'succeeded'
  ],
  ['succeeded', [makeDocument({ status: 'succeeded', attempts: 1 })], 'succeeded'],
  ['processing', [makeDocument({ status: 'failed', attempts: 1 })], 'processing'],
  [
    'processing',
    [
      makeDocument({ indexingJobId: 'ij-1', status: 'failed', attempts: 3 }),
      makeDocument({ indexingJobId: 'ij-2', status: 'processing', attempts: 1 })
    ],
    'processing'
  ],
  [
    'processing',
    [
      makeDocument({ indexingJobId: 'ij-1', status: 'succeeded', attempts: 1 }),
      makeDocument({ indexingJobId: 'ij-2', status: 'failed', attempts: 1 })
    ],
    'processing'
  ],
  ['failed', [makeDocument({ status: 'failed', attempts: 3 })], 'failed'],
  [
    'partially completed',
    [
      makeDocument({
        indexingJobId: 'ij-1',
        status: 'succeeded',
        outcome: 'rejected',
        attempts: 1
      }),
      makeDocument({ indexingJobId: 'ij-2', status: 'failed', attempts: 3 })
    ],
    'partially completed'
  ]
] as const;

test.each(derivedCases)(
  'MockJobsApi derives %s from the documents, ignoring the stored status',
  async (_label, documents, expected) => {
    const stale = makeJob({
      id: 'job-derived',
      name: 'job-derived',
      status: expected === 'succeeded' ? 'failed' : 'succeeded',
      documents: [...documents]
    });
    renderApp('/jobs', { jobsApi: new MockJobsApi([stale], 0) });

    const row = (await screen.findByRole('link', { name: 'job-derived' })).closest('tr');

    expect(row?.textContent).toContain(expected);
    expect(row?.textContent).not.toContain(expected === 'succeeded' ? 'failed' : 'succeeded');
  }
);

test('the list shows the bundled sample data with no network request', async () => {
  const fetchSpy = vi.spyOn(globalThis, 'fetch');
  renderApp('/jobs', { jobsApi: new MockJobsApi(jobsSeed, 0) });

  await screen.findByRole('table');

  expect(listedIds().length).toBeGreaterThan(0);
  expect(fetchSpy).not.toHaveBeenCalled();
  fetchSpy.mockRestore();
});

test('the list reads from whichever data source is provided', async () => {
  const list = vi.fn((query: JobListQuery) =>
    Promise.resolve(pageOf([job('job-from-fake')], query))
  );
  renderApp('/jobs', { jobsApi: { list, get: vi.fn(), create: vi.fn() } });

  await screen.findByRole('link', { name: 'job-from-fake' });

  expect(list).toHaveBeenCalledTimes(1);
});
