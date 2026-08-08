/**
 * The local HTTP API.
 *
 * Structured endpoints only — one per registered operation, discovered from the
 * same registry the MCP server reads. There is deliberately no
 * natural-language endpoint: Claude Desktop and Claude Code already *are* the
 * NL layer, and adding one here would mean owning an Anthropic key, its cost,
 * and a prompt-injection surface into a tool that writes to your documents.
 *
 * What you get instead is `GET /v1/openapi.json`, generated from the same Zod
 * schemas, so n8n or any agent framework can consume Etch with no bespoke work.
 */

import { Hono } from 'hono';

import {
  describeOperation,
  enabledApps,
  executeOperation,
  getOperation,
  listOperations,
  setLogSurface,
  toEtchError,
} from '@etch/core';

import { browserGuard, requireApiKey, type GuardOptions } from './auth.ts';

export interface CreateAppOptions extends GuardOptions {
  version: string;
}

/** Map an Etch error code onto an HTTP status. */
function statusFor(code: string): 400 | 404 | 409 | 422 | 423 | 500 | 503 | 504 {
  switch (code) {
    case 'BAD_ARG':
    case 'BAD_REF':
      return 400;
    case 'STALE_DOC':
    case 'APP_NOT_INSTALLED':
      return 404;
    case 'STALE_REF':
    case 'UNSAVED_CHANGES':
      return 409;
    case 'UNSUPPORTED':
      return 422;
    case 'BUSY':
      return 423;
    case 'OSA_TIMEOUT':
      return 504;
    case 'APP_UNRESPONSIVE':
    case 'APP_NOT_RUNNING':
    case 'APP_DISABLED':
    case 'TCC_DENIED':
      return 503;
    default:
      return 500;
  }
}

export function createApp(options: CreateAppOptions): Hono {
  setLogSurface('http');
  const app = new Hono();

  // Liveness only — no auth, no data, so a supervisor can poll it.
  app.get('/healthz', (c) => c.json({ ok: true, version: options.version }));

  const v1 = new Hono();
  v1.use('*', browserGuard(options));
  v1.use('*', requireApiKey(options));

  v1.get('/ops', (c) => {
    const app = c.req.query('app');
    const ops = listOperations().filter((op) => !app || op.app === app || op.app === 'shared');
    return c.json(ops.map(describeOperation));
  });

  v1.get('/ops/:id', (c) => {
    try {
      return c.json(describeOperation(getOperation(c.req.param('id'))));
    } catch (error) {
      const etchError = toEtchError(error);
      return c.json({ ok: false, ...etchError.toJSON() }, statusFor(etchError.code));
    }
  });

  v1.post('/ops/:id', async (c) => {
    const id = c.req.param('id');

    let body: unknown = {};
    if (c.req.header('content-length') !== '0') {
      try {
        body = await c.req.json();
      } catch {
        return c.json(
          { ok: false, error: 'BAD_ARG', message: 'Request body must be a JSON object.' },
          400,
        );
      }
    }

    const started = Date.now();
    try {
      const result = await executeOperation(id, body, {
        // Abort the Apple Event when the client disconnects.
        signal: c.req.raw.signal,
      });
      return c.json({ ok: true, op: result.opId, durationMs: result.durationMs, result: result.value });
    } catch (error) {
      const etchError = toEtchError(error);
      return c.json(
        { ok: false, op: id, durationMs: Date.now() - started, ...etchError.toJSON() },
        statusFor(etchError.code),
      );
    }
  });

  v1.get('/apps', (c) => c.json({ enabled: enabledApps() }));

  v1.get('/openapi.json', (c) => c.json(buildOpenApi(options.version)));

  app.route('/v1', v1);

  app.notFound((c) =>
    c.json(
      { ok: false, error: 'NOT_FOUND', message: `No route for ${c.req.method} ${c.req.path}`, hint: 'See GET /v1/ops.' },
      404,
    ),
  );

  return app;
}

function buildOpenApi(version: string): Record<string, unknown> {
  const paths: Record<string, unknown> = {};

  for (const op of listOperations()) {
    const descriptor = describeOperation(op);
    paths[`/v1/ops/${op.id}`] = {
      post: {
        operationId: op.id,
        summary: op.title,
        description: `${op.description}\n\nFamily: ${op.family}. Effect: ${op.effect}.`,
        tags: [op.app],
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: { 'application/json': { schema: descriptor.input } },
        },
        responses: {
          '200': {
            description: 'Success',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    ok: { const: true },
                    op: { type: 'string' },
                    durationMs: { type: 'number' },
                    result: descriptor.output,
                  },
                },
              },
            },
          },
          '4XX': { description: 'Client or state error', content: { 'application/json': { schema: errorSchema() } } },
          '5XX': { description: 'App or automation failure', content: { 'application/json': { schema: errorSchema() } } },
        },
      },
    };
  }

  return {
    openapi: '3.1.0',
    info: {
      title: 'Etch',
      version,
      description:
        'Local control of Pages, Numbers and Keynote on macOS via Apple Events. Every operation either locates an exact element or modifies one that was located.',
    },
    servers: [{ url: 'http://127.0.0.1:7777' }],
    components: {
      securitySchemes: { bearerAuth: { type: 'http', scheme: 'bearer' } },
    },
    paths,
  };
}

function errorSchema(): Record<string, unknown> {
  return {
    type: 'object',
    properties: {
      ok: { const: false },
      error: { type: 'string', description: 'Machine-readable Etch error code.' },
      message: { type: 'string' },
      hint: { type: 'string' },
      aeCode: { type: 'number', description: 'Underlying Apple Event result code, when there was one.' },
    },
    required: ['ok', 'error', 'message'],
  };
}
