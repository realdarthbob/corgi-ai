---
name: corgi-api-route
description: Use when adding, changing or testing an HTTP endpoint on the corgi-ai Fastify API (apps/api) - new routes under /api/v1/*, their request and response schemas, or their tests. Covers the route-plugin layout, the shared Zod contract and the inject-with-fakes test pattern.
---

# Adding an API route

The API is Fastify 5 in `apps/api`, run directly through `tsx` with no build step. Routes are
one plugin per resource, mounted under `/api/v1/<resource>`. Read `corgi-conventions` first
for imports, env and dependency rules; this skill is only the route shape.

`apps/api/src/routes/health.ts` and `health.test.ts` are the reference implementation — read
them before writing a new route. **`apps/api` must never gain a `@langchain/*` dependency.**

## 1. Put the contract in `packages/shared`

Request and response shapes used by both the API and the web app are Zod schemas in
`packages/shared`, with types derived via `z.infer` — never hand-written interfaces, and never
duplicated on both sides.

```ts
// packages/shared/src/document.ts
import { z } from 'zod';

export const uploadDocumentResponseSchema = z.object({
  documentId: z.uuid(),
  status: z.enum(['accepted', 'rejected'])
});

export type UploadDocumentResponse = z.infer<typeof uploadDocumentResponseSchema>;
```

Re-export it from `packages/shared/src/index.ts` (relative import, explicit extension). Keep
the schema free of `@langchain/*` so browser code can import it.

## 2. Write the route plugin

An async Fastify plugin in `apps/api/src/routes/<name>.ts`. Its collaborators arrive through
an options interface, typed as the narrowest shape the route actually needs — that is what
lets the tests run with no database:

```ts
import type { FastifyInstance } from 'fastify';
import type { UploadDocumentResponse } from '@corgi-ai/shared';

export interface DocumentStore {
  save(bytes: Buffer, name: string): Promise<string>;
}

export interface DocumentRouteOptions {
  store: DocumentStore;
}

export async function documentRoutes(app: FastifyInstance, options: DocumentRouteOptions) {
  app.post('/', async (request, reply) => {
    const body = uploadDocumentRequestSchema.parse(request.body);
    const documentId = await options.store.save(body.bytes, body.name);
    const payload: UploadDocumentResponse = { documentId, status: 'accepted' };
    return reply.code(201).send(payload);
  });
}
```

- Validate every piece of request input with Zod. Don't trust `request.body`.
- Type the response value with the shared type before sending it, so a contract change is a
  type error here.
- On failure, log the detail server-side with `request.log.error({ err }, '...')` and return a
  generic body. Error responses must never leak a connection string, credential or stack —
  `health.ts` is the model, and `health.test.ts` asserts the absence.
- Plugins are async by contract even with no `await`; `require-await` is off for this reason.

## 3. Register it

In `apps/api/src/api.ts`, under the versioned prefix, passing its dependencies through:

```ts
await app.register(documentRoutes, { prefix: '/api/v1/documents', store: deps.store });
```

Add the new collaborator to `ApiDeps` in the same file. The real implementation is constructed
once in `apps/api/src/index.ts` and handed in there — that is the only place that reads `env`
and touches the network. Register an `onClose` hook if it holds a resource.

## 4. Test it

`node:test` + `node:assert/strict`, in `apps/api/src/routes/<name>.test.ts`:

```ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import { initApi } from '@/api.ts';

const store: DocumentStore = { save: () => Promise.resolve('doc-1') };

async function buildApp(overrides: Partial<ApiDeps> = {}) {
  const app = Fastify();
  await initApi(app, { database: reachable, store, ...overrides });
  return app;
}

test('POST /api/v1/documents accepts a document', async (t) => {
  const app = await buildApp();
  t.after(() => app.close());

  const res = await app.inject({ method: 'POST', url: '/api/v1/documents', payload });

  assert.equal(res.statusCode, 201);
  assert.deepEqual(uploadDocumentResponseSchema.parse(res.json()), {
    documentId: 'doc-1',
    status: 'accepted'
  });
});
```

- Build through `initApi` and drive with `app.inject` — never start a listener.
- Always `t.after(() => app.close())`.
- Parse the response through the shared schema, so the test fails if the route drifts from the
  contract.
- Cover the failure path with a rejecting fake, and assert the error body leaks nothing.
- No `DATABASE_URL`, no server, no network.

## 5. Document it

Add the method and path to the API table in `README.md`. If the route needs a new environment
variable, it goes in `apps/api/src/env.schema.ts` and `apps/api/.env.example` together.

Then run `npm run check`.
