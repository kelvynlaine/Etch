/**
 * `etch doctor` — the first thing that must work, and the fastest way to prove
 * the runner's kill-on-deadline path is wired correctly.
 *
 * It has to finish in a few seconds even when an app is completely wedged
 * behind a modal panel. If it ever hangs, the runner is broken and nothing
 * built on top of it can be trusted.
 */

import { existsSync } from 'node:fs';

import {
  ALL_APPS,
  APPS,
  CONFIG_PATH,
  ETCH_HOME,
  type AppStatus,
  enabledApps,
  ensureConfig,
  forceUnlock,
  inspectLock,
  probeAll,
  rotateApiKey,
} from '@etch/core';

import { bold, cyan, dim, green, note, printJson, red, yellow } from '../output.ts';

export interface DoctorOptions {
  json: boolean;
  /** Print the API key in the clear. Off by default so it does not land in scrollback. */
  showKey: boolean;
  rotate: boolean;
  /** Break a stuck lock file. */
  unlock: boolean;
}

export interface DoctorReport {
  ok: boolean;
  node: string;
  platform: string;
  etchHome: string;
  configPath: string;
  apiKey: { present: boolean; created: boolean; rotated: boolean; value?: string };
  enabledApps: readonly string[];
  apps: AppStatus[];
  locks: Array<{ app: string; pid: number; opId: string; alive: boolean; released?: boolean }>;
  problems: string[];
}

export async function doctor(options: DoctorOptions): Promise<number> {
  const problems: string[] = [];

  if (process.platform !== 'darwin') {
    problems.push(
      `Etch drives Pages, Numbers and Keynote through Apple Events, which exist only on macOS. This machine reports "${process.platform}".`,
    );
  }

  const { config, created } = ensureConfig();
  const rotated = options.rotate;
  const apiKey = rotated ? rotateApiKey().apiKey : config.apiKey;

  const locks: DoctorReport['locks'] = [];
  for (const app of ALL_APPS) {
    const held = inspectLock(app);
    if (!held) continue;
    const entry = { app, pid: held.pid, opId: held.opId, alive: held.alive };
    if (options.unlock) {
      locks.push({ ...entry, released: forceUnlock(app) });
    } else {
      locks.push(entry);
      if (!held.alive) {
        problems.push(
          `A stale lock for ${APPS[app].displayName} is held by dead pid ${held.pid}. Run \`etch doctor --unlock\`.`,
        );
      }
    }
  }

  const apps = await probeAll(ALL_APPS, { fresh: true });

  for (const status of apps) {
    if (!status.installed) {
      problems.push(`${status.displayName} is not installed at ${APPS[status.app].appPath}.`);
      continue;
    }
    if (status.running && !status.responsive) {
      problems.push(`${status.displayName}: ${status.diagnosis ?? 'not answering Apple Events.'}`);
    }
    if (status.error === 'TCC_DENIED') {
      problems.push(
        `${status.displayName}: automation permission not granted. See docs/permissions-macos.md.`,
      );
    }
  }

  if (!existsSync(ETCH_HOME)) problems.push(`${ETCH_HOME} could not be created.`);

  const anyResponsive = apps.some((a) => a.responsive);
  const report: DoctorReport = {
    ok: problems.length === 0,
    node: process.version,
    platform: `${process.platform} ${process.arch}`,
    etchHome: ETCH_HOME,
    configPath: CONFIG_PATH,
    apiKey: {
      present: apiKey.length > 0,
      created,
      rotated,
      ...(options.showKey ? { value: apiKey } : {}),
    },
    enabledApps: enabledApps(),
    apps,
    locks,
    problems,
  };

  if (options.json) {
    printJson(report);
  } else {
    renderHuman(report, options);
  }

  // Non-zero when nothing is reachable: that is a real, actionable failure.
  if (process.platform !== 'darwin') return 1;
  return anyResponsive ? 0 : 3;
}

function renderHuman(report: DoctorReport, options: DoctorOptions): void {
  note(`${bold('Etch')} ${dim(`node ${report.node} · ${report.platform}`)}`);
  note('');

  note(bold('Configuration'));
  note(`  ${dim('config')}  ${report.configPath}`);
  const keyState = report.apiKey.rotated
    ? yellow('rotated')
    : report.apiKey.created
      ? green('generated')
      : green('present');
  note(`  ${dim('api key')} ${keyState}`);
  if (options.showKey && report.apiKey.value) {
    note(`  ${dim('value')}   ${cyan(report.apiKey.value)}`);
  } else {
    note(`  ${dim('value')}   ${dim('hidden — pass --show-key to print it')}`);
  }
  note(`  ${dim('apps')}    ${report.enabledApps.join(', ')}`);
  note('');

  note(bold('Applications'));
  for (const app of report.apps) {
    const mark = app.responsive ? green('●') : app.installed ? red('●') : dim('○');
    const version = app.version ? dim(` ${app.version}`) : '';
    const timing = app.pingMs !== null ? dim(` ${app.pingMs}ms`) : '';
    const docs = app.documents !== null ? dim(` · ${app.documents} open`) : '';
    note(`  ${mark} ${app.displayName.padEnd(8)}${version}${timing}${docs}`);
    if (app.diagnosis && !app.responsive) note(`      ${yellow(app.diagnosis)}`);
  }
  note('');

  if (report.locks.length > 0) {
    note(bold('Locks'));
    for (const lock of report.locks) {
      const state = lock.released ? green('released') : lock.alive ? yellow('held') : red('stale');
      note(`  ${lock.app} ${state} ${dim(`pid ${lock.pid} · ${lock.opId}`)}`);
    }
    note('');
  }

  if (report.problems.length === 0) {
    note(`${green('✓')} No problems detected.`);
  } else {
    note(bold('Problems'));
    for (const problem of report.problems) note(`  ${yellow('!')} ${problem}`);
  }
}
