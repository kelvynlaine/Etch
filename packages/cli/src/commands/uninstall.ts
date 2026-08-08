/**
 * `etch uninstall` — the other half of `etch setup`.
 *
 * An installer that cannot be undone is a liability, and the blocks written by
 * setup are precisely what makes a clean removal possible: every edit to a file
 * Etch does not own is delimited, so it can be lifted out without touching a
 * byte around it.
 *
 * What it deliberately does NOT remove: the Claude Desktop extension (the app
 * keeps its own bookkeeping — removing the directory behind its back leaves a
 * ghost entry) and `~/.etch` (logs and the API key), unless `--purge`.
 */

import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';

import { ETCH_HOME } from '@etch/core';

import { SHELL_BLOCK, TOML_BLOCK, hasBlock, removeBlock } from '../install/blocks.ts';
import { detectEnvironment, run } from '../install/env.ts';
import {
  CLAUDE_DESKTOP_EXTENSIONS,
  CLAUDE_SKILLS_DIR,
  CODEX_CONFIG,
  CODEX_SKILLS_DIR,
  MCPB_EXTENSION_ID,
  SHELL_RC_CANDIDATES,
  pluginDir,
} from '../install/paths.ts';
import { removeSkillsFrom } from '../install/skills.ts';
import { bold, cyan, dim, green, note, printJson, yellow } from '../output.ts';
import { join } from 'node:path';

export interface UninstallOptions {
  json: boolean;
  /** Also delete ~/.etch — the API key, the locks and the operation log. */
  purge: boolean;
}

export function uninstall(options: UninstallOptions): number {
  const env = detectEnvironment();
  const removed: string[] = [];
  const kept: string[] = [];

  if (env.claudeCode.present) {
    const claude = env.claudeCode.path as string;
    if (run(claude, ['plugin', 'uninstall', 'etch@etch'], { timeoutMs: 60_000 }).ok) {
      removed.push('plugin Claude Code `etch`');
    }
    if (run(claude, ['plugin', 'marketplace', 'remove', 'etch'], { timeoutMs: 60_000 }).ok) {
      removed.push('marketplace `etch`');
    }
    if (run(claude, ['mcp', 'remove', 'etch', '--scope', 'user'], { timeoutMs: 30_000 }).ok) {
      removed.push('serveur MCP `etch` (Claude Code)');
    }
  }

  for (const dir of [CLAUDE_SKILLS_DIR, CODEX_SKILLS_DIR]) {
    const gone = removeSkillsFrom(dir);
    if (gone.length > 0) removed.push(`${gone.length} skills dans ${dir}`);
  }

  for (const rc of SHELL_RC_CANDIDATES) {
    if (!existsSync(rc)) continue;
    const current = readFileSync(rc, 'utf8');
    if (!hasBlock(current, SHELL_BLOCK)) continue;
    writeFileSync(rc, removeBlock(current, SHELL_BLOCK));
    removed.push(`fonction \`etch\` dans ${rc}`);
  }

  if (existsSync(CODEX_CONFIG)) {
    const current = readFileSync(CODEX_CONFIG, 'utf8');
    if (hasBlock(current, TOML_BLOCK)) {
      writeFileSync(CODEX_CONFIG, removeBlock(current, TOML_BLOCK));
      removed.push(`[mcp_servers.etch] dans ${CODEX_CONFIG}`);
    }
  }

  if (existsSync(pluginDir())) {
    rmSync(pluginDir(), { recursive: true, force: true });
    removed.push(pluginDir());
  }

  if (options.purge) {
    rmSync(ETCH_HOME, { recursive: true, force: true });
    removed.push(`${ETCH_HOME} (clé API, verrous, journaux)`);
  } else {
    kept.push(`${ETCH_HOME} — clé API et journaux. \`etch uninstall --purge\` les supprime.`);
  }

  if (env.claudeDesktop.extensionInstalled) {
    kept.push(
      `Extension Claude Desktop — à retirer depuis Réglages › Extensions dans l'app (${join(CLAUDE_DESKTOP_EXTENSIONS, MCPB_EXTENSION_ID)}).`,
    );
  }

  kept.push('Le dépôt lui-même — supprime le dossier à la main si tu n\'en veux plus.');

  if (options.json) {
    printJson({ ok: true, removed, kept });
    return 0;
  }

  note(`${bold('Etch')} ${dim('désinstallation')}`);
  note('');
  if (removed.length === 0) {
    note(`  ${dim('rien à retirer')}`);
  } else {
    for (const line of removed) note(`  ${green('✓')} ${line}`);
  }
  note('');
  note(bold('Conservé'));
  for (const line of kept) note(`  ${yellow('·')} ${line}`);
  note('');
  note(`  ${dim('Réinstaller :')} ${cyan('etch setup')}`);
  return 0;
}
