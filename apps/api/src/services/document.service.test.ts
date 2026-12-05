import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { DocumentDao } from '@/dao/document.dao.ts';
import type { CorgiDao } from '@/dao/corgi.dao.ts';
import type { JobDao } from '@/dao/job.dao.ts';
import type { TransactionRunner } from '@/dao/transaction-runner.ts';
import { fake } from '@/fake.ts';
import { MAX_FILE_BYTES, createDocumentService } from '@/services/document.service.ts';

function setup() {
  const calls: string[] = [];
  const documents = fake<DocumentDao>({
    insert: (doc) => {
      calls.push(`document:${doc.mimeType}`);
      return Promise.resolve('doc-1');
    }
  });
  const jobs = fake<JobDao>({
    insert: (documentId) => {
      calls.push(`job:${documentId}`);
      return Promise.resolve('job-1');
    }
  });
  let transactions = 0;
  const transactionRunner: TransactionRunner = {
    run: (fn) => {
      transactions += 1;
      return fn({ documents, jobs, corgis: fake<CorgiDao>({}) });
    }
  };
  const service = createDocumentService({ transactions: transactionRunner });
  return { service, calls, transactions: () => transactions };
}

const submission = (
  overrides: Partial<Parameters<ReturnType<typeof setup>['service']['submit']>[0]> = {}
) => ({
  filename: 'vet.txt',
  declaredMimeType: 'text/plain',
  content: Buffer.from('hello'),
  notes: null,
  ...overrides
});

test('a supported file stores the document and its job in one transaction', async () => {
  const { service, calls, transactions } = setup();

  const outcome = await service.submit(submission());

  assert.deepEqual(outcome, { kind: 'submitted', ids: { documentId: 'doc-1', jobId: 'job-1' } });
  assert.deepEqual(calls, ['document:text/plain', 'job:doc-1']);
  assert.equal(transactions(), 1);
});

test('an octet-stream upload is resolved to its type by extension', async () => {
  const { service, calls } = setup();

  await service.submit(
    submission({ filename: 'plan.md', declaredMimeType: 'application/octet-stream' })
  );

  assert.deepEqual(calls[0], 'document:text/markdown');
});

test('an unsupported type is refused and neither DAO is called', async () => {
  const { service, calls, transactions } = setup();

  const outcome = await service.submit(
    submission({ filename: 'a.docx', declaredMimeType: 'application/msword' })
  );

  assert.equal(outcome.kind, 'unsupported_type');
  assert.deepEqual(calls, []);
  assert.equal(transactions(), 0);
});

test('an oversized file is refused and neither DAO is called', async () => {
  const { service, calls } = setup();

  const outcome = await service.submit(submission({ content: Buffer.alloc(MAX_FILE_BYTES + 1) }));

  assert.equal(outcome.kind, 'too_large');
  assert.deepEqual(calls, []);
});
