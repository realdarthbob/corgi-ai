import {
  CorgiImages,
  type CorgiDetail,
  type CorgiDocument,
  type JobDetail
} from '@corgi-ai/shared';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { MockCorgisApi } from '@/modules/corgis/api/mock-corgis-api.ts';
import { makeCorgi } from '@/modules/corgis/test-fixtures.ts';
import { renderApp } from '@/test-utils.tsx';

afterEach(() => {
  vi.unstubAllGlobals();
});

async function openCorgi(corgi: CorgiDetail) {
  renderApp(`/corgis/${corgi.id}`, { corgisApi: new MockCorgisApi([corgi], 0) });
  await screen.findByText('Name', { selector: 'dt' });
}

function value(label: string) {
  const term = screen.getByText(label, { selector: 'dt' });
  const definition = term.nextElementSibling;
  if (!(definition instanceof HTMLElement)) throw new Error(`no value for ${label}`);
  return definition;
}

function stubImageLoading() {
  vi.stubGlobal(
    'Image',
    class extends EventTarget {
      complete = false;
      naturalWidth = 0;
      crossOrigin: string | null = null;
      set src(_value: string) {
        queueMicrotask(() => {
          this.complete = true;
          this.naturalWidth = 1;
          this.dispatchEvent(new Event('load'));
        });
      }
    }
  );
}

test('shows the profile fields', async () => {
  await openCorgi(
    makeCorgi({ name: 'Waffles', description: 'Herds the vacuum.', birthDate: '2021-03-14' })
  );

  expect(value('Name').textContent).toBe('Waffles');
  expect(value('Breed').textContent).toBe('pembroke');
  expect(value('Date of birth').textContent).toBe('2021-03-14');
  expect(value('Description').textContent).toBe('Herds the vacuum.');
  expect(value('Created').textContent).toBe('2026-11-01T10:00:00Z');
  expect(value('Updated').textContent).toBe('2026-11-01T10:05:00Z');
});

test('shows empty markers for an unset breed and date of birth', async () => {
  await openCorgi(makeCorgi({ breed: null, birthDate: null }));

  expect(value('Breed').textContent).toBe('—');
  expect(value('Date of birth').textContent).toBe('—');
});

test('shows the image with the corgi name as its accessible text', async () => {
  stubImageLoading();
  await openCorgi(makeCorgi({ name: 'Waffles', imageUrl: CorgiImages.path('corgi-1') }));

  const image = await screen.findByRole('img', { name: 'Waffles' });

  expect(image.getAttribute('src')).toBe(CorgiImages.path('corgi-1'));
});

test('shows a grey fallback and no image when there is no image URL', async () => {
  await openCorgi(makeCorgi({ name: 'Waffles', imageUrl: null }));

  expect(screen.queryByRole('img')).toBeNull();
  expect(document.querySelector('[data-slot="avatar-fallback"]')?.textContent).toBe('W');
});

test('shows a grey fallback and no image when the image fails to load', async () => {
  vi.stubGlobal(
    'Image',
    class extends EventTarget {
      complete = false;
      naturalWidth = 0;
      crossOrigin: string | null = null;
      set src(_value: string) {
        queueMicrotask(() => this.dispatchEvent(new Event('error')));
      }
    }
  );
  await openCorgi(makeCorgi({ name: 'Waffles', imageUrl: CorgiImages.path('corgi-1') }));

  await waitFor(() => {
    expect(document.querySelector('[data-slot="avatar-fallback"]')).not.toBeNull();
  });
  expect(screen.queryByRole('img')).toBeNull();
});

function rowCells(index: number) {
  const row = screen.getAllByRole('row')[index];
  if (!row) throw new Error(`no row ${String(index)}`);
  return within(row)
    .getAllByRole('cell')
    .map((cell) => cell.textContent);
}

function makeDocument(overrides: Partial<CorgiDocument> = {}): CorgiDocument {
  return {
    documentId: 'doc-1',
    filename: 'record.pdf',
    mimeType: 'application/pdf',
    title: null,
    documentKind: null,
    documentDate: null,
    submittedAt: '2026-11-01T09:59:00Z',
    ...overrides
  };
}

test('lists the documents in the order given with their details', async () => {
  await openCorgi(
    makeCorgi({
      documents: [
        makeDocument({
          documentId: 'doc-b',
          filename: 'vet-report.pdf',
          title: 'Annual check-up',
          documentKind: 'vet_record',
          documentDate: '2026-10-15'
        }),
        makeDocument({ documentId: 'doc-a', filename: 'pedigree.pdf' })
      ]
    })
  );

  expect(rowCells(1)).toEqual([
    'vet-report.pdf',
    'Annual check-up',
    'vet_record',
    '2026-10-15',
    '2026-11-01T09:59:00Z'
  ]);
  expect(rowCells(2)[0]).toBe('pedigree.pdf');
});

test('shows empty markers for a document without title, kind or date', async () => {
  await openCorgi(makeCorgi({ documents: [makeDocument()] }));

  expect(rowCells(1).slice(1, 4)).toEqual(['—', '—', '—']);
});

test('states that there are no documents', async () => {
  await openCorgi(makeCorgi({ documents: [] }));

  expect(screen.getByText('No documents.')).toBeTruthy();
  expect(screen.queryByRole('table')).toBeNull();
});

test('shows a loading state until the corgi resolves', () => {
  renderApp('/corgis/corgi-1', {
    corgisApi: { list: vi.fn(), get: vi.fn(() => new Promise<CorgiDetail>(() => undefined)) }
  });

  expect(screen.getByRole('status').textContent).toMatch(/loading/i);
  expect(screen.queryByText('Name', { selector: 'dt' })).toBeNull();
});

test('states that an unknown corgi was not found', async () => {
  renderApp('/corgis/corgi-missing', { corgisApi: new MockCorgisApi([makeCorgi()], 0) });

  await screen.findByText('Corgi not found.');

  expect(screen.queryByText('Name', { selector: 'dt' })).toBeNull();
});

test('shows a failure message without the error text when loading fails', async () => {
  renderApp('/corgis/corgi-1', {
    corgisApi: {
      list: vi.fn(),
      get: vi.fn(() => Promise.reject(new Error('postgres://secret')))
    }
  });

  const alert = await screen.findByRole('alert');

  expect(alert.textContent).not.toMatch(/secret|postgres/);
});

test("a job detail's corgi link opens that corgi's page", async () => {
  const job: JobDetail = {
    id: 'job-1',
    name: null,
    notes: null,
    status: 'succeeded',
    documentCount: 1,
    succeededCount: 1,
    maxAttempts: 3,
    createdAt: '2026-11-01T10:00:00Z',
    updatedAt: '2026-11-01T10:05:00Z',
    documents: [
      {
        documentId: 'doc-1',
        indexingJobId: 'ij-1',
        filename: 'record.pdf',
        mimeType: 'application/pdf',
        byteSize: 1024,
        hint: null,
        title: null,
        documentKind: null,
        documentDate: null,
        submittedAt: '2026-11-01T09:59:00Z',
        status: 'succeeded',
        outcome: 'accepted',
        reason: null,
        corgiId: 'corgi-1',
        attempts: 1
      }
    ]
  };
  renderApp('/jobs/job-1', {
    jobsApi: { list: vi.fn(), get: vi.fn(() => Promise.resolve(job)), create: vi.fn() },
    corgisApi: new MockCorgisApi([makeCorgi({ id: 'corgi-1', name: 'Waffles' })], 0)
  });
  await screen.findByText('Documents');

  fireEvent.click(screen.getByRole('link', { name: 'corgi-1' }));

  expect(await screen.findByRole('heading', { level: 1, name: 'Corgi corgi-1' })).toBeTruthy();
  expect(
    (await screen.findByText('Name', { selector: 'dt' })).nextElementSibling?.textContent
  ).toBe('Waffles');
  const breadcrumb = screen.getByRole('navigation', { name: 'breadcrumb' });
  expect(within(breadcrumb).getByRole('link', { name: 'Corgis' })).toBeTruthy();
});
