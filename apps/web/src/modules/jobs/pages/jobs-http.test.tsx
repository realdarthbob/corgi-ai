import { fireEvent, screen, waitFor } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { HttpJobsApi } from '@/modules/jobs/api/http-jobs-api.ts';
import { makeJob } from '@/modules/jobs/test-fixtures.ts';
import { renderApp } from '@/test-utils.tsx';

function json(body: unknown, status = 200) {
  return Promise.resolve(Response.json(body, { status }));
}

function fakeFetch(respond: (url: string, init?: RequestInit) => Promise<Response>) {
  return vi.fn<typeof globalThis.fetch>((input, init) =>
    respond(input instanceof Request ? input.url : input.toString(), init)
  );
}

function page(items: unknown[], query: { page: number; pageSize: number }) {
  return { items, total: items.length, ...query };
}

test('the jobs list requests page, page size and status from the API', async () => {
  const fetch = fakeFetch(() =>
    json(page([makeJob({ id: 'job-1', name: 'Biscuit records' })], { page: 2, pageSize: 20 }))
  );

  renderApp('/jobs?page=2&status=failed', { jobsApi: new HttpJobsApi(fetch) });

  await screen.findByRole('link', { name: 'Biscuit records' });
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(fetch.mock.calls[0]?.[0]).toBe('/api/v1/jobs?page=2&pageSize=20&status=failed');
});

test('the jobs list omits a status that is not set', async () => {
  const fetch = fakeFetch(() => json(page([], { page: 1, pageSize: 20 })));

  renderApp('/jobs', { jobsApi: new HttpJobsApi(fetch) });

  await screen.findByText('No jobs found.');
  expect(fetch.mock.calls[0]?.[0]).toBe('/api/v1/jobs?page=1&pageSize=20');
});

test('a job the API does not find shows not found', async () => {
  const fetch = fakeFetch(() => json({ error: 'Job not found' }, 404));

  renderApp('/jobs/job-missing', { jobsApi: new HttpJobsApi(fetch) });

  await screen.findByText('Job not found.');
  expect(fetch.mock.calls[0]?.[0]).toBe('/api/v1/jobs/job-missing');
});

test('an API error shows the failure message without its text', async () => {
  const fetch = fakeFetch(() => json({ error: 'postgres://secret' }, 500));

  renderApp('/jobs', { jobsApi: new HttpJobsApi(fetch) });

  const alert = await screen.findByRole('alert');
  expect(alert.textContent).toBe('Could not load jobs.');
});

test('a response outside the contract shows the failure message', async () => {
  const fetch = fakeFetch(() => json({ items: [{ id: 1 }], total: 'many' }));

  renderApp('/jobs', { jobsApi: new HttpJobsApi(fetch) });

  const alert = await screen.findByRole('alert');
  expect(alert.textContent).toBe('Could not load jobs.');
});

test('creating a job posts the metadata and the files in order', async () => {
  const fetch = fakeFetch((_url, init) =>
    init?.method === 'POST'
      ? json({ jobId: 'job-new', documentIds: ['doc-a', 'doc-b'] }, 201)
      : json(page([], { page: 1, pageSize: 20 }))
  );
  renderApp('/jobs', { jobsApi: new HttpJobsApi(fetch) });
  fireEvent.click(await screen.findByRole('button', { name: 'New job' }));
  await screen.findByRole('dialog');
  const first = new File(['a'], 'a.pdf', { type: 'application/pdf' });
  const second = new File(['b'], 'b.pdf', { type: 'application/pdf' });
  fireEvent.change(screen.getByLabelText('Files'), { target: { files: [first, second] } });
  fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), {
    target: { value: 'Spring visit' }
  });
  fireEvent.change(screen.getByRole('textbox', { name: 'Hint for b.pdf' }), {
    target: { value: 'vaccines' }
  });

  fireEvent.click(screen.getByRole('button', { name: 'Create job' }));

  await waitFor(() => {
    expect(fetch.mock.calls.some(([, init]) => init?.method === 'POST')).toBe(true);
  });
  const post = fetch.mock.calls.find(([, init]) => init?.method === 'POST');
  expect(post?.[0]).toBe('/api/v1/jobs');
  const body = post?.[1]?.body;
  if (!(body instanceof FormData)) throw new Error('expected a multipart body');
  const metadata = body.get('metadata');
  if (typeof metadata !== 'string') throw new Error('expected a metadata part');
  expect(JSON.parse(metadata)).toEqual({
    name: 'Spring visit',
    notes: null,
    hints: [null, 'vaccines']
  });
  expect(body.getAll('file').map((file) => (file as File).name)).toEqual(['a.pdf', 'b.pdf']);
});

async function submitNewJob(fetch: ReturnType<typeof fakeFetch>) {
  renderApp('/jobs', { jobsApi: new HttpJobsApi(fetch) });
  fireEvent.click(await screen.findByRole('button', { name: 'New job' }));
  await screen.findByRole('dialog');
  fireEvent.change(screen.getByLabelText('Files'), {
    target: { files: [new File(['a'], 'a.pdf', { type: 'application/pdf' })] }
  });
  fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), {
    target: { value: 'Keep me' }
  });
  fireEvent.change(screen.getByRole('textbox', { name: 'Hint for a.pdf' }), {
    target: { value: 'kept hint' }
  });
  fireEvent.click(screen.getByRole('button', { name: 'Create job' }));
}

test('creating a job opens the detail page of the job the API created', async () => {
  const fetch = fakeFetch((url, init) => {
    if (init?.method === 'POST') return json({ jobId: 'job-new', documentIds: ['doc-a'] }, 201);
    if (url === '/api/v1/jobs/job-new') return json(makeJob({ id: 'job-new' }));
    return json(page([], { page: 1, pageSize: 20 }));
  });

  await submitNewJob(fetch);

  await screen.findByRole('heading', { level: 1, name: /^Job / });
  expect(fetch.mock.calls.some(([url]) => url === '/api/v1/jobs/job-new')).toBe(true);
});

test('an API error on creation keeps the form input and hides the error text', async () => {
  const fetch = fakeFetch((_url, init) =>
    init?.method === 'POST'
      ? json({ error: 'postgres://secret' }, 500)
      : json(page([], { page: 1, pageSize: 20 }))
  );

  await submitNewJob(fetch);

  const alert = await screen.findByRole('alert');
  expect(alert.textContent).not.toMatch(/secret|postgres/);
  expect(screen.getByRole('textbox', { name: 'Name' }).getAttribute('value')).toBe('Keep me');
  expect(screen.getByRole('textbox', { name: 'Hint for a.pdf' }).getAttribute('value')).toBe(
    'kept hint'
  );
});

test('a creation answered with 200 instead of 201 shows the failure message', async () => {
  const fetch = fakeFetch((_url, init) =>
    init?.method === 'POST'
      ? json({ jobId: 'job-new', documentIds: ['doc-a'] }, 200)
      : json(page([], { page: 1, pageSize: 20 }))
  );

  await submitNewJob(fetch);

  await screen.findByRole('alert');
  expect(screen.queryByRole('heading', { level: 1, name: /^Job / })).toBeNull();
});

test('an unreachable API shows the failure message', async () => {
  const fetch = fakeFetch(() => Promise.reject(new TypeError('connect ECONNREFUSED 10.0.0.1')));

  renderApp('/jobs', { jobsApi: new HttpJobsApi(fetch) });

  const alert = await screen.findByRole('alert');
  expect(alert.textContent).toBe('Could not load jobs.');
});

test('a job detail response outside the contract shows the failure message', async () => {
  const fetch = fakeFetch(() => json({ id: 'job-1' }));

  renderApp('/jobs/job-1', { jobsApi: new HttpJobsApi(fetch) });

  const alert = await screen.findByRole('alert');
  expect(alert.textContent).not.toMatch(/job-1/);
});

test('leaving the jobs list cancels its outstanding request', () => {
  const fetch = fakeFetch(() => new Promise<Response>(() => undefined));

  const view = renderApp('/jobs', { jobsApi: new HttpJobsApi(fetch) });
  const signal = fetch.mock.calls[0]?.[1]?.signal;
  expect(signal?.aborted).toBe(false);
  view.unmount();

  expect(signal?.aborted).toBe(true);
});

test('leaving a job cancels its outstanding request', () => {
  const fetch = fakeFetch(() => new Promise<Response>(() => undefined));

  const view = renderApp('/jobs/job-1', { jobsApi: new HttpJobsApi(fetch) });
  const signal = fetch.mock.calls[0]?.[1]?.signal;
  expect(signal?.aborted).toBe(false);
  view.unmount();

  expect(signal?.aborted).toBe(true);
});
