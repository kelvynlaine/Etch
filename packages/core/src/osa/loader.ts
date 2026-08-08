/**
 * Script loading.
 *
 * Scripts live as real files (`*.jxa.js`, `*.applescript`) rather than template
 * strings in TypeScript. That keeps them lintable and syntax-highlighted, and —
 * more importantly — removes the temptation to interpolate caller data into
 * script source. Data travels in argv, always.
 *
 * esbuild rewrites SCRIPTS_DIR at bundle time so the single-file binaries can
 * find the scripts directory that ships alongside them.
 */

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { EtchError } from '../errors.ts';
import { isDevMode } from '../config.ts';

const here = dirname(fileURLToPath(import.meta.url));

/**
 * Overridable so the bundled CLI/MCP/HTTP binaries can point at the scripts
 * directory copied next to them by scripts/build.mjs.
 */
export const SCRIPTS_DIR = process.env.ETCH_SCRIPTS_DIR ?? join(here, 'scripts');
const PREAMBLE_PATH = process.env.ETCH_SCRIPTS_DIR
  ? join(process.env.ETCH_SCRIPTS_DIR, '..', 'preamble.jxa.js')
  : join(here, 'preamble.jxa.js');

const cache = new Map<string, string>();

function read(path: string): string {
  if (!isDevMode()) {
    const cached = cache.get(path);
    if (cached !== undefined) return cached;
  }
  let source: string;
  try {
    source = readFileSync(path, 'utf8');
  } catch (cause) {
    throw new EtchError('INTERNAL', `Automation script not found: ${path}`, {
      hint: 'Run `npm run build` — the scripts directory is copied next to the bundled binary.',
      cause,
    });
  }
  cache.set(path, source);
  return source;
}

/** The shared JXA helper preamble. Exported so inline scripts get it too. */
export function loadPreamble(): string {
  return read(PREAMBLE_PATH);
}

/**
 * Load a JXA script and prepend the shared preamble.
 * `scriptId` is a path under scripts/ without extension, e.g. "keynote/outline".
 */
export function loadJxa(scriptId: string): string {
  const body = read(join(SCRIPTS_DIR, `${scriptId}.jxa.js`));
  return `${loadPreamble()}\n// ---- ${scriptId} ----\n${body}\n`;
}

/** Load an AppleScript script. These get no preamble — they are self-contained. */
export function loadAppleScript(scriptId: string): string {
  return read(join(SCRIPTS_DIR, `${scriptId}.applescript`));
}
