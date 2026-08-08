/**
 * Liveness probing.
 *
 * The failure mode this exists for: an iWork app that is running and looks
 * perfectly healthy, but has a modal panel open (⌘O, a save sheet, a password
 * prompt). Every Apple Event to it then blocks *indefinitely*. Reproduced on
 * this machine — a bare `documents.length` on Pages never returned.
 *
 * So before any real operation we spend 1.5s asking a trivial question. If that
 * times out we fail fast with a diagnosis instead of burning the operation's
 * whole deadline, and we shell out to `lsappinfo` to name the culprit.
 */

import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { promisify } from 'node:util';

import { EtchError } from '../errors.ts';
import { runJxa } from '../osa/runner.ts';
import { APPS, type AppId } from '../schema/common.ts';

const execFileAsync = promisify(execFile);

const PING_DEADLINE_MS = 1500;
const MEMO_TTL_MS = 2000;

export interface AppStatus {
  app: AppId;
  displayName: string;
  installed: boolean;
  running: boolean;
  responsive: boolean;
  version: string | null;
  documents: number | null;
  pingMs: number | null;
  /** Set when responsive is false. */
  error?: string;
  /** Human-readable cause, when we could work one out. */
  diagnosis?: string;
}

interface MemoEntry {
  at: number;
  value: Promise<AppStatus>;
}

const memo = new Map<AppId, MemoEntry>();

/**
 * Ask the window server which auxiliary processes an app has spawned. A modal
 * file dialog shows up as `Open and Save Panel Service (Pages)`.
 */
async function diagnoseUnresponsive(app: AppId): Promise<string> {
  const { displayName } = APPS[app];
  try {
    const { stdout } = await execFileAsync('/usr/bin/lsappinfo', ['list'], { timeout: 2000 });
    if (stdout.includes(`Open and Save Panel Service (${displayName})`)) {
      return `An open/save panel is showing in ${displayName}. Dismiss it and retry.`;
    }
    if (stdout.includes(`(${displayName})`) && /Print/i.test(stdout)) {
      return `A print panel may be showing in ${displayName}. Dismiss it and retry.`;
    }
  } catch {
    /* lsappinfo is best-effort */
  }
  return `${displayName} is running but not answering Apple Events. This is almost always a modal dialog (open/save panel, password prompt, alert) or an active slideshow. Bring the app to the front, dismiss whatever is showing, and retry.`;
}

async function probeOnce(app: AppId): Promise<AppStatus> {
  const info = APPS[app];
  const base: AppStatus = {
    app,
    displayName: info.displayName,
    installed: existsSync(info.appPath),
    running: false,
    responsive: false,
    version: null,
    documents: null,
    pingMs: null,
  };

  if (!base.installed) {
    return { ...base, error: 'APP_NOT_INSTALLED', diagnosis: `${info.displayName} is not in /Applications.` };
  }

  const startedAt = Date.now();
  try {
    const result = await runJxa<{
      running: boolean;
      responsive: boolean;
      documents: number;
      version: string | null;
    }>({
      scriptId: 'ping',
      args: { bundleId: info.bundleId },
      deadlineMs: PING_DEADLINE_MS,
      app: info.displayName,
    });

    return {
      ...base,
      running: result.value.running,
      responsive: result.value.responsive,
      version: result.value.version,
      documents: result.value.running ? result.value.documents : null,
      pingMs: Date.now() - startedAt,
    };
  } catch (error) {
    const etchError = error instanceof EtchError ? error : null;
    const code = etchError?.code ?? 'INTERNAL';

    // A timed-out ping means "running but frozen"; anything else we report as-is.
    if (code === 'OSA_TIMEOUT') {
      return {
        ...base,
        running: true,
        responsive: false,
        pingMs: Date.now() - startedAt,
        error: 'APP_UNRESPONSIVE',
        diagnosis: await diagnoseUnresponsive(app),
      };
    }

    return {
      ...base,
      running: code !== 'APP_NOT_RUNNING',
      responsive: false,
      pingMs: Date.now() - startedAt,
      error: code,
      diagnosis: etchError?.hint ?? etchError?.message ?? String(error),
    };
  }
}

/** Probe an app, reusing a result captured in the last 2 seconds. */
export function probeApp(app: AppId, options: { fresh?: boolean } = {}): Promise<AppStatus> {
  const cached = memo.get(app);
  if (!options.fresh && cached && Date.now() - cached.at < MEMO_TTL_MS) {
    return cached.value;
  }
  const value = probeOnce(app);
  memo.set(app, { at: Date.now(), value });
  // A rejected probe must not poison the memo.
  void value.catch(() => memo.delete(app));
  return value;
}

export function probeAll(apps: readonly AppId[], options: { fresh?: boolean } = {}): Promise<AppStatus[]> {
  // Different apps are independent processes — probing them concurrently is safe.
  return Promise.all(apps.map((app) => probeApp(app, options)));
}

/**
 * Gate an operation on the app being reachable.
 * `requireDocuments` additionally rejects when the app has nothing open, which
 * turns a confusing STALE_DOC deep in a script into a clear message up front.
 */
export async function requireResponsive(app: AppId): Promise<AppStatus> {
  const status = await probeApp(app);

  if (!status.installed) {
    throw new EtchError('APP_NOT_INSTALLED', `${status.displayName} is not installed.`, {
      details: { app, expectedPath: APPS[app].appPath },
    });
  }

  if (!status.responsive) {
    throw new EtchError(
      status.error === 'APP_UNRESPONSIVE' ? 'APP_UNRESPONSIVE' : 'APP_NOT_RUNNING',
      status.diagnosis ?? `${status.displayName} is not reachable.`,
      {
        hint:
          status.error === 'APP_UNRESPONSIVE'
            ? 'Dismiss the dialog showing in the app, then retry.'
            : `Open ${status.displayName}, or use etch_open_document / etch_new_document which launch it.`,
        details: { app, running: status.running },
      },
    );
  }

  return status;
}

/** Test seam. */
export function clearProbeCache(): void {
  memo.clear();
}
