/**
 * `etch eval` — development-only escape hatch for running raw JXA/AppleScript
 * against the live apps.
 *
 * This exists because probing real iWork behaviour is unavoidable when building
 * on an undocumented Apple Event interface, and hand-rolling `osascript`
 * invocations loses the deadline handling and error classification.
 *
 * It is NOT registered as an operation, so it is unreachable from MCP and from
 * the HTTP API. It also refuses to run unless ETCH_DEV=1.
 */

import { readFileSync } from 'node:fs';

import { EtchError, isDevMode, runAppleScript, runJxa } from '@etch/core';

import { printJson } from '../output.ts';

export interface EvalOptions {
  lang: 'jxa' | 'applescript';
  file?: string | undefined;
  code?: string | undefined;
  args: string[];
  deadlineMs: number;
}

/** Read the script from --file, --code, or stdin. */
async function readSource(options: EvalOptions): Promise<string> {
  if (options.code) return options.code;
  if (options.file) return readFileSync(options.file, 'utf8');

  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
  const source = Buffer.concat(chunks).toString('utf8');
  if (!source.trim()) {
    throw new EtchError('BAD_ARG', 'No script supplied.', {
      hint: 'Use --file <path>, --code "<source>", or pipe the script on stdin.',
    });
  }
  return source;
}

export async function evalScript(options: EvalOptions): Promise<number> {
  if (!isDevMode()) {
    throw new EtchError('UNSUPPORTED', '`etch eval` is a development tool.', {
      hint: 'Set ETCH_DEV=1 to enable it. It is intentionally unreachable from the MCP and HTTP surfaces.',
    });
  }

  const source = await readSource(options);

  // Reuse the real runner so the probe exercises the same deadline handling and
  // error classification the operations get.
  const started = Date.now();
  const result =
    options.lang === 'jxa'
      ? await runJxa<unknown>({
          scriptId: 'inline',
          source,
          args: options.args[0] ? JSON.parse(options.args[0]) : {},
          deadlineMs: options.deadlineMs,
        })
      : await runAppleScript({
          scriptId: 'inline',
          source,
          positional: options.args,
          deadlineMs: options.deadlineMs,
        });

  printJson({
    ok: true,
    durationMs: Date.now() - started,
    logs: result.logs,
    value: result.value,
  });
  return 0;
}
