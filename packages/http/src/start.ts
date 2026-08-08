import { serve as honoServe } from '@hono/node-server';

import { EtchError, readConfig, resolveApiKey } from '@etch/core';

import { createApp } from './app.ts';

export const VERSION = '0.1.0';

export interface StartServerOptions {
  port?: number;
  /** Loopback only. Overriding this exposes your documents to the network. */
  host?: string;
  apiKey?: string;
}

export interface RunningServer {
  port: number;
  host: string;
  close: () => Promise<void>;
}

const LOOPBACK = new Set(['127.0.0.1', 'localhost', '::1']);

export function startServer(options: StartServerOptions = {}): Promise<RunningServer> {
  const host = options.host ?? '127.0.0.1';
  const port = options.port ?? readConfig()?.port ?? 7777;
  const apiKey = options.apiKey ?? resolveApiKey();

  if (!LOOPBACK.has(host) && process.env.ETCH_ALLOW_NON_LOOPBACK !== '1') {
    throw new EtchError('BAD_ARG', `Refusing to bind to ${host}.`, {
      hint: 'Etch has full write access to your documents and authenticates with a single static key. Keep it on loopback. Set ETCH_ALLOW_NON_LOOPBACK=1 only if you fully understand the exposure.',
    });
  }

  const app = createApp({
    apiKey,
    version: VERSION,
    // Both spellings of loopback, with and without the port, since clients vary.
    allowedHosts: [
      `127.0.0.1:${port}`,
      `localhost:${port}`,
      `[::1]:${port}`,
      '127.0.0.1',
      'localhost',
    ],
  });

  return new Promise<RunningServer>((resolve, reject) => {
    try {
      const server = honoServe({ fetch: app.fetch, hostname: host, port }, (info) => {
        resolve({
          port: info.port,
          host,
          close: () =>
            new Promise<void>((done) => {
              server.close(() => done());
            }),
        });
      });
      server.on('error', reject);
    } catch (error) {
      reject(error as Error);
    }
  });
}
