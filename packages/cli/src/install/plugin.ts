/**
 * The dual-agent plugin.
 *
 * Claude Code and Codex both understand a plugin directory: a manifest, a
 * `skills/` folder and an `.mcp.json`. Shipping one means a single install step
 * brings the three slash commands *and* the MCP tools, instead of registering
 * them separately and letting them drift apart.
 *
 * The directory is generated, not committed — same rule as `reference.md` and
 * for the same reason. A hand-maintained copy of three skills plus a bundled
 * server would be stale within a week, and a plugin that lies about its own
 * tools is worse than no plugin.
 *
 * Paths inside it are `${CLAUDE_PLUGIN_ROOT}`-relative, so the generated
 * directory stays portable: it works from wherever the marketplace resolves it,
 * which is not necessarily where it was built.
 */

import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { installSkillsInto } from './skills.ts';
import { mcpServerPath, pluginDir, repoRoot } from './paths.ts';

export const PLUGIN_NAME = 'etch';
export const MARKETPLACE_NAME = 'etch';

export interface PluginBuildResult {
  dir: string;
  skills: string[];
  serverBundled: boolean;
}

function version(): string {
  return '0.1.0';
}

/**
 * Build `<repo>/plugin/`.
 * Requires `npm run build` to have produced the MCP bundle: the plugin carries
 * its own copy of the server so the marketplace entry has no external path.
 */
export function buildPlugin(): PluginBuildResult {
  const dir = pluginDir();
  const server = mcpServerPath();

  rmSync(dir, { recursive: true, force: true });
  mkdirSync(join(dir, '.claude-plugin'), { recursive: true });
  mkdirSync(join(dir, '.codex-plugin'), { recursive: true });

  const manifest = {
    name: PLUGIN_NAME,
    version: version(),
    description:
      'Drive Apple Pages, Numbers and Keynote on macOS through Apple Events — locate the exact slide, cell or paragraph, then change only that.',
    author: { name: 'Etch' },
    keywords: ['macos', 'pages', 'numbers', 'keynote', 'iwork', 'applescript'],
  };
  const manifestJson = `${JSON.stringify(manifest, null, 2)}\n`;
  writeFileSync(join(dir, '.claude-plugin/plugin.json'), manifestJson);
  writeFileSync(join(dir, '.codex-plugin/plugin.json'), manifestJson);

  // The three slash commands, with ${CLAUDE_PROJECT_DIR} frozen to this
  // checkout — see skills.ts for why that substitution is not optional.
  const skills = installSkillsInto(join(dir, 'skills')).map((s) => s.name);

  const serverBundled = existsSync(server);
  if (serverBundled) {
    const target = join(dir, 'server');
    mkdirSync(target, { recursive: true });
    cpSync(dirname(server), target, { recursive: true });

    writeFileSync(
      join(dir, '.mcp.json'),
      `${JSON.stringify(
        {
          etch: {
            command: 'node',
            args: ['${CLAUDE_PLUGIN_ROOT}/server/server.js'],
            env: { ETCH_ROOT: repoRoot() },
          },
        },
        null,
        2,
      )}\n`,
    );
  }

  writeFileSync(
    join(dir, 'README.md'),
    [
      '# Etch — plugin Claude Code / Codex',
      '',
      '**Répertoire généré.** Ne pas éditer à la main : `etch setup --only plugin` le réécrit',
      'entièrement à partir de `.claude/skills/` et du bundle MCP.',
      '',
      'Il apporte trois commandes — `/etch_pages`, `/etch_numbers`, `/etch_keynote` — et le',
      'serveur MCP qui expose les mêmes opérations sous forme d\'outils.',
      '',
    ].join('\n'),
  );

  return { dir, skills, serverBundled };
}

/** The marketplace manifest that points at `./plugin`. Written at the repo root. */
export function marketplaceManifest(): string {
  return `${JSON.stringify(
    {
      name: MARKETPLACE_NAME,
      description: 'Etch — pilote Pages, Numbers et Keynote en local sur macOS.',
      owner: { name: 'Etch' },
      plugins: [
        {
          name: PLUGIN_NAME,
          description:
            'Drive Apple Pages, Numbers and Keynote on macOS through Apple Events — locate first, then change only what was located.',
          category: 'productivity',
          // A bare relative path is the only form the marketplace schema
          // accepts for a plugin living in the same repository — the
          // `{source, path}` object form is rejected by `claude plugin validate`.
          source: './plugin',
        },
      ],
    },
    null,
    2,
  )}\n`;
}

/**
 * Write the marketplace manifest in both conventions.
 * `.claude-plugin/` is what Claude Code reads; `.agents/plugins/` is the
 * cross-agent location Codex uses. Same bytes, two readers.
 */
export function writeMarketplaces(): string[] {
  const root = repoRoot();
  const body = marketplaceManifest();
  const targets = [join(root, '.claude-plugin/marketplace.json'), join(root, '.agents/plugins/marketplace.json')];
  for (const target of targets) {
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, body);
  }
  return targets;
}
