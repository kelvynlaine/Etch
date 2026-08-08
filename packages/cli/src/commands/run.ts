/**
 * `etch run <operation> --json '<input>'`
 *
 * The path the Claude Code skills use. stdout is always a JSON envelope so the
 * skill can parse it without heuristics; everything else goes to stderr.
 */

import { EtchError, executeOperation } from '@etch/core';

import { printJson } from '../output.ts';

export interface RunOptions {
  opId: string;
  rawInput: string | undefined;
  pretty: boolean;
  timeoutMs?: number;
}

export async function runOp(options: RunOptions): Promise<number> {
  let input: unknown = {};
  if (options.rawInput !== undefined && options.rawInput.trim() !== '') {
    try {
      input = JSON.parse(options.rawInput);
    } catch (cause) {
      throw new EtchError('BAD_ARG', 'The --json value is not valid JSON.', {
        hint: "Quote it for the shell: --json '{\"limit\": 5}'",
        details: { received: options.rawInput.slice(0, 200) },
        cause,
      });
    }
  }

  const controller = new AbortController();
  const onSignal = () => controller.abort();
  process.once('SIGINT', onSignal);
  process.once('SIGTERM', onSignal);

  // An explicit --timeout is a ceiling on the whole call, on top of the
  // operation's own per-script deadline.
  const timer = options.timeoutMs
    ? setTimeout(() => controller.abort(), options.timeoutMs).unref?.()
    : undefined;

  try {
    const result = await executeOperation(options.opId, input, {
      signal: controller.signal,
      log: (message) => process.stderr.write(`${message}\n`),
    });
    printJson({ ok: true, op: result.opId, durationMs: result.durationMs, result: result.value });
    return 0;
  } finally {
    if (timer) clearTimeout(timer as unknown as NodeJS.Timeout);
    process.off('SIGINT', onSignal);
    process.off('SIGTERM', onSignal);
  }
}
