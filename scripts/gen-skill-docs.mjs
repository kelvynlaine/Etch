#!/usr/bin/env node
/**
 * Generate each skill's reference.md from the operation registry.
 *
 * Hand-maintained capability docs describe tools that no longer exist within
 * about a week, and a skill that lies about its own capabilities is worse than
 * no skill. So the reference is generated, and `--check` asserts the committed
 * file is byte-identical to fresh output — run it in CI.
 */

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const CLI = join(root, 'packages/cli/dist/etch.js');

/** One entry per app that currently has a skill directory. */
const SKILLS = [
  { app: 'keynote', dir: '.claude/skills/etch_keynote' },
  { app: 'pages', dir: '.claude/skills/etch_pages' },
  { app: 'numbers', dir: '.claude/skills/etch_numbers' },
];

const check = process.argv.includes('--check');

if (!existsSync(CLI)) {
  console.error(`${CLI} not found — run \`npm run build\` first.`);
  process.exit(1);
}

let drift = 0;
let written = 0;

for (const { app, dir } of SKILLS) {
  const skillDir = join(root, dir);
  if (!existsSync(join(skillDir, 'SKILL.md'))) continue; // app not shipped yet

  const generated = execFileSync('node', [CLI, 'ops', '--markdown', '--app', app], {
    encoding: 'utf8',
    // Make sure a stray ETCH_APPS in the environment cannot truncate the docs.
    env: { ...process.env, ETCH_APPS: '' },
  });

  const target = join(skillDir, 'reference.md');
  const current = existsSync(target) ? readFileSync(target, 'utf8') : null;

  if (check) {
    if (current !== generated) {
      drift++;
      console.error(`✗ ${dir}/reference.md is out of date — run \`npm run gen:docs\`.`);
    }
    continue;
  }

  if (current !== generated) {
    mkdirSync(skillDir, { recursive: true });
    writeFileSync(target, generated);
    written++;
    console.log(`  ${dir}/reference.md`);
  }
}

if (check) {
  if (drift > 0) process.exit(1);
  console.log('✓ skill references match the registry');
} else if (written === 0) {
  console.log('  (already up to date)');
}
