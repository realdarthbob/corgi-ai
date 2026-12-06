import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { renderApp } from '@/test-utils.tsx';
import type { JobsApi } from '@/modules/jobs/api/jobs-api.ts';
import { MockJobsApi } from '@/modules/jobs/api/mock-jobs-api.ts';
import { makeJob } from '@/modules/jobs/test-fixtures.ts';

function pdf(name: string, size = 100) {
  return new File([new Uint8Array(size)], name, { type: 'application/pdf' });
}

async function openForm(jobsApi: JobsApi = new MockJobsApi([], 0)) {
  renderApp('/jobs', { jobsApi });
  fireEvent.click(await screen.findByRole('button', { name: 'New job' }));
  await screen.findByRole('dialog');
}

function addFiles(...files: File[]) {
  fireEvent.change(screen.getByLabelText('Files'), { target: { files } });
}

function submitButton() {
  return screen.getByRole('button', { name: 'Create job' });
}

test('opens empty with submit disabled', async () => {
  await openForm();

  expect(screen.getByRole('textbox', { name: 'Name' }).getAttribute('value')).toBe('');
  expect(screen.getByRole('textbox', { name: 'Notes' }).textContent).toBe('');
  expect(screen.queryByRole('listitem')).toBeNull();
  expect(submitButton().hasAttribute('disabled')).toBe(true);
});

test('lists two files and keeps the typed hint of the second', async () => {
  await openForm();
  addFiles(pdf('a.pdf'), pdf('b.pdf'));

  fireEvent.change(screen.getByRole('textbox', { name: 'Hint for b.pdf' }), {
    target: { value: 'vaccines' }
  });

  expect(screen.getAllByRole('listitem')).toHaveLength(2);
  expect(screen.getByRole('textbox', { name: 'Hint for a.pdf' }).getAttribute('value')).toBe('');
  expect(screen.getByRole('textbox', { name: 'Hint for b.pdf' }).getAttribute('value')).toBe(
    'vaccines'
  );
  expect(submitButton().hasAttribute('disabled')).toBe(false);
});

test('removing a file keeps the hint of the other', async () => {
  await openForm();
  addFiles(pdf('a.pdf'), pdf('b.pdf'));
  fireEvent.change(screen.getByRole('textbox', { name: 'Hint for b.pdf' }), {
    target: { value: 'vaccines' }
  });

  fireEvent.click(screen.getByRole('button', { name: 'Remove a.pdf' }));

  expect(screen.queryByText(/a\.pdf/)).toBeNull();
  expect(screen.getByRole('textbox', { name: 'Hint for b.pdf' }).getAttribute('value')).toBe(
    'vaccines'
  );
});

test('flags an unsupported and an oversized file on their rows and disables submit', async () => {
  await openForm();
  addFiles(
    pdf('good.pdf'),
    new File(['x'], 'tool.exe', { type: 'application/x-msdownload' }),
    pdf('huge.pdf', 10 * 1024 * 1024 + 1)
  );

  const [good, bad, huge] = screen.getAllByRole('listitem').map((item) => within(item));
  expect(good?.queryByText(/Unsupported|Larger/)).toBeNull();
  expect(bad?.getByText('Unsupported file type.')).toBeTruthy();
  expect(huge?.getByText('Larger than 10 MB.')).toBeTruthy();
  expect(submitButton().hasAttribute('disabled')).toBe(true);
});

test('refuses a sixth file and states the limit', async () => {
  await openForm();
  addFiles(pdf('1.pdf'), pdf('2.pdf'), pdf('3.pdf'), pdf('4.pdf'), pdf('5.pdf'));

  addFiles(pdf('6.pdf'));

  expect(screen.getAllByRole('listitem')).toHaveLength(5);
  expect(screen.queryByText(/6\.pdf/)).toBeNull();
  expect(screen.getByRole('alert').textContent).toContain('at most 5 files');
});

test('a valid submit closes the sheet, opens the new job and lists it first as 0/N', async () => {
  await openForm();
  fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), {
    target: { value: 'Biscuit records' }
  });
  addFiles(pdf('a.pdf'), pdf('b.pdf'));
  fireEvent.click(submitButton());

  await screen.findByRole('heading', { level: 1, name: /^Job / });
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(await screen.findByText('Biscuit records')).toBeTruthy();
  const rows = within(screen.getByRole('table')).getAllByRole('row').slice(1);
  expect(rows).toHaveLength(2);
  expect(rows.every((row) => row.textContent.includes('pending'))).toBe(true);
});

test('the created job is listed first as processing with 0/N', async () => {
  const api = new MockJobsApi([], 0);
  await api.create({
    name: 'Fresh',
    notes: '',
    files: [
      { file: pdf('a.pdf'), hint: '' },
      { file: pdf('b.pdf'), hint: '' }
    ]
  });
  renderApp('/jobs', { jobsApi: api });

  const row = (await screen.findByRole('link', { name: 'Fresh' })).closest('tr');

  expect(row?.textContent).toContain('processing');
  expect(row?.textContent).toContain('0/2');
});

test('a rejected creation keeps the entered values and hides the rejection text', async () => {
  const api = new MockJobsApi([], 0);
  vi.spyOn(api, 'create').mockRejectedValue(new Error('postgres://secret'));
  await openForm(api);
  fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), { target: { value: 'Keep me' } });
  addFiles(pdf('a.pdf'));
  fireEvent.change(screen.getByRole('textbox', { name: 'Hint for a.pdf' }), {
    target: { value: 'kept hint' }
  });

  fireEvent.click(submitButton());

  const alert = await screen.findByRole('alert');
  expect(alert.textContent).not.toMatch(/secret|postgres/);
  await waitFor(() => {
    expect(submitButton().hasAttribute('disabled')).toBe(false);
  });
  expect(screen.getByRole('textbox', { name: 'Name' }).getAttribute('value')).toBe('Keep me');
  expect(screen.getByRole('textbox', { name: 'Hint for a.pdf' }).getAttribute('value')).toBe(
    'kept hint'
  );
});

test('a job created through the form keeps its entries and heads the list after returning to it', async () => {
  const seeded = makeJob({ id: 'seed-1', name: 'Old job', createdAt: '2020-01-01T00:00:00Z' });
  await openForm(new MockJobsApi([seeded], 0));
  fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), { target: { value: 'New one' } });
  fireEvent.change(screen.getByRole('textbox', { name: 'Notes' }), { target: { value: 'n1' } });
  addFiles(pdf('a.pdf'), pdf('b.pdf'));
  fireEvent.change(screen.getByRole('textbox', { name: 'Hint for b.pdf' }), {
    target: { value: 'vaccines' }
  });
  fireEvent.click(submitButton());

  await screen.findByRole('heading', { level: 1, name: /^Job / });
  expect(await screen.findByText('n1')).toBeTruthy();
  const documentRows = within(screen.getByRole('table')).getAllByRole('row').slice(1);
  expect(documentRows[1]?.textContent).toContain('vaccines');
  expect(documentRows.every((row) => row.textContent.includes('0 / 3'))).toBe(true);

  fireEvent.click(
    within(screen.getByRole('navigation', { name: 'breadcrumb' })).getByRole('link', {
      name: 'Jobs'
    })
  );

  const link = await screen.findByRole('link', { name: 'New one' });
  const rows = within(screen.getByRole('table')).getAllByRole('row').slice(1);
  expect(rows[0]).toBe(link.closest('tr'));
  expect(rows[0]?.textContent).toContain('processing');
  expect(rows[0]?.textContent).toContain('0/2');
  expect(rows).toHaveLength(2);
});

test('the mock refuses a job with an unsupported file or more than five files', async () => {
  const api = new MockJobsApi([], 0);
  const entry = (name: string) => ({ file: pdf(name), hint: '' });

  await expect(
    api.create({
      name: '',
      notes: '',
      files: [{ file: new File(['x'], 'tool.exe', { type: 'application/x-msdownload' }), hint: '' }]
    })
  ).rejects.toThrow();
  await expect(
    api.create({
      name: '',
      notes: '',
      files: ['1', '2', '3', '4', '5', '6'].map((n) => entry(`${n}.pdf`))
    })
  ).rejects.toThrow();
});
