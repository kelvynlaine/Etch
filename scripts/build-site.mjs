#!/usr/bin/env node
/**
 * Build the landing page.
 *
 * Two outputs from one source, because the page has two hosts with
 * incompatible rules:
 *
 *   site/index.html     a complete document, for GitHub Pages
 *   site/artifact.html  the same page as a fragment, for an artifact host that
 *                       supplies its own <head> and forbids external requests
 *
 * Both are fully self-contained — CSS and JS inlined, no CDN, no webfont. That
 * is not a limitation to work around: the page is set in Apple's own faces,
 * which every reader has, because Etch only runs on macOS.
 *
 * The operations list is injected from `etch ops --json`, for the same reason
 * the skills' reference.md is generated: a hand-maintained list of capabilities
 * is wrong within a week, and a page that lies about what the tool does is
 * worse than no page.
 */

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const SITE = join(root, 'site');
const SRC = join(SITE, 'src');
const CLI = join(root, 'packages/cli/dist/etch.js');
const TAILWIND = join(root, 'node_modules/.bin/tailwindcss');

const TITLE = 'Etch — piloter Pages, Numbers et Keynote en local sur macOS';
const DESCRIPTION =
  'Agent local qui pilote Pages, Numbers et Keynote par Apple Events, depuis Claude Code, Claude Desktop, Codex ou une API HTTP locale. Il localise l\'élément exact et ne modifie que celui-là.';
const URL = 'https://kelvynlaine.github.io/Etch/';

for (const [what, path] of [['le CLI', CLI], ['Tailwind', TAILWIND]]) {
  if (!existsSync(path)) {
    console.error(`${what} est introuvable (${path}).`);
    console.error('Lance `npm install && npm run build` d\'abord.');
    process.exit(1);
  }
}

/* ------------------------------------------------------------ operations */

const operations = JSON.parse(
  execFileSync('node', [CLI, 'ops', '--json'], {
    encoding: 'utf8',
    // A stray ETCH_APPS in the environment would silently truncate the page.
    env: { ...process.env, ETCH_APPS: '' },
  }),
).map(({ id, app, family, effect, title }) => ({ id, app, family, effect, title }));

/* ------------------------------------------------------------------ css */

const tmp = join(SITE, '.tailwind.css');
execFileSync(TAILWIND, ['--input', join(SRC, 'input.css'), '--output', tmp, '--minify'], {
  cwd: root,
  stdio: ['ignore', 'ignore', 'inherit'],
});
const css = readFileSync(tmp, 'utf8');
rmSync(tmp, { force: true });

/* ----------------------------------------------------------------- html */

const body = readFileSync(join(SRC, 'page.html'), 'utf8');
const js = readFileSync(join(SRC, 'page.js'), 'utf8');

// `</script>` inside a string literal would close the tag early; JSON.stringify
// does not escape it, so do it here.
const opsLiteral = JSON.stringify(operations).replace(/</g, '\\u003c');

const script = `const OPERATIONS = ${opsLiteral};\n${js}`;

const head = `<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${TITLE}</title>
<meta name="description" content="${DESCRIPTION}">
<meta name="color-scheme" content="light dark">
<meta property="og:type" content="website">
<meta property="og:title" content="${TITLE}">
<meta property="og:description" content="${DESCRIPTION}">
<meta property="og:url" content="${URL}">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="%230d1620"/><text x="16" y="23" font-family="Georgia,serif" font-size="20" font-weight="600" fill="%23e9ecf1" text-anchor="middle">E</text></svg>',
)}">`;

const fragment = `<style>${css}</style>\n${body}\n<script>${script}</script>\n`;

const document_ = `<!doctype html>
<html lang="fr">
<head>
${head}
<style>${css}</style>
</head>
<body>
${body}
<script>${script}</script>
</body>
</html>
`;

mkdirSync(SITE, { recursive: true });
writeFileSync(join(SITE, 'index.html'), document_);
writeFileSync(join(SITE, 'artifact.html'), fragment);

// GitHub Pages runs Jekyll by default, which would drop files it does not
// understand and mangle Liquid-looking braces. This turns it off.
writeFileSync(join(SITE, '.nojekyll'), '');

const kb = (s) => `${(Buffer.byteLength(s) / 1024).toFixed(1)} ko`;
console.log(`  site/index.html     ${kb(document_)}  (${operations.length} opérations)`);
console.log(`  site/artifact.html  ${kb(fragment)}`);
