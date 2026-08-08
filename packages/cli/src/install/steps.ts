/**
 * The installation steps.
 *
 * Each step is independent, idempotent, and reports one of four outcomes rather
 * than throwing: a machine without Codex must still get a complete Claude Code
 * install, so "not applicable here" is a normal result, not a failure. Only a
 * genuinely broken step returns `failed`, and `etch setup` exits non-zero on
 * those alone.
 */

import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { ALL_APPS, APPS, CONFIG_PATH, type AppId, ensureConfig, enabledApps } from '@etch/core';

import { SHELL_BLOCK, TOML_BLOCK, hasBlock, removeBlock, spliceBlock } from './blocks.ts';
import { type Environment, run, runInteractive } from './env.ts';
import { buildPlugin, writeMarketplaces } from './plugin.ts';
import {
  CLAUDE_DESKTOP_EXTENSIONS,
  CLAUDE_SKILLS_DIR,
  CODEX_CONFIG,
  CODEX_HOME,
  CODEX_SKILLS_DIR,
  MCPB_EXTENSION_ID,
  SHELL_RC_CANDIDATES,
  cliPath,
  mcpServerPath,
  nodePath,
  pluginDir,
  repoRoot,
} from './paths.ts';
import { installSkillsInto, listSourceSkills } from './skills.ts';

export type StepStatus = 'done' | 'skipped' | 'warned' | 'failed';

export interface StepResult {
  id: string;
  title: string;
  status: StepStatus;
  message: string;
  details: string[];
}

export interface SetupContext {
  env: Environment;
  /** Assume yes for every prompt. Always true when stdin is not a terminal. */
  yes: boolean;
  /** Run the interactive account sign-in when the agent is not authenticated. */
  login: boolean;
  /** `plugin` installs skills + MCP as one unit; `manual` registers them separately. */
  mode: 'plugin' | 'manual';
  /** Trigger the macOS automation prompts. Costs an app launch per app. */
  permissions: boolean;
}

export interface Step {
  id: string;
  title: string;
  run: (ctx: SetupContext) => Promise<StepResult> | StepResult;
}

const ok = (id: string, title: string, message: string, details: string[] = []): StepResult => ({
  id,
  title,
  status: 'done',
  message,
  details,
});
const skip = (id: string, title: string, message: string, details: string[] = []): StepResult => ({
  id,
  title,
  status: 'skipped',
  message,
  details,
});
const warn = (id: string, title: string, message: string, details: string[] = []): StepResult => ({
  id,
  title,
  status: 'warned',
  message,
  details,
});
const bad = (id: string, title: string, message: string, details: string[] = []): StepResult => ({
  id,
  title,
  status: 'failed',
  message,
  details,
});

/* ------------------------------------------------------------------ 1. preflight */

const preflight: Step = {
  id: 'preflight',
  title: 'Environnement',
  run() {
    const details: string[] = [
      `node ${process.version} · ${process.platform} ${process.arch}`,
      `dépôt ${repoRoot()}`,
    ];

    if (process.platform !== 'darwin') {
      return bad('preflight', 'Environnement', `Etch pilote iWork par Apple Events : macOS uniquement (ici ${process.platform}).`, details);
    }

    const major = Number.parseInt(process.version.slice(1).split('.')[0] ?? '0', 10);
    if (major < 20) {
      return bad('preflight', 'Environnement', `Node ${process.version} est trop ancien — il faut au moins Node 20.`, details);
    }

    const missing = ALL_APPS.filter((app) => !existsSync(APPS[app].appPath));
    if (missing.length === ALL_APPS.length) {
      return bad('preflight', 'Environnement', 'Aucune app iWork trouvée dans /Applications.', details);
    }
    if (missing.length > 0) {
      details.push(`absentes : ${missing.map((a) => APPS[a].displayName).join(', ')}`);
      return warn('preflight', 'Environnement', `${ALL_APPS.length - missing.length} app(s) iWork sur 3 installées.`, details);
    }

    details.push('Pages, Numbers et Keynote installés');
    return ok('preflight', 'Environnement', 'macOS, Node et iWork conformes.', details);
  },
};

/* ---------------------------------------------------------------------- 2. build */

const build: Step = {
  id: 'build',
  title: 'Compilation',
  run() {
    const cli = cliPath();
    const server = mcpServerPath();
    if (existsSync(cli) && existsSync(server)) {
      return skip('build', 'Compilation', 'Les bundles sont déjà là.', [cli, server]);
    }

    if (!existsSync(join(repoRoot(), 'node_modules'))) {
      return bad('build', 'Compilation', 'Dépendances absentes.', ['Lance `npm install` dans le dépôt, puis relance `etch setup`.']);
    }

    const built = run('npm', ['run', '--silent', 'build'], { timeoutMs: 180_000, cwd: repoRoot() });
    if (!built.ok) {
      return bad('build', 'Compilation', 'npm run build a échoué.', built.stderr.trim().split('\n').slice(-6));
    }
    return ok('build', 'Compilation', 'Bundles reconstruits.', [cli, server]);
  },
};

/* ------------------------------------------------------------------------ 3. key */

const apiKey: Step = {
  id: 'key',
  title: 'Clé API locale',
  run() {
    const { created } = ensureConfig();
    return ok(
      'key',
      'Clé API locale',
      created ? 'Clé générée.' : 'Clé déjà présente.',
      [
        `${CONFIG_PATH} (mode 0600)`,
        'Elle authentifie l\'API HTTP locale. Aucune clé Anthropic n\'est stockée par Etch.',
        'Affichage : `etch doctor --show-key` · rotation : `etch doctor --rotate-key`',
      ],
    );
  },
};

/* ---------------------------------------------------------------- 4. permissions */

/**
 * Trigger the macOS automation consent dialogs.
 *
 * There is no API to grant TCC and no way to ask for it silently: the only
 * thing that raises the prompt is a real Apple Event to the target app, sent by
 * the process that needs the grant. So we send the most trivial one there is,
 * with a long deadline because the dialog blocks until the user clicks.
 *
 * The grant is per *responsible process*, which is the trap worth naming: this
 * authorises the terminal you are in. Claude Desktop and Claude Code each ask
 * again on their own first call.
 */
const permissions: Step = {
  id: 'permissions',
  title: 'Permissions macOS',
  run(ctx) {
    if (!ctx.permissions) {
      return skip('permissions', 'Permissions macOS', 'Ignoré (--no-permissions).', [
        'Les dialogues apparaîtront à la première opération réelle.',
      ]);
    }

    const apps = enabledApps().filter((app) => existsSync(APPS[app].appPath));
    const details: string[] = [];
    let denied = 0;

    for (const app of apps) {
      const { displayName, bundleId } = APPS[app];
      // `get version` launches the app if needed and is the cheapest event that
      // still crosses the automation boundary.
      const probe = spawnSync(
        '/usr/bin/osascript',
        ['-e', `tell application id "${bundleId}" to get its version`],
        { encoding: 'utf8', timeout: 180_000 },
      );
      const stderr = (probe.stderr ?? '').trim();
      if (probe.status === 0) {
        details.push(`✓ ${displayName} ${(probe.stdout ?? '').trim()}`);
        continue;
      }
      denied++;
      // Classify by numeric code only — the message text is localised.
      const code = /\((-\d+)\)/.exec(stderr)?.[1];
      details.push(`✗ ${displayName}${code ? ` (${code})` : ''} — ${stderr.split('\n')[0] ?? 'refus'}`);
    }

    if (denied === 0) {
      return ok('permissions', 'Permissions macOS', `Automatisation accordée pour ${apps.length} app(s).`, details);
    }

    details.push(
      'Réglages Système › Confidentialité et sécurité › Automatisation › ton terminal → coche Pages, Numbers, Keynote.',
      'La permission est accordée par application appelante : Claude Desktop et Claude Code redemanderont chacun la leur.',
    );
    spawnSync('/usr/bin/open', ['x-apple.systempreferences:com.apple.preference.security?Privacy_Automation']);
    return warn('permissions', 'Permissions macOS', `${denied} app(s) non autorisée(s) — le panneau Réglages est ouvert.`, details);
  },
};

/* ---------------------------------------------------------------------- 5. login */

/**
 * Account sign-in.
 *
 * Etch itself needs no account — it talks to iWork, not to a model. What needs
 * one is the agent that drives it. So this step never handles a credential: it
 * hands the terminal to `claude auth login`, which opens the browser redirect
 * and stores the session in the OS keychain itself.
 */
const login: Step = {
  id: 'login',
  title: 'Connexion au compte',
  run(ctx) {
    const { claudeCode, codex } = ctx.env;
    const details: string[] = [];

    if (!claudeCode.present && !codex.present) {
      return skip('login', 'Connexion au compte', 'Ni Claude Code ni Codex ne sont installés.', [
        'Claude Code : npm install -g @anthropic-ai/claude-code',
      ]);
    }

    if (claudeCode.present) {
      if (claudeCode.loggedIn) {
        details.push(`✓ Claude Code — ${claudeCode.email ?? 'connecté'} (${claudeCode.authMethod ?? 'compte'})`);
      } else if (!ctx.login) {
        details.push('· Claude Code non connecté — lance `claude auth login` (ou `etch login`).');
      } else if (!process.stdin.isTTY) {
        details.push('· Claude Code non connecté — la redirection navigateur exige un vrai terminal : `etch login`.');
      } else {
        const code = runInteractive(claudeCode.path as string, ['auth', 'login']);
        details.push(code === 0 ? '✓ Claude Code — connexion effectuée.' : '✗ `claude auth login` a échoué.');
      }
    }

    if (codex.present) {
      if (codex.loggedIn) {
        details.push('✓ Codex — session présente (~/.codex/auth.json).');
      } else if (ctx.login && process.stdin.isTTY) {
        const code = runInteractive(codex.path as string, ['login']);
        details.push(code === 0 ? '✓ Codex — connexion effectuée.' : '✗ `codex login` a échoué.');
      } else {
        details.push('· Codex non connecté — lance `codex login`.');
      }
    }

    const failed = details.some((d) => d.startsWith('✗'));
    return failed
      ? warn('login', 'Connexion au compte', 'Une connexion n\'a pas abouti.', details)
      : ok('login', 'Connexion au compte', 'Comptes vérifiés.', details);
  },
};

/* --------------------------------------------------------------------- 6. plugin */

const plugin: Step = {
  id: 'plugin',
  title: 'Paquet plugin',
  run() {
    const built = buildPlugin();
    const marketplaces = writeMarketplaces();
    const details = [
      `${built.dir}`,
      `skills : ${built.skills.join(', ')}`,
      built.serverBundled ? 'serveur MCP embarqué' : 'serveur MCP absent — lance `npm run build`',
      ...marketplaces,
    ];
    return built.serverBundled
      ? ok('plugin', 'Paquet plugin', 'Plugin Claude Code / Codex généré.', details)
      : warn('plugin', 'Paquet plugin', 'Plugin généré sans serveur MCP.', details);
  },
};

/* ---------------------------------------------------------------- 7. claude code */

const claudeCodeStep: Step = {
  id: 'claude-code',
  title: 'Claude Code',
  run(ctx) {
    const info = ctx.env.claudeCode;
    if (!info.present) {
      return skip('claude-code', 'Claude Code', 'CLI `claude` introuvable.', [
        'npm install -g @anthropic-ai/claude-code, puis relance `etch setup`.',
      ]);
    }

    const claude = info.path as string;
    const details: string[] = [];

    if (ctx.mode === 'plugin') {
      const added = run(claude, ['plugin', 'marketplace', 'add', repoRoot(), '--scope', 'user'], { timeoutMs: 60_000 });
      // Re-adding an existing marketplace is not an error worth failing on.
      details.push(added.ok ? '✓ marketplace `etch` déclarée' : `· marketplace : ${firstLine(added.stderr || added.stdout)}`);

      const installed = run(claude, ['plugin', 'install', 'etch@etch', '--scope', 'user'], { timeoutMs: 120_000 });
      if (installed.ok) {
        details.push('✓ plugin `etch` installé (skills + serveur MCP)');
      } else {
        details.push(`✗ plugin : ${firstLine(installed.stderr || installed.stdout)}`);
        return fallbackManual(ctx, claude, details, 'Installation du plugin refusée, repli sur le mode manuel.');
      }
    } else {
      return fallbackManual(ctx, claude, details, 'Mode manuel demandé.');
    }

    details.push(`commandes : ${listSourceSkills().map((s) => `/${s.name}`).join(' · ')}`);
    return ok('claude-code', 'Claude Code', 'Plugin installé au niveau utilisateur.', details);
  },
};

/**
 * Skills copied into ~/.claude/skills + MCP server registered separately.
 * Used when the plugin route is unavailable, and deliberately never combined
 * with it: two registrations of the same server means every tool twice.
 */
function fallbackManual(_ctx: SetupContext, claude: string, details: string[], why: string): StepResult {
  details.push(`· ${why}`);

  const installed = installSkillsInto(CLAUDE_SKILLS_DIR);
  details.push(`✓ ${installed.length} skills → ${CLAUDE_SKILLS_DIR}`);

  // Idempotent by construction: remove before add, so a re-run cannot create a
  // second entry with a stale path.
  run(claude, ['mcp', 'remove', 'etch', '--scope', 'user'], { timeoutMs: 30_000 });
  const added = run(
    claude,
    ['mcp', 'add', 'etch', '--scope', 'user', '--', nodePath(), mcpServerPath()],
    { timeoutMs: 60_000 },
  );
  details.push(added.ok ? '✓ serveur MCP `etch` enregistré (scope user)' : `✗ mcp add : ${firstLine(added.stderr || added.stdout)}`);
  details.push(`commandes : ${installed.map((s) => `/${s.name}`).join(' · ')}`);

  return added.ok
    ? ok('claude-code', 'Claude Code', 'Skills et serveur MCP installés.', details)
    : warn('claude-code', 'Claude Code', 'Skills installés, enregistrement MCP à vérifier.', details);
}

/* ------------------------------------------------------------- 8. claude desktop */

const claudeDesktop: Step = {
  id: 'claude-desktop',
  title: 'Claude Desktop',
  run(ctx) {
    const info = ctx.env.claudeDesktop;
    if (!info.present) {
      return skip('claude-desktop', 'Claude Desktop', 'Claude Desktop n\'est pas installé.');
    }

    const details: string[] = [];
    let bundle: string | null = null;
    try {
      // pack:mcpb also rebuilds, which keeps the extension and the CLI on the
      // same code. Take the path from its `Output:` line; the surrounding
      // summary mentions the bare filename too, and matching that yields a
      // relative path that resolves against the wrong directory.
      const output = execFileSync('npm', ['run', '--silent', 'pack:mcpb'], {
        cwd: repoRoot(),
        encoding: 'utf8',
        timeout: 300_000,
      });
      const printed = /^Output:\s*(\/.+\.mcpb)\s*$/m.exec(output)?.[1];
      bundle = printed ?? resolve(repoRoot(), 'dist', `etch-${packageVersion()}.mcpb`);
    } catch (error) {
      return warn('claude-desktop', 'Claude Desktop', 'La construction du .mcpb a échoué.', [
        firstLine(error instanceof Error ? error.message : String(error)),
      ]);
    }

    if (info.extensionInstalled) {
      details.push(`extension déjà installée (v${info.extensionVersion ?? '?'}) — ${join(CLAUDE_DESKTOP_EXTENSIONS, MCPB_EXTENSION_ID)}`);
    }

    if (bundle && existsSync(bundle)) {
      details.push(bundle);
      // Opening the bundle hands it to Claude Desktop, which shows its own
      // install/update dialog. Writing into Claude Extensions/ directly would
      // bypass the app's own bookkeeping.
      spawnSync('/usr/bin/open', [bundle]);
      details.push('Claude Desktop ouvre sa fenêtre d\'installation — valide, puis redémarre l\'app.');
      return ok('claude-desktop', 'Claude Desktop', info.extensionInstalled ? 'Mise à jour proposée.' : 'Installation proposée.', details);
    }

    return warn('claude-desktop', 'Claude Desktop', 'Le .mcpb n\'a pas été trouvé après la construction.', details);
  },
};

/* ---------------------------------------------------------------------- 9. codex */

const codexStep: Step = {
  id: 'codex',
  title: 'Codex',
  run(ctx) {
    const info = ctx.env.codex;
    if (!info.present && !info.homeExists) {
      return skip('codex', 'Codex', 'Codex n\'est pas installé sur cette machine.');
    }

    const details: string[] = [];

    const installed = installSkillsInto(CODEX_SKILLS_DIR);
    details.push(`✓ ${installed.length} skills → ${CODEX_SKILLS_DIR}`);

    // Codex reads MCP servers from config.toml. Absolute paths on purpose: the
    // process it spawns does not inherit an interactive shell's PATH.
    mkdirSync(CODEX_HOME, { recursive: true });
    const current = existsSync(CODEX_CONFIG) ? readFileSync(CODEX_CONFIG, 'utf8') : '';
    if (current.length > 0 && !hasBlock(current, TOML_BLOCK)) {
      writeFileSync(`${CODEX_CONFIG}.bak-etch`, current);
      details.push(`sauvegarde ${CODEX_CONFIG}.bak-etch`);
    }
    const body = [
      '# Serveur MCP Etch — Pages, Numbers, Keynote (généré par `etch setup`)',
      '[mcp_servers.etch]',
      `command = ${JSON.stringify(nodePath())}`,
      `args = [${JSON.stringify(mcpServerPath())}]`,
      'startup_timeout_sec = 30',
      '',
      '[mcp_servers.etch.env]',
      `ETCH_ROOT = ${JSON.stringify(repoRoot())}`,
    ].join('\n');
    const next = spliceBlock(current, body, TOML_BLOCK);
    if (next !== current) {
      writeFileSync(CODEX_CONFIG, next);
      details.push(`✓ [mcp_servers.etch] → ${CODEX_CONFIG}`);
    } else {
      details.push(`· ${CODEX_CONFIG} déjà à jour`);
    }

    if (!info.present) {
      details.push('Le binaire `codex` est absent du PATH : la configuration est prête, elle s\'appliquera à l\'installation.');
      return warn('codex', 'Codex', 'Configuré, binaire absent.', details);
    }
    return ok('codex', 'Codex', 'Skills et serveur MCP configurés.', details);
  },
};

/* --------------------------------------------------------------------- 10. shell */

const shell: Step = {
  id: 'shell',
  title: 'Commande `etch`',
  run() {
    const target = SHELL_RC_CANDIDATES.find((candidate) => existsSync(candidate)) ?? SHELL_RC_CANDIDATES[0];
    if (!target) return warn('shell', 'Commande `etch`', 'Aucun fichier de démarrage de shell trouvé.');

    const current = existsSync(target) ? readFileSync(target, 'utf8') : '';
    const details: string[] = [target];

    // A function, not an alias: an alias only expands at the start of a command,
    // so it would break inside a script or a $(...) — which is exactly how the
    // documented examples capture a ref.
    const body = [
      `# Etch — pilote Pages, Numbers et Keynote depuis ${repoRoot()}`,
      '# Une fonction, pas un alias : un alias ne s\'étend qu\'en début de commande,',
      '# donc il casserait dans un script ou dans un $(...).',
      `etch() { ${JSON.stringify(nodePath())} ${JSON.stringify(cliPath())} "$@"; }`,
    ].join('\n');

    // An older hand-written definition still works (the last one wins) but it
    // will not follow a move of the checkout, so it is worth naming.
    const outside = removeBlock(current, SHELL_BLOCK);
    if (/^\s*(alias\s+etch=|etch\s*\(\)\s*\{)/m.test(outside)) {
      details.push('⚠︎ une définition `etch` antérieure existe hors du bloc géré — supprime-la pour éviter la confusion.');
    }

    if (!existsSync(`${target}.bak-etch`) && current.length > 0) {
      writeFileSync(`${target}.bak-etch`, current);
      details.push(`sauvegarde ${target}.bak-etch`);
    }

    const next = spliceBlock(current, body, SHELL_BLOCK);
    if (next === current) {
      details.push('déjà à jour');
      return ok('shell', 'Commande `etch`', 'Fonction shell déjà installée.', details);
    }
    writeFileSync(target, next);
    details.push('Recharge avec `source ' + target + '` (les nouveaux onglets l\'ont déjà).');
    return ok('shell', 'Commande `etch`', 'Fonction shell installée.', details);
  },
};

/* -------------------------------------------------------------------- 11. verify */

const verify: Step = {
  id: 'verify',
  title: 'Vérification',
  run(ctx) {
    const details: string[] = [];
    let bad_ = 0;

    const ops = run(nodePath(), [cliPath(), 'ops', '--json'], { timeoutMs: 30_000 });
    if (ops.ok) {
      try {
        details.push(`✓ ${(JSON.parse(ops.stdout) as unknown[]).length} opérations exposées`);
      } catch {
        details.push('✓ CLI opérationnel');
      }
    } else {
      bad_++;
      details.push(`✗ \`etch ops\` a échoué : ${firstLine(ops.stderr)}`);
    }

    if (ctx.env.claudeCode.present) {
      const list = run(ctx.env.claudeCode.path as string, ['mcp', 'list'], { timeoutMs: 60_000 });
      const line = list.stdout.split('\n').find((l) => l.includes('etch'));
      if (line) details.push(`✓ Claude Code : ${line.trim()}`);
      else details.push('· Claude Code : `etch` non listé par `claude mcp list` (redémarre la session).');
    }

    for (const dir of [CLAUDE_SKILLS_DIR, CODEX_SKILLS_DIR, join(pluginDir(), 'skills')]) {
      const present = listSourceSkills().filter((s) => existsSync(join(dir, s.name, 'SKILL.md')));
      if (present.length > 0) details.push(`✓ ${present.length} skills dans ${dir}`);
    }

    return bad_ === 0
      ? ok('verify', 'Vérification', 'Tout répond.', details)
      : warn('verify', 'Vérification', 'Une vérification a échoué.', details);
  },
};

function firstLine(text: string): string {
  return text.trim().split('\n')[0] ?? '';
}

/** The version the MCPB artefact is named after. */
function packageVersion(): string {
  try {
    return (
      (JSON.parse(readFileSync(join(repoRoot(), 'package.json'), 'utf8')) as { version?: string }).version ?? '0.0.0'
    );
  } catch {
    return '0.0.0';
  }
}

export const STEPS: Step[] = [
  preflight,
  build,
  apiKey,
  permissions,
  login,
  plugin,
  claudeCodeStep,
  claudeDesktop,
  codexStep,
  shell,
  verify,
];

export const STEP_IDS = STEPS.map((step) => step.id);

/** Which apps this install will drive — surfaced in the summary. */
export function targetApps(): readonly AppId[] {
  return enabledApps();
}
