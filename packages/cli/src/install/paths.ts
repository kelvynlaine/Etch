/**
 * Where everything lives.
 *
 * Two kinds of path here, and the distinction matters. `repoRoot()` is derived
 * at runtime from the running bundle, because the installer's whole job is to
 * write *absolute* paths into other people's config files — a relative path or
 * a `${CLAUDE_PROJECT_DIR}` would resolve against the wrong directory the
 * moment Claude Code is launched from somewhere else. The rest are fixed
 * locations owned by other applications.
 */

import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HOME = homedir();

/** Claude Code, user scope. */
export const CLAUDE_HOME = join(HOME, '.claude');
export const CLAUDE_SKILLS_DIR = join(CLAUDE_HOME, 'skills');

/** Claude Desktop. */
export const CLAUDE_DESKTOP_SUPPORT = join(HOME, 'Library/Application Support/Claude');
export const CLAUDE_DESKTOP_CONFIG = join(CLAUDE_DESKTOP_SUPPORT, 'claude_desktop_config.json');
export const CLAUDE_DESKTOP_EXTENSIONS = join(CLAUDE_DESKTOP_SUPPORT, 'Claude Extensions');
/** Must match the `name` in the MCPB manifest, which is what Desktop keys on. */
export const MCPB_EXTENSION_ID = 'local.mcpb.kelvyn.etch';

/** Codex. */
export const CODEX_HOME = join(HOME, '.codex');
export const CODEX_CONFIG = join(CODEX_HOME, 'config.toml');
export const CODEX_SKILLS_DIR = join(CODEX_HOME, 'skills');

/** Shell startup files, in the order we try them. */
export const SHELL_RC_CANDIDATES = [
  join(HOME, '.zshrc'),
  join(HOME, '.bashrc'),
  join(HOME, '.bash_profile'),
];

let cachedRoot: string | null = null;

/**
 * The Etch checkout this bundle was built from.
 *
 * The bundle sits at <root>/packages/cli/dist/etch.js, so three levels up is
 * the root — but only if it really is one. We verify by reading the package
 * name rather than trusting the layout, because a wrong answer here writes a
 * broken command into ~/.zshrc and into every skill.
 */
export function repoRoot(): string {
  if (cachedRoot) return cachedRoot;

  const fromEnv = process.env.ETCH_ROOT;
  if (fromEnv && isEtchRoot(fromEnv)) return (cachedRoot = resolve(fromEnv));

  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 6; i++) {
    if (isEtchRoot(dir)) return (cachedRoot = dir);
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }

  throw new Error(
    'Could not locate the Etch checkout from this binary. Set ETCH_ROOT to the directory that contains package.json.',
  );
}

function isEtchRoot(dir: string): boolean {
  const manifest = join(dir, 'package.json');
  if (!existsSync(manifest)) return false;
  try {
    return (JSON.parse(readFileSync(manifest, 'utf8')) as { name?: string }).name === 'etch';
  } catch {
    return false;
  }
}

/** Absolute path to the built CLI — what every skill and shell function calls. */
export function cliPath(): string {
  return join(repoRoot(), 'packages/cli/dist/etch.js');
}

/** Absolute path to the built MCP server — what Desktop, Claude Code and Codex spawn. */
export function mcpServerPath(): string {
  return join(repoRoot(), 'packages/mcp/dist/server.js');
}

/** The skills as authored, before path substitution. */
export function sourceSkillsDir(): string {
  return join(repoRoot(), '.claude/skills');
}

/** The generated dual-agent plugin. */
export function pluginDir(): string {
  return join(repoRoot(), 'plugin');
}

/** The node binary currently running — spawned configs must not rely on PATH. */
export function nodePath(): string {
  return process.execPath;
}
