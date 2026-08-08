/**
 * Spawning osascript with a wall-clock deadline enforced by process kill.
 *
 * This is deliberately NOT an Apple Event timeout. A modal panel in the target
 * app (an open/save dialog, a password prompt) freezes every Apple Event
 * indefinitely, and no AE-level timeout gets you out of it. Killing the
 * osascript process is the only mechanism that always works.
 */

import { spawn } from 'node:child_process';

export interface SpawnOsaOptions {
  /** Script source, fed on stdin. Never passed via -e, never written to a temp file. */
  source: string;
  /** `-l JavaScript` when true. */
  javascript: boolean;
  /** Arguments made available to the script's `run(argv)` / `on run argv`. */
  args: readonly string[];
  /** Wall-clock budget in milliseconds. */
  deadlineMs: number;
  /** Caller-side cancellation. */
  signal?: AbortSignal | undefined;
}

export interface SpawnOsaResult {
  stdout: string;
  stderr: string;
  exitCode: number | null;
  /** True when we killed the process ourselves (deadline or abort). */
  killed: boolean;
  /** Set when the kill was caused by the caller's AbortSignal rather than the deadline. */
  aborted: boolean;
  durationMs: number;
}

/** Grace period between SIGTERM and SIGKILL. osascript rarely honours SIGTERM when blocked on an AE. */
const SIGKILL_GRACE_MS = 500;

export function spawnOsa(options: SpawnOsaOptions): Promise<SpawnOsaResult> {
  const { source, javascript, args, deadlineMs, signal } = options;
  const startedAt = Date.now();

  return new Promise<SpawnOsaResult>((resolve, reject) => {
    if (signal?.aborted) {
      resolve({
        stdout: '',
        stderr: 'aborted before start',
        exitCode: null,
        killed: true,
        aborted: true,
        durationMs: 0,
      });
      return;
    }

    const argv = javascript ? ['-l', 'JavaScript', '-', ...args] : ['-', ...args];
    const child = spawn('/usr/bin/osascript', argv, {
      stdio: ['pipe', 'pipe', 'pipe'],
      // Do not inherit ETCH_* into the script environment; scripts get data via argv only.
      env: { PATH: process.env.PATH ?? '/usr/bin:/bin', HOME: process.env.HOME ?? '' },
    });

    let stdout = '';
    let stderr = '';
    let killed = false;
    let aborted = false;
    let settled = false;

    let killTimer: NodeJS.Timeout | undefined;
    const deadlineTimer = setTimeout(() => hardKill(false), deadlineMs);

    function hardKill(byAbort: boolean): void {
      if (killed) return;
      killed = true;
      aborted = byAbort;
      child.kill('SIGTERM');
      killTimer = setTimeout(() => {
        if (!child.killed || child.exitCode === null) child.kill('SIGKILL');
      }, SIGKILL_GRACE_MS);
      killTimer.unref();
    }

    const onAbort = () => hardKill(true);
    signal?.addEventListener('abort', onAbort, { once: true });

    function cleanup(): void {
      clearTimeout(deadlineTimer);
      if (killTimer) clearTimeout(killTimer);
      signal?.removeEventListener('abort', onAbort);
    }

    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      stdout += chunk;
    });
    child.stderr.on('data', (chunk: string) => {
      stderr += chunk;
    });

    child.on('error', (err) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err);
    });

    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve({
        stdout,
        stderr,
        exitCode: code,
        killed,
        aborted,
        durationMs: Date.now() - startedAt,
      });
    });

    // Feed the script on stdin. EPIPE here means the child died first — the
    // 'close' handler already carries the real diagnosis, so swallow it.
    child.stdin.on('error', () => {});
    child.stdin.end(source, 'utf8');
  });
}
