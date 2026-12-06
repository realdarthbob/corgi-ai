import { CorgiImages } from '@corgi-ai/shared';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { HttpCorgisApi } from '@/modules/corgis/api/http-corgis-api.ts';
import { makeCorgi } from '@/modules/corgis/test-fixtures.ts';
import { renderApp } from '@/test-utils.tsx';

afterEach(() => {
  vi.unstubAllGlobals();
});

function json(body: unknown, status = 200) {
  return Promise.resolve(Response.json(body, { status }));
}

function fakeFetch(respond: (url: string) => Promise<Response>) {
  return vi.fn<typeof globalThis.fetch>((input) =>
    respond(input instanceof Request ? input.url : input.toString())
  );
}

function page(items: unknown[], query = { page: 1, pageSize: 20 }) {
  return { items, total: items.length, ...query };
}

test('the corgis list requests page, page size and search text from the API', async () => {
  const fetch = fakeFetch(() => json(page([makeCorgi({ name: 'Waffles' })])));
  renderApp('/corgis', { corgisApi: new HttpCorgisApi(fetch) });
  await screen.findByRole('link', { name: 'Waffles' });

  fireEvent.change(screen.getByRole('searchbox', { name: 'Search corgis' }), {
    target: { value: 'waf' }
  });

  await waitFor(() => {
    expect(fetch.mock.calls.at(-1)?.[0]).toBe('/api/v1/corgis?page=1&pageSize=20&q=waf');
  });
});

test('the corgis list omits search text that is not set', async () => {
  const fetch = fakeFetch(() => json(page([makeCorgi({ name: 'Waffles' })])));

  renderApp('/corgis', { corgisApi: new HttpCorgisApi(fetch) });

  await screen.findByRole('link', { name: 'Waffles' });
  expect(fetch.mock.calls[0]?.[0]).toBe('/api/v1/corgis?page=1&pageSize=20');
});

test('a corgi the API does not find shows not found', async () => {
  const fetch = fakeFetch(() => json({ error: 'Corgi not found' }, 404));

  renderApp('/corgis/corgi-missing', { corgisApi: new HttpCorgisApi(fetch) });

  await screen.findByText('Corgi not found.');
  expect(fetch.mock.calls[0]?.[0]).toBe('/api/v1/corgis/corgi-missing');
});

test('an API error shows the failure message without its text', async () => {
  const fetch = fakeFetch(() => json({ error: 'postgres://secret' }, 500));

  renderApp('/corgis/corgi-1', { corgisApi: new HttpCorgisApi(fetch) });

  const alert = await screen.findByRole('alert');
  expect(alert.textContent).toBe('Could not load the corgi.');
});

test('the corgi detail shows the photo from the path the API gives', async () => {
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
  const fetch = fakeFetch(() =>
    json(makeCorgi({ id: 'corgi-1', name: 'Waffles', imageUrl: CorgiImages.path('corgi-1') }))
  );

  renderApp('/corgis/corgi-1', { corgisApi: new HttpCorgisApi(fetch) });

  const image = await screen.findByRole('img', { name: 'Waffles' });
  expect(image.getAttribute('src')).toBe('/api/v1/corgis/corgi-1/image');
});

test('a corgi response outside the contract shows the failure message', async () => {
  const fetch = fakeFetch(() => json({ id: 'corgi-1', name: 'Waffles' }));

  renderApp('/corgis/corgi-1', { corgisApi: new HttpCorgisApi(fetch) });

  const alert = await screen.findByRole('alert');
  expect(alert.textContent).toBe('Could not load the corgi.');
});

test('a corgis list response outside the contract shows the failure message', async () => {
  const fetch = fakeFetch(() => json({ items: 'none' }));

  renderApp('/corgis', { corgisApi: new HttpCorgisApi(fetch) });

  await screen.findByRole('alert');
  expect(screen.queryByRole('table')).toBeNull();
});

test('an unreachable API shows the corgi failure message', async () => {
  const fetch = fakeFetch(() => Promise.reject(new TypeError('connect ECONNREFUSED 10.0.0.1')));

  renderApp('/corgis/corgi-1', { corgisApi: new HttpCorgisApi(fetch) });

  const alert = await screen.findByRole('alert');
  expect(alert.textContent).toBe('Could not load the corgi.');
});

test('leaving a corgi cancels its outstanding request', () => {
  const fetch = vi.fn<typeof globalThis.fetch>(() => new Promise<Response>(() => undefined));

  const view = renderApp('/corgis/corgi-1', { corgisApi: new HttpCorgisApi(fetch) });
  const signal = fetch.mock.calls[0]?.[1]?.signal;
  expect(signal?.aborted).toBe(false);
  view.unmount();

  expect(signal?.aborted).toBe(true);
});

test('changing the search cancels the outstanding list request and never shows its response', async () => {
  const resolvers: ((response: Response) => void)[] = [];
  const signals: (AbortSignal | null | undefined)[] = [];
  const fetch = vi.fn<typeof globalThis.fetch>(
    (_input, init) =>
      new Promise<Response>((resolve) => {
        signals.push(init?.signal);
        resolvers.push(resolve);
      })
  );
  renderApp('/corgis', { corgisApi: new HttpCorgisApi(fetch) });
  fireEvent.change(screen.getByRole('searchbox', { name: 'Search corgis' }), {
    target: { value: 'waf' }
  });
  await waitFor(() => {
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  expect(signals[0]?.aborted).toBe(true);
  resolvers[0]?.(Response.json(page([makeCorgi({ name: 'Stale' })])));
  resolvers[1]?.(Response.json(page([makeCorgi({ name: 'Fresh' })])));

  await screen.findByRole('link', { name: 'Fresh' });
  expect(screen.queryByRole('link', { name: 'Stale' })).toBeNull();
});
