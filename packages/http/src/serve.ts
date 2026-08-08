#!/usr/bin/env node
/** Standalone entry point, so the HTTP API can run without the CLI. */

import { startServer } from './start.ts';

const port = process.env.ETCH_PORT ? Number.parseInt(process.env.ETCH_PORT, 10) : undefined;

const server = await startServer({ ...(port ? { port } : {}) });
process.stderr.write(`etch http listening on http://${server.host}:${server.port}\n`);

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    void server.close().then(() => process.exit(0));
  });
}
