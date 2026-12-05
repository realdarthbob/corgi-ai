import type { CorgiDetail, CorgiListQuery, CorgiPageResponse } from '@corgi-ai/shared';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useNavigate } from 'react-router';
import { expect, test, vi } from 'vitest';
import { AppRoutes } from '@/app/routes.tsx';
import type { CorgisApi } from '@/modules/corgis/api/corgis-api.ts';
import { CorgisApiContext } from '@/modules/corgis/api/corgis-api-context.ts';
import { MockCorgisApi } from '@/modules/corgis/api/mock-corgis-api.ts';
import { makeCorgi } from '@/modules/corgis/test-fixtures.ts';
import { renderApp } from '@/test-utils.tsx';

function manyCorgis(count: number, overrides: Partial<CorgiDetail> = {}): CorgiDetail[] {
  return Array.from({ length: count }, (_, i) => {
    const n = String(i + 1).padStart(3, '0');
    return makeCorgi({
      id: `corgi-${n}`,
      name: `Corgi ${n}`,
      createdAt: `2026-11-01T10:${String(i).padStart(2, '0')}:00Z`,
      ...overrides
    });
  });
}

function pageOf(items: CorgiDetail[], query: CorgiListQuery): CorgiPageResponse {
  return { items, total: items.length, page: query.page, pageSize: query.pageSize };
}

function listedNames() {
  const table = screen.getByRole('table');
  return within(table)
    .getAllByRole('link')
    .map((link) => link.textContent);
}

function searchBox() {
  return screen.getByRole('searchbox', { name: 'Search corgis' });
}

function search(text: string) {
  fireEvent.change(searchBox(), { target: { value: text } });
}

function pageIndicator() {
  return screen.getByText(/^Page \d+ of \d+$/).textContent;
}

const searchSeed = [
  makeCorgi({ id: 'corgi-a', name: 'Fluffernutter', description: 'Quiet.' }),
  makeCorgi({ id: 'corgi-b', name: 'Pepper', description: 'Extra FLUFFY tail.' }),
  makeCorgi({ id: 'corgi-c', name: 'Maple', description: 'Loves walks.' }),
  makeCorgi({ id: 'corgi-d', name: 'Sale', description: '100% good dog' }),
  makeCorgi({ id: 'corgi-e', name: 'Under_score', description: 'Plain.' })
];

test('lists newest first and breaks a createdAt tie by id descending', async () => {
  const api = new MockCorgisApi(
    [
      makeCorgi({ id: 'corgi-a', name: 'A', createdAt: '2026-11-02T10:00:00Z' }),
      makeCorgi({ id: 'corgi-old', name: 'Old', createdAt: '2026-11-01T10:00:00Z' }),
      makeCorgi({ id: 'corgi-b', name: 'B', createdAt: '2026-11-02T10:00:00Z' }),
      makeCorgi({ id: 'corgi-new', name: 'New', createdAt: '2026-11-03T10:00:00Z' })
    ],
    0
  );
  renderApp('/corgis', { corgisApi: api });

  await screen.findByRole('table');

  expect(listedNames()).toEqual(['New', 'B', 'A', 'Old']);
});

test('each row shows name, breed and creation time', async () => {
  const corgi = makeCorgi({ name: 'Rowdy', breed: null, createdAt: '2026-11-01T10:00:00Z' });
  renderApp('/corgis', { corgisApi: new MockCorgisApi([corgi], 0) });

  const row = (await screen.findByRole('link', { name: 'Rowdy' })).closest('tr');

  expect(row?.textContent).toContain('—');
  expect(row?.textContent).toContain('2026-11-01T10:00:00Z');
});

test('pages with next and previous and shows the page count', async () => {
  renderApp('/corgis', { corgisApi: new MockCorgisApi(manyCorgis(25), 0) });

  await screen.findByRole('table');
  expect(pageIndicator()).toBe('Page 1 of 2');
  expect(listedNames()).toHaveLength(20);

  fireEvent.click(screen.getByRole('button', { name: 'Next' }));

  await waitFor(() => {
    expect(pageIndicator()).toBe('Page 2 of 2');
  });
  expect(listedNames()).toHaveLength(5);

  fireEvent.click(screen.getByRole('button', { name: 'Previous' }));

  await waitFor(() => {
    expect(pageIndicator()).toBe('Page 1 of 2');
  });
});

test.each([
  ['fluff', ['Pepper', 'Fluffernutter']],
  ['FLUFF', ['Pepper', 'Fluffernutter']],
  ['maple', ['Maple']],
  ['walks', ['Maple']]
])('searching "%s" lists only corgis matching name or description', async (text, names) => {
  renderApp('/corgis', { corgisApi: new MockCorgisApi(searchSeed, 0) });
  await screen.findByRole('table');

  search(text);

  await waitFor(() => {
    expect(listedNames()).toEqual(names);
  });
});

test.each([
  ['%', ['Sale']],
  ['_', ['Under_score']]
])('searching "%s" matches only that literal character', async (text, names) => {
  renderApp('/corgis', { corgisApi: new MockCorgisApi(searchSeed, 0) });
  await screen.findByRole('table');

  search(text);

  await waitFor(() => {
    expect(listedNames()).toEqual(names);
  });
});

test('rapid typing requests the list once with the final text', async () => {
  const list = vi.fn((query: CorgiListQuery) => Promise.resolve(pageOf([makeCorgi()], query)));
  const api: CorgisApi = { list, get: vi.fn() };
  renderApp('/corgis', { corgisApi: api });
  await screen.findByRole('table');

  search('b');
  search('bi');
  search('bis');
  search('bisc');

  await waitFor(() => {
    expect(list).toHaveBeenCalledTimes(2);
  });
  await new Promise((resolve) => setTimeout(resolve, 400));
  expect(list).toHaveBeenCalledTimes(2);
  expect(list.mock.calls[1]?.[0]).toEqual({ page: 1, pageSize: 20, q: 'bisc' });
});

test('keeps a trailing space typed before the debounce fires', async () => {
  const list = vi.fn((query: CorgiListQuery) => Promise.resolve(pageOf([makeCorgi()], query)));
  renderApp('/corgis', { corgisApi: { list, get: vi.fn() } });
  await screen.findByRole('table');

  search('golden ');
  await waitFor(() => {
    expect(list).toHaveBeenCalledTimes(2);
  });
  search(`${(searchBox() as HTMLInputElement).value}boy`);

  await waitFor(() => {
    expect(list).toHaveBeenCalledTimes(3);
  });
  expect((searchBox() as HTMLInputElement).value).toBe('golden boy');
  expect(list.mock.calls[2]?.[0]).toEqual({ page: 1, pageSize: 20, q: 'golden boy' });
});

test('a search returns to the first page', async () => {
  const seed = manyCorgis(25, { description: 'common' });
  renderApp('/corgis?page=2', { corgisApi: new MockCorgisApi(seed, 0) });
  await waitFor(() => {
    expect(pageIndicator()).toBe('Page 2 of 2');
  });

  search('common');

  await waitFor(() => {
    expect(pageIndicator()).toBe('Page 1 of 2');
  });
});

test('clearing the search lists every corgi again', async () => {
  renderApp('/corgis?q=maple', { corgisApi: new MockCorgisApi(searchSeed, 0) });
  await waitFor(() => {
    expect(listedNames()).toEqual(['Maple']);
  });

  search('');

  await waitFor(() => {
    expect(listedNames()).toHaveLength(5);
  });
});

test('states that no corgis match instead of an empty table', async () => {
  renderApp('/corgis', { corgisApi: new MockCorgisApi(searchSeed, 0) });
  await screen.findByRole('table');

  search('zzz');

  await screen.findByText('No corgis match.');
  expect(screen.queryByRole('table')).toBeNull();
});

test('a deep link fills the search box and lists only matches', async () => {
  const seed = [
    makeCorgi({ id: 'corgi-a', name: 'Biscuit' }),
    makeCorgi({ id: 'corgi-b', name: 'Maple', description: 'Would sell a kidney for a biscuit.' }),
    makeCorgi({ id: 'corgi-c', name: 'Pepper', description: 'Quiet.' })
  ];
  renderApp('/corgis?q=biscuit', { corgisApi: new MockCorgisApi(seed, 0) });

  await screen.findByRole('table');

  expect((searchBox() as HTMLInputElement).value).toBe('biscuit');
  expect(listedNames()).toEqual(['Maple', 'Biscuit']);
});

test.each(['/corgis?page=0', '/corgis?page=abc', '/corgis?q='])(
  '%s falls back to the unfiltered first page',
  async (path) => {
    const list = vi.fn((query: CorgiListQuery) => Promise.resolve(pageOf([makeCorgi()], query)));
    renderApp(path, { corgisApi: { list, get: vi.fn() } });

    await screen.findByRole('table');

    expect(list).toHaveBeenCalledWith({ page: 1, pageSize: 20 }, expect.any(AbortSignal));
  }
);

test('Refresh requests the same query again and shows the new data', async () => {
  const list = vi
    .fn<CorgisApi['list']>()
    .mockImplementationOnce((query) =>
      Promise.resolve(pageOf([makeCorgi({ name: 'Old Name' })], query))
    )
    .mockImplementationOnce((query) =>
      Promise.resolve(pageOf([makeCorgi({ name: 'New Name' })], query))
    );
  renderApp('/corgis?q=name&page=1', { corgisApi: { list, get: vi.fn() } });
  await screen.findByRole('link', { name: 'Old Name' });

  fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));

  await screen.findByRole('link', { name: 'New Name' });
  expect(list).toHaveBeenCalledTimes(2);
  expect(list.mock.calls[1]?.[0]).toEqual({ page: 1, pageSize: 20, q: 'name' });
});

test('does not request the list again without Refresh', async () => {
  const list = vi.fn((query: CorgiListQuery) => Promise.resolve(pageOf([makeCorgi()], query)));
  renderApp('/corgis', { corgisApi: { list, get: vi.fn() } });
  await screen.findByRole('table');

  await new Promise((resolve) => setTimeout(resolve, 400));

  expect(list).toHaveBeenCalledTimes(1);
});

test('shows a loading state until the request resolves', () => {
  const list = vi.fn(() => new Promise<CorgiPageResponse>(() => undefined));
  renderApp('/corgis', { corgisApi: { list, get: vi.fn() } });

  expect(screen.getByRole('status').textContent).toMatch(/loading/i);
  expect(screen.queryByRole('table')).toBeNull();
});

test('shows a failure message without the error text, and Refresh requests again', async () => {
  const list = vi
    .fn<CorgisApi['list']>()
    .mockRejectedValueOnce(new Error('connection string postgres://secret'))
    .mockImplementationOnce((query) => Promise.resolve(pageOf([makeCorgi()], query)));
  renderApp('/corgis', { corgisApi: { list, get: vi.fn() } });

  const alert = await screen.findByRole('alert');

  expect(alert.textContent).not.toMatch(/secret|postgres/);
  expect(screen.queryByRole('table')).toBeNull();

  fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));

  await screen.findByRole('table');
  expect(list).toHaveBeenCalledTimes(2);
});

test('discards a stale response that resolves after a newer request', async () => {
  const resolvers = new Map<string | undefined, (page: CorgiPageResponse) => void>();
  const list = vi.fn(
    (query: CorgiListQuery) =>
      new Promise<CorgiPageResponse>((resolve) => {
        resolvers.set(query.q, resolve);
      })
  );
  renderApp('/corgis', { corgisApi: { list, get: vi.fn() } });

  search('fresh');
  await waitFor(() => {
    expect(list).toHaveBeenCalledTimes(2);
  });
  resolvers.get('fresh')?.(
    pageOf([makeCorgi({ name: 'Fresh' })], { page: 1, pageSize: 20, q: 'fresh' })
  );
  await screen.findByRole('link', { name: 'Fresh' });

  resolvers.get(undefined)?.(pageOf([makeCorgi({ name: 'Stale' })], { page: 1, pageSize: 20 }));
  await new Promise((resolve) => setTimeout(resolve, 50));

  expect(screen.queryByRole('link', { name: 'Stale' })).toBeNull();
});

test('a seed that breaks the contract shows the failure message, not the data', async () => {
  const malformed = makeCorgi({ name: 'Bad', createdAt: 'yesterday' });
  renderApp('/corgis', { corgisApi: new MockCorgisApi([malformed], 0) });

  await screen.findByRole('alert');

  expect(screen.queryByText('Bad')).toBeNull();
});

test('selecting a corgi opens its detail page', async () => {
  const corgi = makeCorgi({ id: 'corgi-pick', name: 'Pick Me' });
  renderApp('/corgis', { corgisApi: new MockCorgisApi([corgi], 0) });

  fireEvent.click(await screen.findByRole('link', { name: 'Pick Me' }));

  expect(await screen.findByRole('heading', { level: 1, name: 'Corgi corgi-pick' })).toBeTruthy();
  const breadcrumb = screen.getByRole('navigation', { name: 'breadcrumb' });
  expect(within(breadcrumb).getByRole('link', { name: 'Corgis' }).getAttribute('href')).toBe(
    '/corgis'
  );
});

function BackButton() {
  const navigate = useNavigate();
  return (
    <button type="button" onClick={() => void navigate(-1)}>
      Back
    </button>
  );
}

test('going back in history restores the previous page and search', async () => {
  const seed = manyCorgis(25, { description: 'common' });
  render(
    <CorgisApiContext value={new MockCorgisApi(seed, 0)}>
      <MemoryRouter initialEntries={['/corgis']}>
        <BackButton />
        <AppRoutes />
      </MemoryRouter>
    </CorgisApiContext>
  );
  await screen.findByRole('table');

  fireEvent.click(screen.getByRole('button', { name: 'Next' }));
  await waitFor(() => {
    expect(pageIndicator()).toBe('Page 2 of 2');
  });
  search('corgi 00');
  await waitFor(() => {
    expect(pageIndicator()).toBe('Page 1 of 1');
  });

  fireEvent.click(screen.getByRole('button', { name: 'Back' }));
  await waitFor(() => {
    expect(pageIndicator()).toBe('Page 2 of 2');
  });
  expect((searchBox() as HTMLInputElement).value).toBe('');

  fireEvent.click(screen.getByRole('button', { name: 'Back' }));
  await waitFor(() => {
    expect(pageIndicator()).toBe('Page 1 of 2');
  });
});
