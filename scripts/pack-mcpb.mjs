#!/usr/bin/env node
/**
 * Build the Claude Desktop extension: dist/etch-<version>.mcpb
 *
 * A .mcpb is a zip holding a manifest and the server. Two things make Etch's
 * simple to package, and both were deliberate choices made earlier:
 *
 *  - the MCP server is a single esbuild bundle, so there is no node_modules
 *    tree to ship and no workspace link to break;
 *  - the tool list in the manifest is generated from the same registry the
 *    server registers from, so it cannot drift — the same rule as the skills'
 *    reference.md.
 *
 * The one packaging-specific trap: Node decides ESM-vs-CommonJS from the
 * nearest package.json, and inside an installed extension there is none. The
 * bundle is therefore shipped as `.mjs`, which is unambiguous.
 */

import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const CLI = join(root, 'packages/cli/dist/etch.js');
const SERVER = join(root, 'packages/mcp/dist/server.js');
const STAGE = join(root, 'dist/mcpb');

const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const OUT = join(root, `dist/etch-${pkg.version}.mcpb`);

for (const [label, path] of [
  ['MCP server bundle', SERVER],
  ['etch CLI', CLI],
]) {
  if (!existsSync(path)) {
    console.error(`${label} not found at ${path} — run \`npm run build\` first.`);
    process.exit(1);
  }
}

/* ------------------------------------------------------------ tool list ---- */

const operations = JSON.parse(execFileSync('node', [CLI, 'ops', '--json'], { encoding: 'utf8' }));

// The manifest's tool descriptions are what Claude Desktop shows in its
// extension pane, not what the model reads (that comes from the live server),
// so a first sentence is enough and keeps the manifest legible.
const tools = operations.map((op) => ({
  name: op.id,
  description: op.description.split('. ')[0].replace(/\.$/, '') + '.',
}));

const byApp = operations.reduce((acc, op) => {
  acc[op.app] = (acc[op.app] ?? 0) + 1;
  return acc;
}, {});

/* ------------------------------------------------------------- manifest ---- */

const manifest = {
  manifest_version: '0.4',
  name: 'etch',
  display_name: 'Etch — Pages, Numbers, Keynote',
  version: pkg.version,
  description: 'Drive Apple Pages, Numbers and Keynote on this Mac through targeted, localised edits.',
  long_description: [
    'Etch gives Claude control of the iWork apps installed on this Mac, over Apple Events.',
    'Nothing leaves the machine and no third-party service is involved.',
    '',
    'Every edit is addressed rather than wholesale: a locate tool returns a reference to one',
    'slide, paragraph or cell range, and a mutate tool changes only that. References carry a',
    'content fingerprint, so an element that has shifted is relocated automatically, and one',
    'that has genuinely changed is refused rather than overwritten.',
    '',
    'iWork autosaves in place, so edits reach disk immediately. Every mutation reports the',
    'value it replaced and is logged to ~/.etch/logs/. Undo inside the app still works while',
    'the document stays open.',
    '',
    'Requires macOS with the iWork apps installed, and permission to control them',
    '(System Settings → Privacy & Security → Automation), which macOS asks for on first use.',
  ].join('\n'),
  author: { name: 'Kelvyn' },
  license: 'MIT',
  icon: 'icon.png',
  keywords: ['macos', 'iwork', 'keynote', 'pages', 'numbers', 'applescript', 'automation', 'local'],
  server: {
    type: 'node',
    entry_point: 'server/server.mjs',
    mcp_config: {
      command: 'node',
      args: ['${__dirname}/server/server.mjs'],
      env: {
        ETCH_APPS: '${user_config.apps}',
      },
    },
  },
  tools,
  tools_generated: false,
  compatibility: {
    platforms: ['darwin'],
    runtimes: { node: '>=20.0.0' },
  },
  user_config: {
    apps: {
      type: 'string',
      title: 'Apps to expose',
      description:
        `Comma-separated list of the iWork apps Etch should offer tools for: keynote, pages, numbers. ` +
        `All three means ${operations.length} tools; naming just one cuts that to about ` +
        `${(byApp.shared ?? 0) + Math.max(byApp.keynote ?? 0, byApp.pages ?? 0, byApp.numbers ?? 0)}, ` +
        `which makes the model's choice of tool sharper if you only ever use one app.`,
      default: 'keynote,pages,numbers',
      required: false,
    },
  },
};

/* ---------------------------------------------------------------- stage ---- */

rmSync(STAGE, { recursive: true, force: true });
mkdirSync(join(STAGE, 'server'), { recursive: true });

writeFileSync(join(STAGE, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);

// .mjs, not .js: with no package.json in an installed extension, Node reads a
// bare .js as CommonJS and the ESM bundle dies on its first `import`.
cpSync(SERVER, join(STAGE, 'server/server.mjs'));
cpSync(join(root, 'packages/mcp/dist/preamble.jxa.js'), join(STAGE, 'server/preamble.jxa.js'));
cpSync(join(root, 'packages/mcp/dist/scripts'), join(STAGE, 'server/scripts'), { recursive: true });
cpSync(join(root, 'assets/icon.png'), join(STAGE, 'icon.png'));

// The source map is a debugging aid worth ~1 MB; skip it in the shipped bundle.

/* ----------------------------------------------------------------- pack ---- */

const mcpb = join(root, 'node_modules/.bin/mcpb');
if (!existsSync(mcpb)) {
  console.error('@anthropic-ai/mcpb is not installed — run `npm install`.');
  process.exit(1);
}

execFileSync(mcpb, ['validate', join(STAGE, 'manifest.json')], { stdio: 'inherit' });
mkdirSync(dirname(OUT), { recursive: true });
execFileSync(mcpb, ['pack', STAGE, OUT], { stdio: 'inherit' });

console.log(`\n  ${OUT.replace(`${root}/`, '')} — ${tools.length} tools`);
