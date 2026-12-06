import type { JobDetail } from '@corgi-ai/shared';
import { fireEvent, screen, within } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { renderApp } from '@/test-utils.tsx';
import type { JobsApi } from '@/modules/jobs/api/jobs-api.ts';
import { MockJobsApi } from '@/modules/jobs/api/mock-jobs-api.ts';
import { makeDocument, makeJob } from '@/modules/jobs/test-fixtures.ts';

async function openJob(job: JobDetail) {
  renderApp(`/jobs/${job.id}`, { jobsApi: new MockJobsApi([job], 0) });
  await screen.findByRole('heading', { level: 1, name: `Job ${job.id}` });
  await screen.findByText('Documents');
}

function value(label: string) {
  const term = screen.getByText(label, { selector: 'dt' });
  const definition = term.nextElementSibling;
  if (!(definition instanceof HTMLElement)) throw new Error(`no value for ${label}`);
  return definition;
}

function documentRows() {
  return within(screen.getByRole('table')).getAllByRole('row').slice(1);
}

function rowAt(index: number) {
  const row = documentRows()[index];
  if (!row) throw new Error(`no row ${String(index)}`);
  return row;
}

function cells(row: HTMLElement) {
  return within(row).getAllByRole('cell');
}

function failedJob(attempts: number, maxAttempts = 3) {
  return makeJob({ maxAttempts, documents: [makeDocument({ status: 'failed', attempts })] });
}

test('shows the job fields with explicit markers for a missing name and notes', async () => {
  await openJob(makeJob());

  expect(value('Name').textContent).toBe('Untitled');
  expect(value('Notes').textContent).toBe('—');
  expect(value('Status').textContent).toBe('processing');
  expect(value('Succeeded').textContent).toBe('0/1');
  expect(value('Created').textContent).toBe('2026-11-01T10:00:00Z');
  expect(value('Updated').textContent).toBe('2026-11-01T10:05:00Z');
});

test('shows the name, notes and a partially completed status', async () => {
  await openJob(
    makeJob({
      name: 'Biscuit records',
      notes: 'Spring visit',
      documents: [
        makeDocument({ indexingJobId: 'ij-1', status: 'succeeded', attempts: 1 }),
        makeDocument({ indexingJobId: 'ij-2', status: 'failed', attempts: 3 })
      ]
    })
  );

  expect(value('Name').textContent).toBe('Biscuit records');
  expect(value('Notes').textContent).toBe('Spring visit');
  expect(value('Status').textContent).toBe('partially completed');
  expect(value('Succeeded').textContent).toBe('1/2');
});

test('lists the documents in submission order with their fields', async () => {
  await openJob(
    makeJob({
      documents: [
        makeDocument({
          indexingJobId: 'ij-1',
          filename: 'first.pdf',
          status: 'succeeded',
          outcome: 'rejected',
          reason: 'Not about a corgi',
          hint: 'Vet visit',
          attempts: 1
        }),
        makeDocument({ indexingJobId: 'ij-2', filename: 'second.pdf' }),
        makeDocument({ indexingJobId: 'ij-3', filename: 'third.pdf' })
      ]
    })
  );

  const rows = documentRows();

  expect(rows).toHaveLength(3);
  expect(rows.map((row) => cells(row)[0]?.textContent)).toEqual([
    'first.pdf',
    'second.pdf',
    'third.pdf'
  ]);
  const first = cells(rowAt(0));
  expect(first.map((cell) => cell.textContent)).toEqual([
    'first.pdf',
    'succeeded',
    'rejected',
    '—',
    '1 / 3',
    'Vet visit',
    'Not about a corgi'
  ]);
  const second = cells(rowAt(1));
  expect([2, 3, 5, 6].map((i) => second[i]?.textContent)).toEqual(['—', '—', '—', '—']);
});

test('links a corgi to its detail page and shows a marker when there is none', async () => {
  await openJob(
    makeJob({
      documents: [
        makeDocument({ indexingJobId: 'ij-1', status: 'succeeded', corgiId: 'corgi-biscuit' }),
        makeDocument({ indexingJobId: 'ij-2', corgiId: null })
      ]
    })
  );

  const link = within(rowAt(0)).getByRole('link', { name: 'corgi-biscuit' });

  expect(link.getAttribute('href')).toBe('/corgis/corgi-biscuit');
  expect(within(rowAt(1)).queryByRole('link')).toBeNull();
});

test('shows attempts against the maximum from the data', async () => {
  await openJob(failedJob(2, 5));

  expect(cells(rowAt(0))[4]?.textContent).toContain('2 / 5');
});

test('a failed document below the maximum will retry', async () => {
  await openJob(failedJob(2));

  expect(screen.getByText('Will retry')).toBeTruthy();
  expect(screen.queryByText('Retries exhausted')).toBeNull();
});

test.each([
  [3, 3],
  [4, 3]
])('a failed document at %i of %i attempts has exhausted its retries', async (attempts, max) => {
  await openJob(failedJob(attempts, max));

  expect(screen.getByText('Retries exhausted')).toBeTruthy();
  expect(screen.queryByText('Will retry')).toBeNull();
});

test.each(['pending', 'processing', 'succeeded'] as const)(
  'a %s document shows no retry hint',
  async (status) => {
    await openJob(makeJob({ documents: [makeDocument({ status, attempts: 1 })] }));

    expect(screen.queryByText('Will retry')).toBeNull();
    expect(screen.queryByText('Retries exhausted')).toBeNull();
  }
);

test('states that an unknown job was not found', async () => {
  renderApp('/jobs/missing', { jobsApi: new MockJobsApi([], 0) });

  await screen.findByText('Job not found.');
});

test('shows a loading state, then a failure message without the error text', async () => {
  const get = vi.fn<JobsApi['get']>().mockRejectedValue(new Error('postgres://secret'));
  renderApp('/jobs/job-1', { jobsApi: { list: vi.fn(), get, create: vi.fn() } });

  expect(screen.getByRole('status').textContent).toMatch(/loading/i);
  const alert = await screen.findByRole('alert');

  expect(alert.textContent).not.toMatch(/secret|postgres/);
});

test('the breadcrumb links Jobs back to the list, followed by the job', async () => {
  await openJob(makeJob({ id: 'job-7' }));

  const breadcrumb = screen.getByRole('navigation', { name: 'breadcrumb' });
  const link = within(breadcrumb).getByRole('link', { name: 'Jobs' });

  expect(link.getAttribute('href')).toBe('/jobs');
  expect(within(breadcrumb).getByText('job-7')).toBeTruthy();

  fireEvent.click(link);

  await screen.findByRole('heading', { level: 1, name: 'Jobs' });
});

test('selecting a job in the list opens its detail page', async () => {
  renderApp('/jobs', {
    jobsApi: new MockJobsApi([makeJob({ id: 'job-9', name: 'Biscuit records' })], 0)
  });

  const table = await screen.findByRole('table');
  fireEvent.click(within(table).getByRole('link', { name: 'Biscuit records' }));

  await screen.findByRole('heading', { level: 1, name: 'Job job-9' });
  await screen.findByText('Documents');
});

test('a seed that breaks the contract shows the failure message, not the job', async () => {
  renderApp('/jobs/job-bad', {
    jobsApi: new MockJobsApi([makeJob({ id: 'job-bad', createdAt: 'yesterday' })], 0)
  });

  await screen.findByRole('alert');

  expect(screen.queryByText('Documents')).toBeNull();
});

test('the detail reads from whichever data source is provided', async () => {
  const get = vi.fn<JobsApi['get']>().mockResolvedValue(makeJob({ id: 'job-fake' }));
  renderApp('/jobs/job-fake', { jobsApi: { list: vi.fn(), get, create: vi.fn() } });

  await screen.findByRole('heading', { level: 1, name: 'Job job-fake' });

  expect(get).toHaveBeenCalledWith('job-fake', expect.any(AbortSignal));
});
