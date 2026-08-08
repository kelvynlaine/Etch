#!/usr/bin/env node
/**
 * Bundle each surface to a single file with esbuild.
 *
 * Single-file output is not a micro-optimisation. MCPB bundles require
 * node_modules to be shipped inside the .mcpb, and a `workspace:*` link to
 * @etch/core does not survive `npm install --omit=dev` into a staging
 * directory. Bundling removes node_modules from the equation entirely. It also
 * cuts ~60ms of module resolution off every `etch run` the Claude Code skill
 * makes, which is worth having on a command invoked in a loop.
 *
 * The automation scripts are copied, not bundled: they are fed to osascript as
 * text, and keeping them on disk means `ETCH_DEV=1` hot-reload works.
 */

import { cpSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import * as esbuild from 'esbuild';

const root = dirname(dirname(fileURLToPath(import.meta.url)));

const TARGETS = [
  { name: 'cli', entry: 'packages/cli/src/etch.ts', out: 'packages/cli/dist/etch.js', banner: true },
  { name: 'mcp', entry: 'packages/mcp/src/server.ts', out: 'packages/mcp/dist/server.js', banner: false },
  { name: 'http', entry: 'packages/http/src/serve.ts', out: 'packages/http/dist/serve.js', banner: false },
];

/** Where each bundle expects to find the automation scripts at runtime. */
const SCRIPTS_SRC = join(root, 'packages/core/src/osa');

async function buildTarget({ name, entry, out, banner }) {
  const outfile = join(root, out);
  const outdir = dirname(outfile);
  rmSync(outdir, { recursive: true, force: true });
  mkdirSync(outdir, { recursive: true });

  await esbuild.build({
    entryPoints: [join(root, entry)],
    outfile,
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node20',
    sourcemap: 'linked',
    // Node 24 ships fetch/AbortController; nothing here needs polyfilling.
    logLevel: 'warning',
    ...(banner ? { banner: { js: '#!/usr/bin/env node' } } : {}),
    // esbuild resolves .ts extensions in import specifiers natively.
    resolveExtensions: ['.ts', '.js', '.mjs', '.json'],
    define: { 'process.env.ETCH_BUILD': JSON.stringify(name) },
  });

  // Ship the automation scripts next to the bundle, in the exact layout
  // osa/loader.ts expects when it resolves relative to import.meta.url:
  //   <bundle dir>/scripts/**  and  <bundle dir>/preamble.jxa.js
  cpSync(join(SCRIPTS_SRC, 'scripts'), join(outdir, 'scripts'), { recursive: true });
  cpSync(join(SCRIPTS_SRC, 'preamble.jxa.js'), join(outdir, 'preamble.jxa.js'));

  return outfile;
}

const only = process.argv.slice(2).filter((a) => !a.startsWith('-'));

const built = [];
for (const target of TARGETS) {
  if (only.length > 0 && !only.includes(target.name)) continue;
  // Surfaces are added slice by slice; skip the ones not written yet.
  if (!existsSync(join(root, target.entry))) continue;
  built.push(await buildTarget(target));
}

// eslint-disable-next-line no-console
console.log(built.map((p) => `  ${p.replace(`${root}/`, '')}`).join('\n'));
