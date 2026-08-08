/**
 * Etch configuration.
 *
 * The API key lives in ~/.etch/config.json with mode 0600 — outside the repo, so
 * it can never be committed, and shared by all three surfaces (MCP, HTTP, CLI).
 * ETCH_API_KEY in the environment always wins over the file.
 */

import { randomBytes } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

import { EtchError } from './errors.ts';
import { ALL_APPS, type AppId } from './schema/common.ts';

export const ETCH_HOME = process.env.ETCH_HOME ?? join(homedir(), '.etch');
export const CONFIG_PATH = join(ETCH_HOME, 'config.json');
export const LOCKS_DIR = join(ETCH_HOME, 'locks');
export const LOGS_DIR = join(ETCH_HOME, 'logs');

export interface EtchConfig {
  apiKey: string;
  /** Default port for `etch serve`. */
  port: number;
  createdAt: string;
  rotatedAt?: string;
}

const DEFAULT_PORT = 7777;

function ensureHome(): void {
  mkdirSync(ETCH_HOME, { recursive: true, mode: 0o700 });
  mkdirSync(LOCKS_DIR, { recursive: true, mode: 0o700 });
  mkdirSync(LOGS_DIR, { recursive: true, mode: 0o700 });
}

export function generateApiKey(): string {
  return randomBytes(32).toString('base64url');
}

/** Read the config file, or null if it does not exist yet. */
export function readConfig(): EtchConfig | null {
  if (!existsSync(CONFIG_PATH)) return null;
  try {
    const parsed = JSON.parse(readFileSync(CONFIG_PATH, 'utf8')) as Partial<EtchConfig>;
    if (typeof parsed.apiKey !== 'string' || parsed.apiKey.length === 0) return null;
    return {
      apiKey: parsed.apiKey,
      port: typeof parsed.port === 'number' ? parsed.port : DEFAULT_PORT,
      createdAt: parsed.createdAt ?? new Date().toISOString(),
      ...(parsed.rotatedAt ? { rotatedAt: parsed.rotatedAt } : {}),
    };
  } catch {
    return null;
  }
}

function writeConfig(config: EtchConfig): void {
  ensureHome();
  writeFileSync(CONFIG_PATH, `${JSON.stringify(config, null, 2)}\n`, { mode: 0o600 });
  // writeFileSync only applies `mode` when creating the file; enforce it on rewrite too.
  chmodSync(CONFIG_PATH, 0o600);
}

/** Read the config, creating it with a fresh API key on first run. */
export function ensureConfig(): { config: EtchConfig; created: boolean } {
  const existing = readConfig();
  if (existing) return { config: existing, created: false };

  const config: EtchConfig = {
    apiKey: generateApiKey(),
    port: DEFAULT_PORT,
    createdAt: new Date().toISOString(),
  };
  writeConfig(config);
  return { config, created: true };
}

/** Replace the API key with a fresh one. Returns the new config. */
export function rotateApiKey(): EtchConfig {
  const { config } = ensureConfig();
  const rotated: EtchConfig = {
    ...config,
    apiKey: generateApiKey(),
    rotatedAt: new Date().toISOString(),
  };
  writeConfig(rotated);
  return rotated;
}

/**
 * The key the HTTP server authenticates against.
 * ETCH_API_KEY wins; otherwise the config file; otherwise we refuse to serve.
 */
export function resolveApiKey(): string {
  const fromEnv = process.env.ETCH_API_KEY?.trim();
  if (fromEnv) return fromEnv;

  const config = readConfig();
  if (config) return config.apiKey;

  throw new EtchError('INTERNAL', 'No API key configured.', {
    hint: `Run \`etch doctor\` to generate one at ${CONFIG_PATH}, or set ETCH_API_KEY.`,
  });
}

/**
 * Which apps this process is allowed to drive.
 * ETCH_APPS is a comma-separated allowlist; unset means all three.
 */
export function enabledApps(): readonly AppId[] {
  const raw = process.env.ETCH_APPS?.trim();
  if (!raw) return ALL_APPS;

  const requested = raw
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);

  const valid = requested.filter((s): s is AppId => (ALL_APPS as readonly string[]).includes(s));
  const unknown = requested.filter((s) => !(ALL_APPS as readonly string[]).includes(s));
  if (unknown.length > 0) {
    throw new EtchError('BAD_ARG', `ETCH_APPS contains unknown app(s): ${unknown.join(', ')}`, {
      hint: `Valid values are: ${ALL_APPS.join(', ')}`,
    });
  }
  return valid.length > 0 ? valid : ALL_APPS;
}

export function isDevMode(): boolean {
  return process.env.ETCH_DEV === '1';
}
