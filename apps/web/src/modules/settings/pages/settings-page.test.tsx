import { screen } from '@testing-library/react';
import { expect, test } from 'vitest';
import { renderApp } from '@/test-utils.tsx';

test('settings page says settings are coming soon', () => {
  renderApp('/settings');

  expect(screen.getByRole('heading', { level: 1, name: 'Settings' })).toBeTruthy();
  expect(screen.getByText('Coming soon')).toBeTruthy();
});
