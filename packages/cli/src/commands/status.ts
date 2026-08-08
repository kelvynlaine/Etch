/**
 * `etch status` — what is installed where, and what is missing.
 *
 * Separate from `etch doctor` on purpose: doctor answers "can I drive the apps
 * right now", status answers "is Etch wired into my agents". The two fail for
 * completely different reasons and mixing them makes both harder to read.
 */

import { existsSync } from 'node:fs';
import { join } from 'node:path';

import { CONFIG_PATH, readConfig } from '@etch/core';

import { detectEnvironment } from '../install/env.ts';
import {
  CLAUDE_DESKTOP_EXTENSIONS,
  CLAUDE_SKILLS_DIR,
  CODEX_CONFIG,
  CODEX_SKILLS_DIR,
  MCPB_EXTENSION_ID,
  SHELL_RC_CANDIDATES,
  cliPath,
  mcpServerPath,
  pluginDir,
  repoRoot,
} from '../install/paths.ts';
import { hasBlock, SHELL_BLOCK, TOML_BLOCK } from '../install/blocks.ts';
import { listSourceSkills } from '../install/skills.ts';
import { run } from '../install/env.ts';
import { bold, cyan, dim, green, note, printJson, red, yellow } from '../output.ts';
import { readFileSync } from 'node:fs';

interface Surface {
  name: string;
  installed: boolean;
  detail: string;
}

export function status(options: { json: boolean }): number {
  const env = detectEnvironment();
  const skills = listSourceSkills().map((s) => s.name);

  const skillsIn = (dir: string): string[] => skills.filter((name) => existsSync(join(dir, name, 'SKILL.md')));

  const claudeCodeSkills = skillsIn(CLAUDE_SKILLS_DIR);
  const pluginSkills = skillsIn(join(pluginDir(), 'skills'));
  const codexSkills = skillsIn(CODEX_SKILLS_DIR);

  let claudeCodeMcp = false;
  let claudeCodePlugin = false;
  if (env.claudeCode.present) {
    const path = env.claudeCode.path as string;
    claudeCodeMcp = run(path, ['mcp', 'list'], { timeoutMs: 60_000 }).stdout.includes('etch');
    claudeCodePlugin = /\betch\b/.test(run(path, ['plugin', 'list'], { timeoutMs: 60_000 }).stdout);
  }

  const rc = SHELL_RC_CANDIDATES.find((candidate) => existsSync(candidate));
  const shellInstalled = rc ? hasBlock(readFileSync(rc, 'utf8'), SHELL_BLOCK) : false;
  const codexConfigured = existsSync(CODEX_CONFIG) && hasBlock(readFileSync(CODEX_CONFIG, 'utf8'), TOML_BLOCK);

  const surfaces: Surface[] = [
    {
      name: 'Bundles',
      installed: existsSync(cliPath()) && existsSync(mcpServerPath()),
      detail: existsSync(cliPath()) ? repoRoot() : 'lance `npm run build`',
    },
    {
      name: 'Clé API locale',
      installed: readConfig() !== null,
      detail: CONFIG_PATH,
    },
    {
      name: 'Claude Code',
      installed: env.claudeCode.present && (claudeCodePlugin || claudeCodeSkills.length > 0),
      detail: !env.claudeCode.present
        ? 'CLI `claude` absent'
        : [
            claudeCodePlugin ? 'plugin etch' : null,
            claudeCodeSkills.length > 0 ? `${claudeCodeSkills.length} skills utilisateur` : null,
            claudeCodeMcp ? 'serveur MCP' : null,
          ]
            .filter(Boolean)
            .join(' · ') || 'rien d\'installé',
    },
    {
      name: 'Compte Claude',
      installed: env.claudeCode.loggedIn,
      detail: env.claudeCode.loggedIn
        ? `${env.claudeCode.email ?? 'connecté'} (${env.claudeCode.authMethod ?? '?'})`
        : 'non connecté — `etch login`',
    },
    {
      name: 'Claude Desktop',
      installed: env.claudeDesktop.extensionInstalled,
      detail: env.claudeDesktop.present
        ? env.claudeDesktop.extensionInstalled
          ? `extension v${env.claudeDesktop.extensionVersion ?? '?'} — ${join(CLAUDE_DESKTOP_EXTENSIONS, MCPB_EXTENSION_ID)}`
          : 'installée nulle part — `etch setup --only claude-desktop`'
        : 'Claude Desktop absent',
    },
    {
      name: 'Codex',
      installed: codexConfigured && codexSkills.length > 0,
      detail: !env.codex.present && !env.codex.homeExists
        ? 'Codex absent'
        : `${codexSkills.length} skills · MCP ${codexConfigured ? 'configuré' : 'absent'}${env.codex.present ? '' : ' · binaire absent du PATH'}`,
    },
    {
      name: 'Commande `etch`',
      installed: shellInstalled,
      detail: rc ? `${rc}${shellInstalled ? '' : ' — bloc absent'}` : 'aucun fichier de shell trouvé',
    },
    {
      name: 'Plugin généré',
      installed: pluginSkills.length === skills.length && existsSync(join(pluginDir(), '.mcp.json')),
      detail: pluginDir(),
    },
  ];

  if (options.json) {
    printJson({
      ok: surfaces.every((s) => s.installed),
      root: repoRoot(),
      skills,
      surfaces,
      environment: env,
    });
    return 0;
  }

  note(`${bold('Etch')} ${dim(repoRoot())}`);
  note('');
  for (const surface of surfaces) {
    const mark = surface.installed ? green('●') : yellow('○');
    note(`  ${mark} ${surface.name.padEnd(18)} ${dim(surface.detail)}`);
  }
  note('');
  note(`  ${dim('commandes')} ${skills.map((s) => cyan(`/${s}`)).join(' ')}`);

  const missing = surfaces.filter((s) => !s.installed);
  if (missing.length === 0) {
    note(`  ${green('✓')} Toutes les surfaces sont installées.`);
    return 0;
  }
  note('');
  note(`  ${red('→')} ${missing.length} élément(s) à installer : ${cyan('etch setup')}`);
  return 0;
}
