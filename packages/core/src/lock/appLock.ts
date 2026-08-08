/**
 * Per-app serialisation.
 *
 * Two layers, because Etch's three surfaces are three OS processes:
 *
 *  1. An in-process async mutex, which handles concurrent tool calls inside one
 *     MCP server or one HTTP server.
 *  2. An advisory lock file under ~/.etch/locks/, which handles the case that
 *     actually bites: Claude Desktop's MCP server interleaving a mutate with a
 *     locate issued by a `etch run` from Claude Code. Without it, one process's
 *     insert shifts indices under the other's feet and fingerprints start
 *     failing for no visible reason.
 *
 * Advisory, not mandatory — nothing stops a human editing in the app itself.
 * That case is covered by fingerprint healing, not by locking.
 */

import { mkdirSync, readFileSync, rmSync, writeFileSync, openSync, closeSync } from 'node:fs';
import { join } from 'node:path';

import { LOCKS_DIR } from '../config.ts';
import { EtchError } from '../errors.ts';
import { APPS, type AppId } from '../schema/common.ts';

/** How long to wait for a busy app before giving up. */
const ACQUIRE_TIMEOUT_MS = 30_000;
const POLL_INTERVAL_MS = 40;
/** A lock held longer than this is assumed abandoned even if its pid is alive. */
const MAX_LOCK_AGE_MS = 35 * 60 * 1000;
/** Cap on queued waiters, so a wedged app produces BUSY rather than unbounded backlog. */
const MAX_WAITERS = 8;

interface LockFileContents {
  pid: number;
  opId: string;
  startedAt: number;
}

const queues = new Map<AppId, Promise<void>>();
const waiterCounts = new Map<AppId, number>();

function lockPath(app: AppId): string {
  return join(LOCKS_DIR, `${APPS[app].bundleId}.lock`);
}

function processAlive(pid: number): boolean {
  if (pid === process.pid) return true;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // EPERM means it exists but belongs to someone else.
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

function readLock(path: string): LockFileContents | null {
  try {
    const parsed = JSON.parse(readFileSync(path, 'utf8')) as Partial<LockFileContents>;
    if (typeof parsed.pid !== 'number' || typeof parsed.startedAt !== 'number') return null;
    return { pid: parsed.pid, opId: parsed.opId ?? 'unknown', startedAt: parsed.startedAt };
  } catch {
    return null;
  }
}

/** Returns true if the lock was taken. Never blocks. */
function tryTakeFileLock(app: AppId, opId: string): boolean {
  const path = lockPath(app);
  mkdirSync(LOCKS_DIR, { recursive: true, mode: 0o700 });

  try {
    const fd = openSync(path, 'wx', 0o600);
    closeSync(fd);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;

    const existing = readLock(path);
    const stale =
      existing === null ||
      !processAlive(existing.pid) ||
      Date.now() - existing.startedAt > MAX_LOCK_AGE_MS;

    if (!stale) return false;
    // Break the stale lock and retake it.
    try {
      rmSync(path, { force: true });
      const fd = openSync(path, 'wx', 0o600);
      closeSync(fd);
    } catch {
      return false; // someone else won the race
    }
  }

  const contents: LockFileContents = { pid: process.pid, opId, startedAt: Date.now() };
  writeFileSync(path, JSON.stringify(contents), { mode: 0o600 });
  return true;
}

function releaseFileLock(app: AppId): void {
  const path = lockPath(app);
  const existing = readLock(path);
  // Only drop the lock if it is still ours — never clear someone else's.
  if (existing && existing.pid !== process.pid) return;
  try {
    rmSync(path, { force: true });
  } catch {
    /* best effort */
  }
}

async function acquireFileLock(app: AppId, opId: string, signal?: AbortSignal): Promise<void> {
  const deadline = Date.now() + ACQUIRE_TIMEOUT_MS;

  for (;;) {
    if (tryTakeFileLock(app, opId)) return;

    if (signal?.aborted) {
      throw new EtchError('USER_CANCELLED', `Cancelled while waiting for the ${APPS[app].displayName} lock.`);
    }
    if (Date.now() >= deadline) {
      const holder = readLock(lockPath(app));
      throw new EtchError('BUSY', `Another Etch operation is driving ${APPS[app].displayName}.`, {
        hint: 'Retry in a moment. If this persists, check for a stuck process or delete the lock file.',
        details: {
          lockFile: lockPath(app),
          ...(holder ? { heldByPid: holder.pid, heldByOp: holder.opId } : {}),
        },
      });
    }
    await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
  }
}

/**
 * Run `fn` with exclusive access to `app`.
 * Operations on *different* apps run concurrently — only same-app work serialises.
 */
export async function withAppLock<T>(
  app: AppId,
  opId: string,
  fn: () => Promise<T>,
  signal?: AbortSignal,
): Promise<T> {
  const waiting = waiterCounts.get(app) ?? 0;
  if (waiting >= MAX_WAITERS) {
    throw new EtchError('BUSY', `Too many operations queued for ${APPS[app].displayName} (${waiting}).`, {
      hint: 'Etch serialises Apple Events per app. Reduce concurrency or wait for the queue to drain.',
    });
  }
  waiterCounts.set(app, waiting + 1);

  const previous = queues.get(app) ?? Promise.resolve();
  let release!: () => void;
  const mine = new Promise<void>((resolve) => {
    release = resolve;
  });
  queues.set(
    app,
    previous.then(() => mine),
  );

  try {
    await previous;
    await acquireFileLock(app, opId, signal);
    try {
      return await fn();
    } finally {
      releaseFileLock(app);
    }
  } finally {
    waiterCounts.set(app, (waiterCounts.get(app) ?? 1) - 1);
    release();
    // Let the queue map shrink when nothing is pending.
    if ((waiterCounts.get(app) ?? 0) === 0) queues.delete(app);
  }
}

/** Emergency escape hatch, exposed via `etch doctor --unlock`. */
export function forceUnlock(app: AppId): boolean {
  const path = lockPath(app);
  const existing = readLock(path);
  if (!existing) return false;
  rmSync(path, { force: true });
  return true;
}

export function inspectLock(app: AppId): (LockFileContents & { alive: boolean }) | null {
  const existing = readLock(lockPath(app));
  if (!existing) return null;
  return { ...existing, alive: processAlive(existing.pid) };
}
