import type { JobDetail } from '@corgi-ai/shared';
import { fireEvent, screen, within } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { renderApp } from '@/test-utils.tsx';
import type { JobsApi } from '@/modules/jobs/api/jobs-api.ts';
import { MockJobsApi } from '@/modules/jobs/api/mock-jobs-api.ts';
import { makeJob } from '@/modules/jobs/test-fixtures.ts';

async function openJob(job: JobDetail) {
  renderApp(`/jobs/${job.id}`, { jobsApi: new MockJobsApi([job], 0) });
  await screen.findByRole('heading', { level: 1, name: `Job ${job.id}` });
  await screen.findByText('Document');
}

function value(label: string) {
  const term = screen.getByText(label, { selector: 'dt' });
  const definition = term.nextElementSibling;
  if (!(definition instanceof HTMLElement)) throw new Error(`no value for ${label}`);
  return definition;
}

test('shows the job fields with empty markers for an unset outcome and reason', async () => {
  await openJob(makeJob({ status: 'processing', attempts: 1 }));

  expect(value('Status').textContent).toBe('processing');
  expect(value('Outcome').textContent).toBe('—');
  expect(value('Reason').textContent).toBe('—');
  expect(value('Created').textContent).toBe('2026-11-01T10:00:00Z');
  expect(value('Updated').textContent).toBe('2026-11-01T10:05:00Z');
});

test('shows an outcome and reason when set', async () => {
  await openJob(makeJob({ status: 'succeeded', outcome: 'rejected', reason: 'Not about a corgi' }));

  expect(value('Outcome').textContent).toBe('rejected');
  expect(value('Reason').textContent).toBe('Not about a corgi');
});

test('links the corgi to its detail page', async () => {
  await openJob(makeJob({ corgiId: 'corgi-biscuit' }));

  const link = within(value('Corgi')).getByRole('link', { name: 'corgi-biscuit' });

  expect(link.getAttribute('href')).toBe('/corgis/corgi-biscuit');
});

test('shows an empty marker instead of a link when there is no corgi', async () => {
  await openJob(makeJob({ corgiId: null }));

  expect(value('Corgi').textContent).toBe('—');
  expect(within(value('Corgi')).queryByRole('link')).toBeNull();
});

test('shows every document field', async () => {
  await openJob(
    makeJob({
      document: {
        filename: 'vet.pdf',
        mimeType: 'application/pdf',
        byteSize: 4096,
        title: 'Vet visit',
        documentKind: 'vet_record',
        documentDate: '2026-10-15',
        notes: 'Annual check-up',
        submittedAt: '2026-11-01T09:00:00Z'
      }
    })
  );

  expect(value('Filename').textContent).toBe('vet.pdf');
  expect(value('MIME type').textContent).toBe('application/pdf');
  expect(value('Size').textContent).toBe('4096 bytes');
  expect(value('Title').textContent).toBe('Vet visit');
  expect(value('Kind').textContent).toBe('vet_record');
  expect(value('Date').textContent).toBe('2026-10-15');
  expect(value('Notes').textContent).toBe('Annual check-up');
  expect(value('Submitted').textContent).toBe('2026-11-01T09:00:00Z');
});

test('shows an empty marker for each unset document field', async () => {
  await openJob(makeJob());

  for (const label of ['Title', 'Kind', 'Date', 'Notes']) {
    expect(value(label).textContent).toBe('—');
  }
});

test('shows attempts against the maximum from the data', async () => {
  await openJob(makeJob({ status: 'failed', attempts: 2, maxAttempts: 3 }));

  expect(value('Attempts').textContent).toContain('2 / 3');
});

test('a failed job below the maximum will retry', async () => {
  await openJob(makeJob({ status: 'failed', attempts: 2, maxAttempts: 3 }));

  expect(screen.getByText('Will retry')).toBeTruthy();
  expect(screen.queryByText('Retries exhausted')).toBeNull();
});

test.each([
  [3, 3],
  [4, 3]
])('a failed job at %i of %i attempts has exhausted its retries', async (attempts, maxAttempts) => {
  await openJob(makeJob({ status: 'failed', attempts, maxAttempts }));

  expect(screen.getByText('Retries exhausted')).toBeTruthy();
  expect(screen.queryByText('Will retry')).toBeNull();
});

test.each(['pending', 'processing', 'succeeded'] as const)(
  'a %s job shows no retry hint',
  async (status) => {
    await openJob(makeJob({ status, attempts: 1 }));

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
  renderApp('/jobs/job-1', { jobsApi: { list: vi.fn(), get } });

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
  renderApp('/jobs', { jobsApi: new MockJobsApi([makeJob({ id: 'job-9' })], 0) });

  const table = await screen.findByRole('table');
  fireEvent.click(within(table).getByRole('link', { name: 'job-9' }));

  await screen.findByRole('heading', { level: 1, name: 'Job job-9' });
  await screen.findByText('Document');
});

test('a seed that breaks the contract shows the failure message, not the job', async () => {
  renderApp('/jobs/job-bad', {
    jobsApi: new MockJobsApi([makeJob({ id: 'job-bad', createdAt: 'yesterday' })], 0)
  });

  await screen.findByRole('alert');

  expect(screen.queryByText('Document')).toBeNull();
});

test('the detail reads from whichever data source is provided', async () => {
  const get = vi.fn<JobsApi['get']>().mockResolvedValue(makeJob({ id: 'job-fake', corgiId: null }));
  renderApp('/jobs/job-fake', { jobsApi: { list: vi.fn(), get } });

  await screen.findByRole('heading', { level: 1, name: 'Job job-fake' });

  expect(get).toHaveBeenCalledWith('job-fake', expect.any(AbortSignal));
});
