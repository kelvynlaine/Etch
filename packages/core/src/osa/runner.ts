/**
 * The two runners.
 *
 * JXA is the default. Not for input safety — AppleScript's `on run argv` passes
 * data just as safely — but for OUTPUT: JXA gives us JSON.stringify, whereas an
 * AppleScript script would have to hand-roll JSON, and the first Pages paragraph
 * containing a quote or a newline would produce malformed output. That is the
 * exact class of escaping bug the design is trying to avoid.
 *
 * AppleScript is used for `export` and `print` only. Those are the sole
 * operations that can exceed the 120-second Apple Event ceiling, and JXA cannot
 * raise it (`Application(...).timeout = n` throws — verified on this machine).
 * AppleScript's `with timeout of N seconds` can. Their output is a path or a
 * boolean, so AppleScript's weakness never bites.
 */

import { EtchError, classifyOsaFailure, type EtchErrorCode } from '../errors.ts';
import { loadAppleScript, loadJxa, loadPreamble } from './loader.ts';
import { spawnOsa } from './process.ts';

export type OsaLang = 'jxa' | 'applescript';

export interface RunOsaOptions {
  /** Path under scripts/ without extension, e.g. "keynote/outline". */
  scriptId: string;
  /**
   * Script source, bypassing the loader. Only `etch eval` uses this — it is how
   * the dev escape hatch reuses the deadline and error-classification machinery
   * instead of hand-rolling an osascript call.
   */
  source?: string | undefined;
  /** Payload handed to the script. Serialised to a single argv slot for JXA. */
  args?: unknown;
  /** Positional string arguments, for AppleScript scripts. */
  positional?: readonly string[];
  deadlineMs: number;
  signal?: AbortSignal | undefined;
  /** Only used to enrich error messages. */
  app?: string | undefined;
}

export interface OsaResult<T> {
  value: T;
  /** stderr lines — JXA `console.log` output and any app chatter. */
  logs: string[];
  durationMs: number;
}

/** Errors raised inside a script via `etchFail()` arrive as `ETCH:<CODE>:<message>`. */
const ETCH_MARKER = /ETCH:([A-Z_]+):([^\n]*)/;

const SCRIPT_CODES = new Set<EtchErrorCode>([
  'STALE_REF',
  'STALE_DOC',
  'BAD_REF',
  'BAD_ARG',
  'APP_NOT_RUNNING',
  'APP_UNRESPONSIVE',
  'TCC_DENIED',
  'SCRIPT_ERROR',
  'FS_ERROR',
  'UNSAVED_CHANGES',
  'UNSUPPORTED',
  'INTERNAL',
]);

function extractScriptError(stderr: string, scriptId: string): EtchError | null {
  const match = ETCH_MARKER.exec(stderr);
  if (!match?.[1]) return null;

  const code = match[1] as EtchErrorCode;
  // osascript re-wraps a thrown Error and tacks its own " (-2700)" on the end.
  // That is noise here — the code is ours, carried in the marker — and it also
  // sits between the details blob and the end of the line, so it has to come
  // off before the JSON can be parsed.
  let message = (match[2] ?? '').trim().replace(/\s*\(-\d+\)\s*$/, '');
  let details: Record<string, unknown> = { scriptId };

  // etchFail() appends a JSON details blob after the message.
  const jsonStart = message.indexOf(' {');
  if (jsonStart > 0) {
    try {
      details = { ...details, ...(JSON.parse(message.slice(jsonStart + 1)) as Record<string, unknown>) };
      message = message.slice(0, jsonStart).trim();
    } catch {
      /* the message just happened to contain " {" — keep it whole */
    }
  }

  return new EtchError(SCRIPT_CODES.has(code) ? code : 'SCRIPT_ERROR', message, { details });
}

function splitLogs(stderr: string): string[] {
  return stderr
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith('ETCH:'));
}

async function run<T>(lang: OsaLang, options: RunOsaOptions): Promise<OsaResult<T>> {
  const { scriptId, deadlineMs, signal, app } = options;
  const javascript = lang === 'jxa';

  const source = options.source
    ? javascript
      ? `${loadPreamble()}\n// ---- inline ----\n${options.source}\n`
      : options.source
    : javascript
      ? loadJxa(scriptId)
      : loadAppleScript(scriptId);
  const args = javascript
    ? [JSON.stringify(options.args ?? {})]
    : (options.positional ?? []).map((v) => String(v));

  const result = await spawnOsa({ source, javascript, args, deadlineMs, signal });

  if (result.aborted) {
    throw new EtchError('USER_CANCELLED', `Operation cancelled (${scriptId}).`, {
      details: { scriptId, durationMs: result.durationMs },
    });
  }

  if (result.killed) {
    throw new EtchError(
      'OSA_TIMEOUT',
      `${app ?? 'The app'} did not respond within ${deadlineMs}ms and the automation process was killed.`,
      {
        hint: 'A modal dialog in the app (open/save panel, password prompt, alert) blocks every Apple Event. Dismiss it and retry. Run `etch doctor` to check.',
        details: { scriptId, deadlineMs, durationMs: result.durationMs },
      },
    );
  }

  if (result.exitCode !== 0) {
    throw (
      extractScriptError(result.stderr, scriptId) ??
      classifyOsaFailure(result.stderr, { scriptId, ...(app ? { app } : {}), exitCode: result.exitCode })
    );
  }

  const raw = result.stdout.trim();
  if (javascript) {
    let value: T;
    try {
      value = JSON.parse(raw) as T;
    } catch (cause) {
      // Almost always means the script returned a bare object and osascript
      // flattened it into an AppleScript record. The preamble prevents this,
      // so reaching here means a script bypassed `main()`.
      throw new EtchError('INTERNAL', `Script ${scriptId} did not return JSON.`, {
        details: { scriptId, stdout: raw.slice(0, 400) },
        cause,
      });
    }
    return { value, logs: splitLogs(result.stderr), durationMs: result.durationMs };
  }

  return { value: raw as T, logs: splitLogs(result.stderr), durationMs: result.durationMs };
}

/** Run a JXA script. Returns the parsed JSON its `main()` produced. */
export function runJxa<T>(options: RunOsaOptions): Promise<OsaResult<T>> {
  return run<T>('jxa', options);
}

/**
 * Run an AppleScript script. Returns its trailing string result verbatim.
 * Use only where a >120s Apple Event timeout is required (export, print).
 */
export function runAppleScript(options: RunOsaOptions): Promise<OsaResult<string>> {
  return run<string>('applescript', options);
}

export function runOsa<T>(lang: OsaLang, options: RunOsaOptions): Promise<OsaResult<T>> {
  return run<T>(lang, options);
}
