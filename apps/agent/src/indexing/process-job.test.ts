import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import type { BaseMessage } from '@langchain/core/messages';
import { PARSE_MAX_OUTPUT_TOKENS } from '@/constants.ts';
import { createHttpCorgiStore } from '@/indexing/store.ts';
import { processIndexingJob } from '@/indexing/process-job.ts';
import {
  claimedJob,
  fakeEmbedder,
  fakeStore,
  FakeStructuredModel,
  indexingJob,
  onePagePdf,
  structuredAnswers
} from '@/indexing/testing.ts';

const answers = structuredAnswers;

class RecordingModel extends FakeStructuredModel {
  readonly seen: BaseMessage[][] = [];
  override async _generate(
    messages: BaseMessage[],
    options: Parameters<FakeStructuredModel['_generate']>[1],
    runManager?: Parameters<FakeStructuredModel['_generate']>[2]
  ) {
    this.seen.push(messages);
    return super._generate(messages, options, runManager);
  }
}

const parsedOutput = (overrides: Record<string, unknown> = {}) => ({
  readable: true,
  markdown: '# Biscuit\n\nBiscuit is a Pembroke Welsh Corgi. Vaccinated in May.',
  title: 'Biscuit',
  documentKind: 'vet_record',
  documentDate: '2026-05-01',
  ...overrides
});

const verdict = (overrides: Record<string, unknown> = {}) => ({
  isDog: true,
  isCorgi: true,
  confidence: 0.95,
  reason: 'A corgi vet record.',
  ...overrides
});
const profile = (overrides: Record<string, unknown> = {}) => ({
  name: 'Biscuit',
  breed: null,
  birthDate: null,
  description: 'Friendly',
  ...overrides
});

const words = (count: number) => Array.from({ length: count }, (_, i) => `w${String(i)}`).join(' ');

const run = async (model: FakeStructuredModel, store = fakeStore()) => {
  const embedder = fakeEmbedder();
  const processed = await processIndexingJob(model, { store, embedder }, 'job-1');
  return { processed, store, embedder };
};

test('a Pembroke is accepted and recorded with embedded chunks', async () => {
  const { processed, store, embedder } = await run(
    answers(parsedOutput(), verdict({ breed: 'pembroke' }), profile({ breed: 'pembroke' }))
  );
  assert.ok(processed.kind === 'finished');
  assert.equal(processed.result.outcome, 'accepted');
  assert.equal(processed.result.corgiId, 'corgi-1');
  const recorded = store.recorded[0]?.result;
  assert.ok(recorded?.kind === 'accepted');
  assert.equal(recorded.corgi.breed, 'pembroke');
  assert.equal(recorded.chunks.length, embedder.calls[0]?.length);
});

test('a corgi with no breed stated is accepted with the breed empty', async () => {
  const { store } = await run(answers(parsedOutput(), verdict(), profile()));
  const recorded = store.recorded[0]?.result;
  assert.ok(recorded?.kind === 'accepted');
  assert.equal(recorded.corgi.breed, null);
});

test('a corgi crossbreed is accepted as its corgi breed', async () => {
  const { store } = await run(answers(parsedOutput(), verdict({ breed: 'cardigan' }), profile()));
  const recorded = store.recorded[0]?.result;
  assert.ok(recorded?.kind === 'accepted');
  assert.equal(recorded.corgi.breed, 'cardigan');
});

test('another breed is rejected with the reason, and nothing is embedded', async () => {
  const { processed, store, embedder } = await run(
    answers(parsedOutput(), verdict({ isCorgi: false, reason: 'This is a Labrador.' }))
  );
  assert.ok(processed.kind === 'finished');
  assert.deepEqual(processed.result, {
    indexingJobId: 'job-1',
    status: 'succeeded',
    outcome: 'rejected',
    reason: 'This is a Labrador.'
  });
  assert.deepEqual(store.recorded[0]?.result, { kind: 'rejected', reason: 'This is a Labrador.' });
  assert.equal(embedder.calls.length, 0);
});

test('a non-dog is rejected', async () => {
  const { processed } = await run(
    answers(parsedOutput(), verdict({ isDog: false, isCorgi: false, reason: 'An invoice.' }))
  );
  assert.ok(processed.kind === 'finished');
  assert.equal(processed.result.outcome, 'rejected');
});

test('a refused claim does no work', async () => {
  const store = fakeStore({ claim: { ok: false, failure: 'conflict' } });
  const { processed, embedder } = await run(answers(parsedOutput(), verdict()), store);
  assert.deepEqual(processed, { kind: 'not_claimed', indexingJobId: 'job-1', failure: 'conflict' });
  assert.equal(store.recorded.length, 0);
  assert.equal(embedder.calls.length, 0);
});

test('a classifier answer that fails validation records the job failed', async () => {
  const { processed, store } = await run(answers(parsedOutput(), { isDog: 'maybe' }));
  assert.ok(processed.kind === 'finished');
  assert.equal(processed.result.status, 'failed');
  assert.equal(store.recorded[0]?.result.kind, 'failed');
});

test('notes are given to the model and embedded with the document', async () => {
  const store = fakeStore({ claim: { ok: true, value: claimedJob({ notes: 'Owner: Sam' }) } });
  const { embedder } = await run(answers(parsedOutput(), verdict(), profile()), store);
  assert.match(embedder.calls[0]?.[0] ?? '', /Owner: Sam/);
});

const pdfJob = (overrides = {}) =>
  fakeStore({
    claim: {
      ok: true,
      value: claimedJob({
        filename: 'biscuit.pdf',
        mimeType: 'application/pdf',
        contentBase64: 'JVBERi0x',
        ...overrides
      })
    }
  });

const recordingModel = (...responses: unknown[]) =>
  new RecordingModel(responses.map((r) => JSON.stringify(r)));

test('a PDF is sent to the parser as a file block and accepted with its parsed document', async () => {
  const model = recordingModel(parsedOutput(), verdict(), profile());
  const { processed, store } = await run(model, pdfJob());
  assert.ok(processed.kind === 'finished');
  assert.equal(processed.result.outcome, 'accepted');
  assert.deepEqual(model.seen[0]?.[1]?.content, [
    { type: 'file', mimeType: 'application/pdf', data: 'JVBERi0x' }
  ]);
  const recorded = store.recorded[0]?.result;
  assert.ok(recorded?.kind === 'accepted');
  assert.equal(recorded.parsed.documentKind, 'vet_record');
  assert.equal(recorded.parsed.title, 'Biscuit');
  assert.equal(recorded.parsed.documentDate, '2026-05-01');
});

test('an image is sent to the parser as an image block and accepted', async () => {
  const model = recordingModel(parsedOutput(), verdict(), profile());
  const store = pdfJob({
    filename: 'biscuit.png',
    mimeType: 'image/png',
    contentBase64: 'iVBORw0K'
  });
  const { processed } = await run(model, store);
  assert.ok(processed.kind === 'finished');
  assert.equal(processed.result.outcome, 'accepted');
  assert.deepEqual(model.seen[0]?.[1]?.content, [
    { type: 'image', mimeType: 'image/png', data: 'iVBORw0K' }
  ]);
});

test('plain text is decoded and sent as a text block', async () => {
  const model = recordingModel(parsedOutput(), verdict(), profile());
  await run(model);
  assert.deepEqual(model.seen[0]?.[1]?.content, [
    { type: 'text', text: 'Biscuit is a Pembroke Welsh Corgi. Vaccinated in May.' }
  ]);
});

test('a document with no readable content is rejected, not failed, and nothing else runs', async () => {
  const model = recordingModel(parsedOutput({ readable: false, markdown: '' }));
  const { processed, store, embedder } = await run(model, pdfJob());
  assert.ok(processed.kind === 'finished');
  assert.deepEqual(processed.result, {
    indexingJobId: 'job-1',
    status: 'succeeded',
    outcome: 'rejected',
    reason: 'No readable content was found in the document.'
  });
  assert.equal(store.recorded[0]?.result.kind, 'rejected');
  assert.equal(model.seen.length, 1);
  assert.equal(embedder.calls.length, 0);
});

test('a parse output that fails validation records the job failed', async () => {
  const { processed, store } = await run(answers({ readable: true, markdown: 5 }), pdfJob());
  assert.ok(processed.kind === 'finished');
  assert.equal(processed.result.status, 'failed');
  assert.deepEqual(store.recorded[0]?.result, {
    kind: 'failed',
    reason: 'The document could not be read.'
  });
});

test('a truncated parse output records the job failed', async () => {
  const model = new FakeStructuredModel(['{"readable": true, "markdown": "# Bisc']);
  const { processed } = await run(model, pdfJob());
  assert.ok(processed.kind === 'finished');
  assert.equal(processed.result.status, 'failed');
});

test('an unsupported file type records the job failed without calling the model', async () => {
  const model = recordingModel(parsedOutput());
  const { processed } = await run(model, pdfJob({ mimeType: 'application/msword' }));
  assert.ok(processed.kind === 'finished');
  assert.equal(processed.result.status, 'failed');
  assert.equal(model.seen.length, 0);
});

test('the classifier receives the parsed Markdown, not the file', async () => {
  const model = recordingModel(
    parsedOutput({ markdown: '# Biscuit\n\nParsed body.' }),
    verdict(),
    profile()
  );
  await run(model, pdfJob());
  const classifierInput = model.seen[1]?.[1]?.content;
  assert.equal(classifierInput, '# Biscuit\n\nParsed body.');
  assert.doesNotMatch(JSON.stringify(model.seen[1]), /JVBERi0x/);
});

test('the claim notes, job notes and hint together, reach the classifier and extractor unchanged', async () => {
  const notes = 'Job: Owner is Sam\n\nDocument: vaccination record';
  const model = recordingModel(parsedOutput({ markdown: 'Body.' }), verdict(), profile());
  const store = fakeStore({ claim: { ok: true, value: claimedJob({ notes }) } });
  await run(model, store);
  const expected = `Notes from the user: ${notes}\n\nBody.`;
  assert.equal(model.seen[1]?.[1]?.content, expected);
  assert.equal(model.seen[2]?.[1]?.content, expected);
});

test('a result already recorded by another processor is reported, not the computed one', async () => {
  const store = fakeStore({
    record: {
      ok: true,
      value: indexingJob({
        status: 'succeeded',
        outcome: 'rejected',
        reason: 'Recorded as a Labrador.'
      })
    }
  });
  const { processed } = await run(
    answers(parsedOutput(), verdict({ breed: 'pembroke' }), profile()),
    store
  );
  assert.equal(store.recorded[0]?.result.kind, 'accepted');
  assert.ok(processed.kind === 'finished');
  assert.deepEqual(processed.result, {
    indexingJobId: 'job-1',
    status: 'succeeded',
    outcome: 'rejected',
    reason: 'Recorded as a Labrador.'
  });
  assert.equal(processed.profileName, undefined);
});

test('a stored failure is reported over a computed acceptance', async () => {
  const store = fakeStore({
    record: { ok: true, value: indexingJob({ status: 'failed', reason: 'Stored failure.' }) }
  });
  const { processed } = await run(answers(parsedOutput(), verdict(), profile()), store);
  assert.ok(processed.kind === 'finished');
  assert.deepEqual(processed.result, {
    indexingJobId: 'job-1',
    status: 'failed',
    reason: 'Stored failure.'
  });
});

const failedReason = (store: ReturnType<typeof fakeStore>) => {
  const recorded = store.recorded[0]?.result;
  assert.ok(recorded?.kind === 'failed');
  return recorded.reason;
};

const textJob = (text: string) =>
  fakeStore({
    claim: {
      ok: true,
      value: claimedJob({ contentBase64: Buffer.from(text).toString('base64') })
    }
  });

test('a text file too long for the output budget is refused without calling the model', async () => {
  const model = recordingModel(parsedOutput());
  const store = textJob(words(PARSE_MAX_OUTPUT_TOKENS + 1000));
  const { processed } = await run(model, store);
  assert.ok(processed.kind === 'finished');
  assert.equal(processed.result.status, 'failed');
  assert.equal(failedReason(store), 'The document is too long to index.');
  assert.equal(model.seen.length, 0);
});

test('a parse that stopped at the output budget fails as too long, whatever it returned', async () => {
  const truncated = '{"readable": true, "markdown": "# Bisc';
  const complete = JSON.stringify(parsedOutput());
  for (const location of ['response_metadata', 'additional_kwargs'] as const) {
    for (const response of [truncated, complete]) {
      const store = pdfJob();
      const model = new FakeStructuredModel([response], {
        stopReason: { location, value: 'max_tokens' }
      });
      const { processed } = await run(model, store);
      assert.ok(processed.kind === 'finished');
      assert.equal(failedReason(store), 'The document is too long to index.');
    }
  }
});

test('a truncated parse that did not stop at the budget is a read failure, not too long', async () => {
  const store = pdfJob();
  await run(new FakeStructuredModel(['{"readable": true, "markdown": "# Bisc']), store);
  assert.equal(failedReason(store), 'The document could not be read.');
});

test('heading-only Markdown fails with its own reason and embeds nothing', async () => {
  const { store, embedder } = await run(
    answers(parsedOutput({ markdown: '# Biscuit' }), verdict(), profile())
  );
  assert.equal(failedReason(store), 'The document has no content to index.');
  assert.equal(embedder.calls.length, 0);
});

test('an embedder failure, a malformed result and an unexpected error have distinct reasons', async () => {
  const reasons = new Set<string>();

  const embedFails = fakeStore();
  await processIndexingJob(
    answers(parsedOutput(), verdict(), profile()),
    { store: embedFails, embedder: { embed: () => Promise.reject(new Error('boom')) } },
    'job-1'
  );
  reasons.add(failedReason(embedFails));

  const malformed = fakeStore();
  await processIndexingJob(
    answers(parsedOutput(), verdict(), profile()),
    { store: malformed, embedder: { embed: (texts) => Promise.resolve(texts.map(() => [0.1])) } },
    'job-1'
  );
  reasons.add(failedReason(malformed));

  const unexpected = fakeStore({
    claim: {
      ok: true,
      value: {
        ...claimedJob(),
        get notes(): string {
          throw new Error('postgres://corgi:hunter2@db/corgi_api');
        }
      }
    }
  });
  await run(answers(parsedOutput(), verdict(), profile()), unexpected);
  reasons.add(failedReason(unexpected));

  assert.deepEqual([...reasons].sort(), [
    'The document could not be embedded.',
    'The document could not be processed.',
    'The result could not be built from the document.'
  ]);
  assert.doesNotMatch(JSON.stringify(unexpected.recorded), /hunter2/);
});

test('a failure write that returns the stored acceptance is reported as accepted', async () => {
  const store = fakeStore();
  let writes = 0;
  store.recordIndexingJobResult = (
    _jobId,
    _result
  ): ReturnType<typeof store.recordIndexingJobResult> => {
    writes++;
    return Promise.resolve(
      writes === 1
        ? { ok: false, failure: 'unavailable' }
        : {
            ok: true,
            value: indexingJob({ status: 'succeeded', outcome: 'accepted', corgiId: 'corgi-1' })
          }
    );
  };
  const { processed } = await run(answers(parsedOutput(), verdict(), profile()), store);
  assert.equal(writes, 2);
  assert.ok(processed.kind === 'finished');
  assert.equal(processed.result.outcome, 'accepted');
  assert.equal(processed.result.corgiId, 'corgi-1');
  assert.equal(processed.profileName, 'Biscuit');
});

test('a result write the store never answers completes the run as not stored', async () => {
  const claimed = claimedJob();
  const store = createHttpCorgiStore(
    'http://api.test',
    (url, init) => {
      if (url.endsWith('/claim')) return Promise.resolve(Response.json(claimed));
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          reject(new Error('aborted'));
        });
      });
    },
    20
  );
  const processed = await processIndexingJob(
    answers(parsedOutput(), verdict(), profile()),
    { store, embedder: fakeEmbedder() },
    'job-1'
  );
  assert.ok(processed.kind === 'finished');
  assert.equal(processed.result.status, 'failed');
  assert.equal(processed.result.outcome, undefined);
  assert.equal(processed.result.reason, 'The result could not be stored.');
  assert.equal(processed.profileName, undefined);
});

const redTopLeftPng = (): Buffer => {
  const canvas = createCanvas(100, 100);
  const context = canvas.getContext('2d');
  context.fillStyle = '#fff';
  context.fillRect(0, 0, 100, 100);
  context.fillStyle = '#f00';
  context.fillRect(0, 0, 50, 50);
  return canvas.toBuffer('image/png');
};

const photoJob = (mimeType: string, content: Buffer, filename: string) =>
  fakeStore({
    claim: {
      ok: true,
      value: claimedJob({ filename, mimeType, contentBase64: content.toString('base64') })
    }
  });
const pdfPhotoJob = () => photoJob('application/pdf', onePagePdf(), 'biscuit.pdf');
const pngPhotoJob = () => photoJob('image/png', redTopLeftPng(), 'biscuit.png');

const photoLocation = (page: number, box: { x: number; y: number; w: number; h: number }) => ({
  page,
  box
});
const topLeftQuarter = { x: 0, y: 0, w: 0.5, h: 0.5 };

const decodePhoto = async (photo: { contentBase64: string } | undefined) => {
  assert.ok(photo);
  const image = await loadImage(Buffer.from(photo.contentBase64, 'base64'));
  const canvas = createCanvas(image.width, image.height);
  const context = canvas.getContext('2d');
  context.drawImage(image, 0, 0);
  return { width: image.width, height: image.height, pixel: context.getImageData(5, 5, 1, 1).data };
};

const acceptedPhoto = (store: ReturnType<typeof fakeStore>) => {
  const recorded = store.recorded[0]?.result;
  assert.ok(recorded?.kind === 'accepted');
  return recorded.photo;
};

test('an accepted PDF carries the photo cut from the page the model names', async () => {
  const model = answers(
    parsedOutput({ photo: photoLocation(1, topLeftQuarter) }),
    verdict(),
    profile()
  );
  const { store } = await run(model, pdfPhotoJob());
  const photo = await decodePhoto(acceptedPhoto(store));
  assert.deepEqual([photo.width, photo.height], [200, 200]);
  assert.ok((photo.pixel[2] ?? 0) > 200 && (photo.pixel[0] ?? 255) < 60);
});

test('an accepted image carries the photo cut from the box the model gives', async () => {
  const model = answers(
    parsedOutput({ photo: photoLocation(1, topLeftQuarter) }),
    verdict(),
    profile()
  );
  const { store } = await run(model, pngPhotoJob());
  const photo = await decodePhoto(acceptedPhoto(store));
  assert.deepEqual([photo.width, photo.height], [50, 50]);
  assert.ok((photo.pixel[0] ?? 0) > 200 && (photo.pixel[2] ?? 255) < 60);
});

test('a box outside the page leaves the result without a photo', async () => {
  const outside = photoLocation(1, { x: 0.8, y: 0, w: 0.5, h: 0.5 });
  const { processed, store } = await run(
    answers(parsedOutput({ photo: outside }), verdict(), profile()),
    pdfPhotoJob()
  );
  assert.ok(processed.kind === 'finished');
  assert.equal(processed.result.outcome, 'accepted');
  assert.equal(acceptedPhoto(store), undefined);
});

test('a page the document does not have leaves the result without a photo', async () => {
  const { processed, store } = await run(
    answers(parsedOutput({ photo: photoLocation(2, topLeftQuarter) }), verdict(), profile()),
    pdfPhotoJob()
  );
  assert.ok(processed.kind === 'finished');
  assert.equal(processed.result.outcome, 'accepted');
  assert.equal(acceptedPhoto(store), undefined);
});

test('a text document carries no photo', async () => {
  const { store } = await run(
    answers(parsedOutput({ photo: photoLocation(1, topLeftQuarter) }), verdict(), profile())
  );
  assert.equal(acceptedPhoto(store), undefined);
});

test('a rejected document is not cropped', async () => {
  const { store } = await run(
    answers(
      parsedOutput({ photo: photoLocation(1, topLeftQuarter) }),
      verdict({ isCorgi: false }),
      profile()
    ),
    pngPhotoJob()
  );
  assert.equal(store.recorded[0]?.result.kind, 'rejected');
});

test('an undecodable image is accepted without a photo', async () => {
  const { processed, store } = await run(
    answers(parsedOutput({ photo: photoLocation(1, topLeftQuarter) }), verdict(), profile()),
    photoJob('image/png', Buffer.from('not an image'), 'biscuit.png')
  );
  assert.ok(processed.kind === 'finished');
  assert.equal(processed.result.outcome, 'accepted');
  assert.equal(acceptedPhoto(store), undefined);
});

test('a document the model finds no photo in is accepted without one', async () => {
  const { processed, store } = await run(
    answers(parsedOutput({ photo: null }), verdict(), profile()),
    pngPhotoJob()
  );
  assert.ok(processed.kind === 'finished');
  assert.equal(processed.result.outcome, 'accepted');
  assert.equal(acceptedPhoto(store), undefined);
});

test('an empty box leaves the result without a photo', async () => {
  const empty = photoLocation(1, { x: 0.2, y: 0.2, w: 0, h: 0.3 });
  const { processed, store } = await run(
    answers(parsedOutput({ photo: empty }), verdict(), profile()),
    pngPhotoJob()
  );
  assert.ok(processed.kind === 'finished');
  assert.equal(processed.result.outcome, 'accepted');
  assert.equal(acceptedPhoto(store), undefined);
});

test('a box whose rounded edges meet the image edge stays inside the image', async () => {
  const edge = photoLocation(1, { x: 0.105, y: 0, w: 0.895, h: 0.5 });
  const { store } = await run(
    answers(parsedOutput({ photo: edge }), verdict(), profile()),
    pngPhotoJob()
  );
  const photo = await decodePhoto(acceptedPhoto(store));
  assert.deepEqual([photo.width, photo.height], [89, 50]);
});

test('a box beyond the bottom of an image leaves the result without a photo', async () => {
  const beyond = photoLocation(1, { x: 0, y: 0.8, w: 0.5, h: 0.5 });
  const { processed, store } = await run(
    answers(parsedOutput({ photo: beyond }), verdict(), profile()),
    pngPhotoJob()
  );
  assert.ok(processed.kind === 'finished');
  assert.equal(processed.result.outcome, 'accepted');
  assert.equal(acceptedPhoto(store), undefined);
});

test('a PDF that cannot be rendered is accepted without a photo', async () => {
  const { processed, store } = await run(
    answers(parsedOutput({ photo: photoLocation(1, topLeftQuarter) }), verdict(), profile()),
    photoJob('application/pdf', Buffer.from('not a pdf'), 'biscuit.pdf')
  );
  assert.ok(processed.kind === 'finished');
  assert.equal(processed.result.outcome, 'accepted');
  assert.equal(acceptedPhoto(store), undefined);
});
