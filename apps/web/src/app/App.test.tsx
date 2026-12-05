import { fireEvent, screen, within } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { renderApp } from '@/test-utils.tsx';

function sidebarLink(name: string) {
  const sidebar = document.querySelector<HTMLElement>('[data-slot="sidebar"]');
  if (!sidebar) throw new Error('sidebar not rendered');
  return within(sidebar).getByRole('link', { name });
}

function chatHeading() {
  return screen.getByRole('heading', { level: 1, name: 'Corgi AI' });
}

test.each(['/', '/nowhere'])('%s shows the chat page', (path) => {
  renderApp(path);

  expect(chatHeading()).toBeTruthy();
  expect(screen.getByText(/not available yet/)).toBeTruthy();
});

test('selecting Settings shows the settings page and marks it active', () => {
  renderApp('/chat');

  fireEvent.click(sidebarLink('Settings'));

  expect(screen.getByRole('heading', { level: 1, name: 'Settings' })).toBeTruthy();
  expect(sidebarLink('Settings').getAttribute('aria-current')).toBe('page');
  expect(sidebarLink('Corgi AI').getAttribute('aria-current')).toBeNull();
});

test('selecting Corgi AI shows the chat page and marks it active', () => {
  renderApp('/settings');

  fireEvent.click(sidebarLink('Corgi AI'));

  expect(chatHeading()).toBeTruthy();
  expect(sidebarLink('Corgi AI').getAttribute('aria-current')).toBe('page');
  expect(sidebarLink('Settings').getAttribute('aria-current')).toBeNull();
});

test('selecting Jobs shows the jobs list and marks it active', async () => {
  renderApp('/chat');

  fireEvent.click(sidebarLink('Jobs'));

  expect(await screen.findByRole('heading', { level: 1, name: 'Jobs' })).toBeTruthy();
  expect(sidebarLink('Jobs').getAttribute('aria-current')).toBe('page');
  expect(sidebarLink('Corgi AI').getAttribute('aria-current')).toBeNull();
});

test('selecting Corgis shows the corgis list and marks it active', async () => {
  renderApp('/chat');

  fireEvent.click(sidebarLink('Corgis'));

  expect(await screen.findByRole('heading', { level: 1, name: 'Corgis' })).toBeTruthy();
  expect(sidebarLink('Corgis').getAttribute('aria-current')).toBe('page');
  expect(sidebarLink('Corgi AI').getAttribute('aria-current')).toBeNull();
});

test('Settings sits in the sidebar footer, apart from the main items', () => {
  renderApp('/chat');

  const footer = screen
    .getByRole('link', { name: 'Settings' })
    .closest('[data-slot="sidebar-footer"]');

  expect(footer).not.toBeNull();
  expect(footer?.contains(sidebarLink('Jobs'))).toBe(false);
});

test('the sidebar toggle collapses and expands the sidebar', () => {
  const { container } = renderApp('/chat');
  const sidebar = container.querySelector('[data-slot="sidebar"]');
  const toggle = screen.getByRole('button', { name: 'Toggle Sidebar' });

  expect(sidebar?.getAttribute('data-state')).toBe('expanded');
  fireEvent.click(toggle);
  expect(sidebar?.getAttribute('data-state')).toBe('collapsed');
  fireEvent.click(toggle);
  expect(sidebar?.getAttribute('data-state')).toBe('expanded');
});

test('the breadcrumb names the current page', () => {
  renderApp('/settings');

  const breadcrumb = screen.getByRole('navigation', { name: 'breadcrumb' });

  expect(within(breadcrumb).getByText('Settings')).toBeTruthy();
});

test('a page renders inside the shell with toggle, breadcrumb, sidebar and content', () => {
  renderApp('/chat');

  const breadcrumb = screen.getByRole('navigation', { name: 'breadcrumb' });

  expect(screen.getByRole('button', { name: 'Toggle Sidebar' })).toBeTruthy();
  expect(within(breadcrumb).getByText('Corgi AI')).toBeTruthy();
  expect(sidebarLink('Corgi AI')).toBeTruthy();
  expect(chatHeading()).toBeTruthy();
});

test('the chat page makes no network request', () => {
  const fetchSpy = vi.fn();
  vi.stubGlobal('fetch', fetchSpy);

  try {
    renderApp('/chat');
    expect(chatHeading()).toBeTruthy();
    expect(fetchSpy).not.toHaveBeenCalled();
  } finally {
    vi.unstubAllGlobals();
  }
});
