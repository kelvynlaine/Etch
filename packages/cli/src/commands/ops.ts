/**
 * `etch ops` — operation discovery, and the generator behind the skills'
 * reference.md.
 *
 * The markdown form is not a convenience: it is how the skill documentation is
 * kept honest. `npm run check:docs` asserts the checked-in reference.md is
 * byte-identical to fresh output, so the docs cannot describe tools that no
 * longer exist.
 */

import { ALL_APPS, describeOperation, listOperations, type AppId, type AnyOperation } from '@etch/core';

import { printJson } from '../output.ts';
import { renderReference } from '../reference.ts';

export interface OpsOptions {
  json: boolean;
  markdown: boolean;
  app?: string | undefined;
}

export function selectOperations(app?: string): AnyOperation[] {
  const all = listOperations();
  if (!app) return all;
  if (!(ALL_APPS as readonly string[]).includes(app)) {
    return [];
  }
  return all.filter((op) => op.app === app || op.app === 'shared');
}

export function listOps(options: OpsOptions): number {
  const ops = selectOperations(options.app);

  if (options.markdown) {
    process.stdout.write(renderReference(ops, options.app as AppId | undefined));
    return 0;
  }

  if (options.json) {
    printJson(ops.map(describeOperation));
    return 0;
  }

  const width = Math.max(...ops.map((op) => op.id.length), 10);
  for (const op of ops) {
    const family = op.family === 'locate' ? 'locate' : 'mutate';
    process.stdout.write(`${op.id.padEnd(width)}  ${family.padEnd(6)}  ${op.description}\n`);
  }
  return 0;
}
