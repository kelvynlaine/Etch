/**
 * Append-only ndjson audit log at ~/.etch/logs/etch-YYYY-MM-DD.ndjson.
 *
 * This matters more than it looks. iWork autosaves in place, so an Apple Event
 * mutation is written to disk whether or not anyone calls `save` — there is no
 * dry run and no rollback. Every mutate therefore records the value it
 * overwrote. ⌘Z inside the app is the user's real undo; this log is the
 * forensic trail for everything else.
 */

import { appendFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

import { LOGS_DIR } from './config.ts';

export type LogSurface = 'mcp' | 'http' | 'cli' | 'test';

export interface OpLogEntry {
  ts: string;
  surface: LogSurface;
  opId: string;
  family: string;
  effect: string;
  app: string;
  durationMs: number;
  ok: boolean;
  ref?: string;
  refHealed?: boolean;
  /** What the mutation overwrote. The only rollback trail we control. */
  previous?: unknown;
  error?: { code: string; message: string };
}

let surface: LogSurface = 'cli';
export function setLogSurface(value: LogSurface): void {
  surface = value;
}

function logPath(): string {
  const day = new Date().toISOString().slice(0, 10);
  return join(LOGS_DIR, `etch-${day}.ndjson`);
}

/** Keys whose values must never reach the log. */
const REDACT = /^(password|passwordHint|apiKey|authorization)$/i;

export function redact(value: unknown, depth = 0): unknown {
  if (depth > 4 || value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.slice(0, 20).map((v) => redact(v, depth + 1));

  const out: Record<string, unknown> = {};
  for (const [key, v] of Object.entries(value as Record<string, unknown>)) {
    out[key] = REDACT.test(key) ? '[redacted]' : redact(v, depth + 1);
  }
  return out;
}

export function logOperation(entry: Omit<OpLogEntry, 'ts' | 'surface'>): void {
  if (process.env.ETCH_NO_LOG === '1') return;
  try {
    mkdirSync(LOGS_DIR, { recursive: true, mode: 0o700 });
    const record: OpLogEntry = {
      ts: new Date().toISOString(),
      surface,
      ...entry,
      ...(entry.previous !== undefined ? { previous: redact(entry.previous) } : {}),
    };
    appendFileSync(logPath(), `${JSON.stringify(record)}\n`, { mode: 0o600 });
  } catch {
    // Logging must never break an operation.
  }
}

/** Diagnostics that go to stderr. Never stdout — the MCP server owns stdout. */
export function debug(message: string): void {
  if (process.env.ETCH_DEBUG === '1') process.stderr.write(`[etch] ${message}\n`);
}
