/**
 * `etch setup` — the one command a new user runs.
 *
 * It exists because the alternative is a README with eleven manual steps, and
 * an eleven-step README is a broken install for most people. Everything it does
 * is idempotent and reversible: re-running it is the supported way to repair a
 * half-finished install, and `etch uninstall` undoes it.
 *
 * It writes into files it does not own (~/.zshrc, ~/.codex/config.toml, the
 * Claude Code user config). Every one of those gets a marker-delimited block
 * and a .bak-etch copy first — see install/blocks.ts.
 */

import { createInterface } from 'node:readline/promises';

import { detectEnvironment } from '../install/env.ts';
import { CLAUDE_SKILLS_DIR, CODEX_CONFIG, SHELL_RC_CANDIDATES, repoRoot } from '../install/paths.ts';
import { STEPS, STEP_IDS, type SetupContext, type StepResult } from '../install/steps.ts';
import { bold, cyan, dim, green, note, printJson, red, yellow } from '../output.ts';

export interface SetupOptions {
  json: boolean;
  yes: boolean;
  login: boolean;
  permissions: boolean;
  mode: 'plugin' | 'manual';
  /** Run only these step ids. */
  only: string[];
  /** Run everything except these step ids. */
  skip: string[];
}

export async function setup(options: SetupOptions): Promise<number> {
  const unknown = [...options.only, ...options.skip].filter((id) => !STEP_IDS.includes(id));
  if (unknown.length > 0) {
    note(`${red('✗')} Étape inconnue : ${unknown.join(', ')}`);
    note(`  ${dim('étapes :')} ${STEP_IDS.join(', ')}`);
    return 1;
  }

  const steps = STEPS.filter(
    (step) => (options.only.length === 0 || options.only.includes(step.id)) && !options.skip.includes(step.id),
  );

  const interactive = process.stdin.isTTY === true && !options.json;

  // Only announce what this particular run will touch: a `--only plugin` that
  // claims it is about to edit ~/.zshrc is a lie, and the whole point of the
  // preamble is that the user can trust it before saying yes.
  const willTouch: Array<[string, string]> = [
    ['key', '~/.etch/config.json — la clé de l\'API HTTP locale'],
    ['permissions', 'Réglages macOS — les dialogues d\'automatisation pour Pages, Numbers et Keynote'],
    ['login', 'Le compte de l\'agent — redirection navigateur, aucun mot de passe ne transite par Etch'],
    ['plugin', `${repoRoot()}/plugin — paquet généré`],
    ['claude-code', `Claude Code — plugin ou skills au niveau utilisateur (${CLAUDE_SKILLS_DIR})`],
    ['claude-desktop', 'Claude Desktop — construit le .mcpb et ouvre sa fenêtre d\'installation'],
    ['codex', `Codex — ${CODEX_CONFIG} (bloc délimité) et ~/.codex/skills`],
    ['shell', `${SHELL_RC_CANDIDATES[0]} — la fonction \`etch\` (bloc délimité, sauvegarde .bak-etch)`],
  ].filter(([id]) => steps.some((step) => step.id === id)) as Array<[string, string]>;

  if (!options.json) {
    note(`${bold('Etch')} ${dim('installation')}`);
    note('');
    note(`  ${dim('dépôt')}   ${repoRoot()}`);
    note(`  ${dim('étapes')}  ${steps.map((s) => s.id).join(' → ')}`);
    if (willTouch.length > 0) {
      note('');
      note(bold('Ce que cette commande va modifier'));
      for (const [, line] of willTouch) note(`  ${dim('·')} ${line}`);
    }
    note('');
  }

  if (interactive && !options.yes) {
    const rl = createInterface({ input: process.stdin, output: process.stderr });
    const answer = (await rl.question(`${bold('Continuer ?')} [O/n] `)).trim().toLowerCase();
    rl.close();
    if (answer !== '' && !answer.startsWith('o') && !answer.startsWith('y')) {
      note('Annulé. Rien n\'a été modifié.');
      return 1;
    }
    note('');
  }

  const ctx: SetupContext = {
    env: detectEnvironment(),
    yes: options.yes || !interactive,
    login: options.login,
    permissions: options.permissions,
    mode: options.mode,
  };

  const results: StepResult[] = [];
  for (const step of steps) {
    // A step can take a minute (npm build, an MCPB pack); say what is running,
    // then erase the line so it does not collide with the result.
    if (!options.json && process.stderr.isTTY) process.stderr.write(`${dim('\u2026')} ${step.title}\u001b[0K\r`);
    let result: StepResult;
    try {
      result = await step.run(ctx);
    } catch (error) {
      result = {
        id: step.id,
        title: step.title,
        status: 'failed',
        message: error instanceof Error ? error.message : String(error),
        details: [],
      };
    }
    results.push(result);
    if (!options.json) renderStep(result);

    // A broken environment or a failed build makes every later step meaningless
    // and its errors misleading, so stop rather than cascade.
    if (result.status === 'failed' && (step.id === 'preflight' || step.id === 'build')) break;
  }

  const failed = results.filter((r) => r.status === 'failed');
  const warned = results.filter((r) => r.status === 'warned');

  if (options.json) {
    printJson({ ok: failed.length === 0, root: repoRoot(), steps: results });
    return failed.length === 0 ? 0 : 1;
  }

  note('');
  if (failed.length > 0) {
    note(`${red('✗')} ${failed.length} étape(s) en échec : ${failed.map((r) => r.id).join(', ')}`);
    return 1;
  }
  if (warned.length > 0) {
    note(`${yellow('!')} Installé, avec ${warned.length} avertissement(s) : ${warned.map((r) => r.id).join(', ')}`);
  } else {
    note(`${green('✓')} Etch est installé.`);
  }
  // Only worth printing after a run that actually wired something up; after
  // `--only plugin` it would be four lines of advice about work not done.
  if (steps.some((step) => step.id === 'claude-code' || step.id === 'shell')) renderNextSteps();
  return 0;
}

function renderStep(result: StepResult): void {
  const mark =
    result.status === 'done'
      ? green('✓')
      : result.status === 'skipped'
        ? dim('○')
        : result.status === 'warned'
          ? yellow('!')
          : red('✗');
  note(`${mark} ${bold(result.title.padEnd(20))} ${result.message}`);
  for (const line of result.details) note(`  ${dim(line)}`);
}

function renderNextSteps(): void {
  note('');
  note(bold('Et maintenant'));
  note(`  ${dim('1.')} Recharge ton shell : ${cyan(`source ${SHELL_RC_CANDIDATES[0]}`)} (ou ouvre un onglet)`);
  note(`  ${dim('2.')} Vérifie : ${cyan('etch doctor')}`);
  note(`  ${dim('3.')} Dans Claude Code, tape ${cyan('/etch_pages')}, ${cyan('/etch_numbers')} ou ${cyan('/etch_keynote')}`);
  note(`  ${dim('4.')} Dans Claude Desktop, valide la fenêtre d'installation puis redémarre l'app`);
  note('');
  note(`  ${dim('État à tout moment :')} ${cyan('etch status')}   ${dim('· Désinstallation :')} ${cyan('etch uninstall')}`);
}
