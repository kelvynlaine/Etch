/**
 * What is actually present on this machine.
 *
 * The installer never assumes: every target is probed before it is touched, and
 * a missing target is reported as "skipped, here is why", not as a failure. A
 * user without Codex should still get a clean Claude Code install.
 */

import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  CLAUDE_DESKTOP_EXTENSIONS,
  CLAUDE_DESKTOP_SUPPORT,
  CODEX_HOME,
  MCPB_EXTENSION_ID,
} from './paths.ts';

export interface Run {
  ok: boolean;
  code: number | null;
  stdout: string;
  stderr: string;
}

/**
 * Run a command and capture it. Never throws: a missing binary is a normal,
 * expected outcome here, and `ENOENT` as an exception would force a try/catch
 * around every probe.
 */
export function run(
  command: string,
  args: string[],
  options: { timeoutMs?: number; input?: string; cwd?: string } = {},
): Run {
  const result = spawnSync(command, args, {
    encoding: 'utf8',
    timeout: options.timeoutMs ?? 30_000,
    ...(options.cwd !== undefined ? { cwd: options.cwd } : {}),
    ...(options.input !== undefined ? { input: options.input } : {}),
  });
  return {
    ok: result.status === 0,
    code: result.status,
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
  };
}

/** Run a command with the user's terminal attached — for anything that prompts. */
export function runInteractive(command: string, args: string[]): number {
  const result = spawnSync(command, args, { stdio: 'inherit' });
  return result.status ?? 1;
}

export function which(binary: string): string | null {
  const found = run('/usr/bin/which', [binary], { timeoutMs: 5000 });
  const path = found.stdout.trim();
  return found.ok && path.length > 0 ? path : null;
}

export interface ClaudeCodeInfo {
  present: boolean;
  path: string | null;
  version: string | null;
  loggedIn: boolean;
  email: string | null;
  authMethod: string | null;
  /** Null when `claude auth status` could not be read at all. */
  authKnown: boolean;
}

export function detectClaudeCode(): ClaudeCodeInfo {
  const path = which('claude');
  if (!path) {
    return { present: false, path: null, version: null, loggedIn: false, email: null, authMethod: null, authKnown: false };
  }

  const version = run(path, ['--version'], { timeoutMs: 15_000 }).stdout.trim().split(' ')[0] ?? null;

  // `claude auth status` already prints JSON; parse it rather than matching
  // prose, which is the same discipline the Apple Event layer follows.
  const status = run(path, ['auth', 'status'], { timeoutMs: 20_000 });
  let loggedIn = false;
  let email: string | null = null;
  let authMethod: string | null = null;
  let authKnown = false;
  try {
    const parsed = JSON.parse(status.stdout) as { loggedIn?: boolean; email?: string; authMethod?: string };
    loggedIn = parsed.loggedIn === true;
    email = parsed.email ?? null;
    authMethod = parsed.authMethod ?? null;
    authKnown = true;
  } catch {
    /* older CLI, or non-JSON output: leave authKnown false */
  }

  return { present: true, path, version, loggedIn, email, authMethod, authKnown };
}

export interface CodexInfo {
  present: boolean;
  path: string | null;
  /** ~/.codex exists even when the binary does not — ChatGPT desktop creates it. */
  homeExists: boolean;
  loggedIn: boolean;
}

export function detectCodex(): CodexInfo {
  const path = which('codex');
  const homeExists = existsSync(CODEX_HOME);
  // auth.json is how the Codex CLI stores its session; its presence is the only
  // signal available without spawning an interactive login.
  const loggedIn = existsSync(join(CODEX_HOME, 'auth.json'));
  return { present: path !== null, path, homeExists, loggedIn };
}

export interface ClaudeDesktopInfo {
  present: boolean;
  extensionInstalled: boolean;
  extensionVersion: string | null;
}

export function detectClaudeDesktop(): ClaudeDesktopInfo {
  const present = existsSync('/Applications/Claude.app') || existsSync(CLAUDE_DESKTOP_SUPPORT);
  const manifest = join(CLAUDE_DESKTOP_EXTENSIONS, MCPB_EXTENSION_ID, 'manifest.json');
  if (!existsSync(manifest)) return { present, extensionInstalled: false, extensionVersion: null };
  let version: string | null = null;
  try {
    version = (JSON.parse(readFileSync(manifest, 'utf8')) as { version?: string }).version ?? null;
  } catch {
    /* a corrupt manifest still counts as installed — Desktop will say so */
  }
  return { present, extensionInstalled: true, extensionVersion: version };
}

export interface Environment {
  claudeCode: ClaudeCodeInfo;
  claudeDesktop: ClaudeDesktopInfo;
  codex: CodexInfo;
}

export function detectEnvironment(): Environment {
  return {
    claudeCode: detectClaudeCode(),
    claudeDesktop: detectClaudeDesktop(),
    codex: detectCodex(),
  };
}
