/**
 * CLI output helpers.
 *
 * The CLI is consumed by two very different callers: a human in a terminal, and
 * the Claude Code skill, which parses stdout as JSON. So stdout is reserved for
 * results and every diagnostic goes to stderr.
 */

import { isEtchError, toEtchError } from '@etch/core';

const isTty = process.stdout.isTTY === true && process.env.NO_COLOR === undefined;

const paint = (code: string) => (text: string) => (isTty ? `[${code}m${text}[0m` : text);
export const bold = paint('1');
export const dim = paint('2');
export const red = paint('31');
export const green = paint('32');
export const yellow = paint('33');
export const cyan = paint('36');

export function printJson(value: unknown): void {
  process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
}

export function note(message: string): void {
  process.stderr.write(`${message}\n`);
}

/**
 * Render a failure and pick an exit code.
 * Every error path in the CLI goes through here so the skill always gets the
 * same JSON envelope on stderr.
 */
export function fail(error: unknown, asJson: boolean): never {
  const etchError = toEtchError(error);

  if (asJson) {
    process.stderr.write(`${JSON.stringify({ ok: false, ...etchError.toJSON() }, null, 2)}\n`);
  } else {
    process.stderr.write(`${red('✗')} ${bold(etchError.code)} ${etchError.message}\n`);
    if (etchError.hint) process.stderr.write(`  ${dim('→')} ${etchError.hint}\n`);
    const details = etchError.details;
    if (Object.keys(details).length > 0) {
      process.stderr.write(`  ${dim(JSON.stringify(details))}\n`);
    }
  }

  // Distinguish "you asked for something impossible" from "the environment is
  // wrong", so scripts and the skill can retry the second class.
  const retryable = new Set(['APP_UNRESPONSIVE', 'BUSY', 'OSA_TIMEOUT', 'APP_NOT_RUNNING']);
  process.exit(isEtchError(error) && retryable.has(etchError.code) ? 3 : 1);
}
