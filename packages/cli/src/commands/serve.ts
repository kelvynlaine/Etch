/**
 * `etch serve` — run the local HTTP API.
 */

import { CONFIG_PATH } from '@etch/core';
import { startServer } from '@etch/http';

import { bold, cyan, dim, note } from '../output.ts';

export interface ServeOptions {
  port?: number;
  host?: string;
}

export async function serve(options: ServeOptions): Promise<number> {
  const server = await startServer(options);
  const base = `http://${server.host}:${server.port}`;

  note(`${bold('etch http')} ${cyan(base)}`);
  note(`  ${dim('key')}   ${CONFIG_PATH} (or $ETCH_API_KEY)`);
  note(`  ${dim('docs')}  ${base}/v1/openapi.json`);
  note(`  ${dim('ops')}   ${base}/v1/ops`);
  note('');
  note(dim('Ctrl-C to stop.'));

  await new Promise<void>((resolve) => {
    for (const signal of ['SIGINT', 'SIGTERM'] as const) {
      process.once(signal, () => {
        void server.close().then(resolve);
      });
    }
  });

  return 0;
}
