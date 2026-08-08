/**
 * Installing a skill outside its own repository.
 *
 * The skills are authored with `${CLAUDE_PROJECT_DIR}` in both the body and the
 * `allowed-tools:` rule, which is exactly right while they live in
 * `<repo>/.claude/skills/` — Claude Code substitutes the directory it was
 * launched from. Copy the same file into `~/.claude/skills/` and that variable
 * becomes a liability: launched from the user's own project, it points at their
 * project, and every `etch run` in the skill resolves to a file that is not
 * there. Worse, the `allowed-tools` rule no longer matches the command the
 * model actually runs, so every call raises a permission prompt.
 *
 * So a globally installed skill is not a copy — it is a render, with the path
 * frozen to the checkout it was installed from.
 */

import { copyFileSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { repoRoot, sourceSkillsDir } from './paths.ts';

export const SKILL_PREFIX = 'etch_';

export interface SkillSource {
  /** Directory name, which is also the slash command: etch_pages -> /etch_pages */
  name: string;
  dir: string;
}

/** The `etch_*` skills present in this checkout, sorted for stable output. */
export function listSourceSkills(): SkillSource[] {
  const base = sourceSkillsDir();
  return readdirSync(base, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && entry.name.startsWith(SKILL_PREFIX))
    .map((entry) => ({ name: entry.name, dir: join(base, entry.name) }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Freeze `${CLAUDE_PROJECT_DIR}` to a real directory.
 * Pure, and the reason this file has a test: getting it wrong produces a skill
 * that looks installed and fails on first use.
 */
export function renderSkill(source: string, root: string): string {
  return source.split('${CLAUDE_PROJECT_DIR}').join(root);
}

/** True when a rendered skill still carries an unresolved variable. */
export function hasUnresolvedVariables(rendered: string): boolean {
  return /\$\{[A-Z_]+\}/.test(rendered);
}

export interface InstalledSkill {
  name: string;
  path: string;
}

/**
 * Render one skill into `targetBase/<name>/`.
 * Markdown is rendered; anything else is copied verbatim.
 */
export function installSkill(skill: SkillSource, targetBase: string): InstalledSkill {
  const root = repoRoot();
  const target = join(targetBase, skill.name);

  // Replace rather than merge: a stale reference.md from a previous version
  // would keep describing operations that no longer exist.
  rmSync(target, { recursive: true, force: true });
  mkdirSync(target, { recursive: true });

  for (const entry of readdirSync(skill.dir)) {
    const from = join(skill.dir, entry);
    const to = join(target, entry);
    if (statSync(from).isDirectory()) continue; // skills are flat by construction
    if (entry.endsWith('.md')) {
      writeFileSync(to, renderSkill(readFileSync(from, 'utf8'), root));
    } else {
      copyFileSync(from, to);
    }
  }

  return { name: skill.name, path: target };
}

/** Install every `etch_*` skill into a directory (`~/.claude/skills`, `~/.codex/skills`, …). */
export function installSkillsInto(targetBase: string): InstalledSkill[] {
  mkdirSync(targetBase, { recursive: true });
  return listSourceSkills().map((skill) => installSkill(skill, targetBase));
}

/** Remove every `etch_*` skill from a directory. Returns what it deleted. */
export function removeSkillsFrom(targetBase: string): string[] {
  let entries: string[];
  try {
    entries = readdirSync(targetBase);
  } catch {
    return [];
  }
  const removed: string[] = [];
  for (const entry of entries) {
    if (!entry.startsWith(SKILL_PREFIX)) continue;
    rmSync(join(targetBase, entry), { recursive: true, force: true });
    removed.push(entry);
  }
  return removed;
}
