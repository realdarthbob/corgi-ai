// Task 1.1 verification (design D2). Run from the repo root:
//   node openspec/changes/multi-document-jobs/checks/shared-limits.mjs
import { pathToFileURL } from 'node:url';

const m = await import(pathToFileURL(`${process.cwd()}/packages/shared/src/index.ts`).href);
const problems = [];
const expect = (ok, message) => ok || problems.push(message);

expect(m.MAX_FILES_PER_JOB === 5, 'MAX_FILES_PER_JOB is 5');
expect(m.MAX_FILE_BYTES === 10 * 1024 * 1024, 'MAX_FILE_BYTES is 10 MiB');
expect(m.MAX_JOB_NAME_LENGTH === 200, 'MAX_JOB_NAME_LENGTH is 200');
expect(m.MAX_NOTE_LENGTH === 10_000, 'MAX_NOTE_LENGTH is 10000');
const types = [
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
  'text/plain',
  'text/markdown'
];
expect(
  Array.isArray(m.SUPPORTED_MIME_TYPES) && m.SUPPORTED_MIME_TYPES.join() === types.join(),
  'SUPPORTED_MIME_TYPES lists the seven types in order'
);
const M = m.MimeTypes;
expect(typeof M === 'function', 'MimeTypes is a class');
if (typeof M === 'function') {
  expect(M.resolve('notes.md', 'application/octet-stream') === 'text/markdown', 'octet-stream .md');
  expect(M.resolve('notes.md', '') === 'text/markdown', 'empty type .md (browser File.type)');
  expect(M.resolve('scan.JPG', '') === 'image/jpeg', 'extension is case-insensitive');
  expect(M.resolve('a.txt', 'Text/Plain; charset=utf-8') === 'text/plain', 'declared type wins');
  expect(M.isSupported('application/pdf'), 'pdf supported');
  expect(!M.isSupported('application/msword'), 'msword unsupported');
  expect(!M.isSupported(M.resolve('report.docx', 'application/octet-stream')), 'docx unsupported');
}
if (problems.length) {
  console.error('FAIL:', problems);
  process.exit(1);
}
console.log('ok: shared limits and MimeTypes');
