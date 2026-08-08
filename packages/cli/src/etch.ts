/**
 * `etch` — the command line surface.
 *
 * It is also the mechanism by which the Claude Code skills reach the shared
 * core: a SKILL.md cannot import TypeScript, so it shells out to this binary.
 * That is the whole reason this package exists — it is an adapter, not a fourth
 * product.
 */

import { parseArgs } from 'node:util';

import { EtchError, setLogSurface } from '@etch/core';

import { fail, note } from './output.ts';

const USAGE = `etch — drive Pages, Numbers and Keynote from the command line

Usage
  etch setup [--yes] [--json] [--mode plugin|manual]
             [--no-login] [--no-permissions] [--only <steps>] [--skip <steps>]
  etch status [--json]
  etch login
  etch permissions
  etch uninstall [--purge] [--json]
  etch doctor [--json] [--show-key] [--rotate-key] [--unlock]
  etch ops [--json] [--markdown] [--app <keynote|pages|numbers>]
  etch run <operation> --json '<input>'
  etch serve [--port <n>] [--host 127.0.0.1]
  etch eval --lang <jxa|applescript> (--file <path> | --code <src> | -)   [ETCH_DEV=1 only]

Common flags
  --json          Machine-readable output on stdout (the skills rely on this)
  -h, --help      Show this help

Setup steps (for --only / --skip)
  preflight build key permissions login plugin claude-code claude-desktop
  codex shell verify

Environment
  ETCH_ROOT       The Etch checkout, when it cannot be derived from this binary
  ETCH_API_KEY    Overrides the key in ~/.etch/config.json
  ETCH_APPS       Comma-separated allowlist, e.g. "keynote" — defaults to all three
  ETCH_DEV=1      Enables output-schema checks, script hot-reload and \`etch eval\`
  ETCH_DEBUG=1    Verbose diagnostics on stderr
`;

/** `--only a,b --only c` and `--only a --only b` mean the same thing. */
function splitList(values: string[]): string[] {
  return values
    .flatMap((value) => value.split(','))
    .map((value) => value.trim())
    .filter(Boolean);
}

async function main(argv: string[]): Promise<number> {
  setLogSurface('cli');

  const [command, ...rest] = argv;

  if (!command || command === '--help' || command === '-h' || command === 'help') {
    process.stdout.write(USAGE);
    return command ? 0 : 1;
  }

  switch (command) {
    case 'setup':
    case 'install': {
      const { values } = parseArgs({
        args: rest,
        options: {
          json: { type: 'boolean', default: false },
          yes: { type: 'boolean', default: false },
          // parseArgs has no --no-x negation, so the opt-outs are their own flags.
          'no-login': { type: 'boolean', default: false },
          'no-permissions': { type: 'boolean', default: false },
          mode: { type: 'string', default: 'plugin' },
          only: { type: 'string', multiple: true, default: [] },
          skip: { type: 'string', multiple: true, default: [] },
        },
        allowPositionals: false,
      });
      if (values.mode !== 'plugin' && values.mode !== 'manual') {
        throw new EtchError('BAD_ARG', `--mode must be "plugin" or "manual" (got ${values.mode}).`);
      }
      const { setup } = await import('./commands/setup.ts');
      return setup({
        json: values.json === true,
        yes: values.yes === true,
        login: values['no-login'] !== true,
        permissions: values['no-permissions'] !== true,
        mode: values.mode,
        // Accept both `--only a --only b` and `--only a,b`.
        only: splitList(values.only as string[]),
        skip: splitList(values.skip as string[]),
      });
    }

    case 'status': {
      const { values } = parseArgs({
        args: rest,
        options: { json: { type: 'boolean', default: false } },
        allowPositionals: false,
      });
      const { status } = await import('./commands/status.ts');
      return status({ json: values.json === true });
    }

    case 'login': {
      const { setup } = await import('./commands/setup.ts');
      return setup({
        json: false,
        yes: true,
        login: true,
        permissions: false,
        mode: 'plugin',
        only: ['login'],
        skip: [],
      });
    }

    case 'permissions': {
      const { setup } = await import('./commands/setup.ts');
      return setup({
        json: false,
        yes: true,
        login: false,
        permissions: true,
        mode: 'plugin',
        only: ['permissions'],
        skip: [],
      });
    }

    case 'uninstall': {
      const { values } = parseArgs({
        args: rest,
        options: {
          json: { type: 'boolean', default: false },
          purge: { type: 'boolean', default: false },
        },
        allowPositionals: false,
      });
      const { uninstall } = await import('./commands/uninstall.ts');
      return uninstall({ json: values.json === true, purge: values.purge === true });
    }

    case 'doctor': {
      const { values } = parseArgs({
        args: rest,
        options: {
          json: { type: 'boolean', default: false },
          'show-key': { type: 'boolean', default: false },
          'rotate-key': { type: 'boolean', default: false },
          unlock: { type: 'boolean', default: false },
        },
        allowPositionals: false,
      });
      const { doctor } = await import('./commands/doctor.ts');
      return doctor({
        json: values.json === true,
        showKey: values['show-key'] === true,
        rotate: values['rotate-key'] === true,
        unlock: values.unlock === true,
      });
    }

    case 'ops': {
      const { values } = parseArgs({
        args: rest,
        options: {
          json: { type: 'boolean', default: false },
          markdown: { type: 'boolean', default: false },
          format: { type: 'string' },
          app: { type: 'string' },
        },
        allowPositionals: false,
      });
      const { listOps } = await import('./commands/ops.ts');
      return listOps({
        json: values.json === true,
        markdown: values.markdown === true || values.format === 'markdown',
        app: values.app,
      });
    }

    case 'run': {
      const { values, positionals } = parseArgs({
        args: rest,
        options: {
          json: { type: 'string' },
          input: { type: 'string' },
          pretty: { type: 'boolean', default: false },
          timeout: { type: 'string' },
        },
        allowPositionals: true,
      });
      const opId = positionals[0];
      if (!opId) {
        throw new EtchError('BAD_ARG', 'Missing operation name.', {
          hint: 'Usage: etch run <operation> --json \'{"...": "..."}\'. Run `etch ops` to list them.',
        });
      }
      const { runOp } = await import('./commands/run.ts');
      return runOp({
        opId,
        rawInput: values.json ?? values.input,
        pretty: values.pretty === true,
        ...(values.timeout ? { timeoutMs: Number.parseInt(values.timeout, 10) } : {}),
      });
    }

    case 'serve': {
      const { values } = parseArgs({
        args: rest,
        options: {
          port: { type: 'string' },
          host: { type: 'string' },
        },
        allowPositionals: false,
      });
      const { serve } = await import('./commands/serve.ts');
      return serve({
        ...(values.port ? { port: Number.parseInt(values.port, 10) } : {}),
        ...(values.host ? { host: values.host } : {}),
      });
    }

    case 'eval': {
      const { values } = parseArgs({
        args: rest,
        options: {
          lang: { type: 'string', default: 'jxa' },
          file: { type: 'string' },
          code: { type: 'string' },
          args: { type: 'string', multiple: true, default: [] },
          timeout: { type: 'string', default: '15000' },
        },
        allowPositionals: true,
      });
      if (values.lang !== 'jxa' && values.lang !== 'applescript') {
        throw new EtchError('BAD_ARG', `--lang must be "jxa" or "applescript" (got ${values.lang}).`);
      }
      const { evalScript } = await import('./commands/evalScript.ts');
      return evalScript({
        lang: values.lang,
        file: values.file,
        code: values.code,
        args: values.args as string[],
        deadlineMs: Number.parseInt(values.timeout as string, 10),
      });
    }

    default:
      note(`Unknown command: ${command}\n`);
      process.stdout.write(USAGE);
      return 1;
  }
}

const wantsJson = process.argv.includes('--json') || process.argv.includes('--pretty');

main(process.argv.slice(2))
  .then((code) => {
    process.exitCode = code;
  })
  .catch((error: unknown) => fail(error, wantsJson));
