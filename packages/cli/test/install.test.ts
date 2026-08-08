/**
 * The installer writes into files it does not own. These tests cover the two
 * pure functions that decide *what* gets written, because both have a failure
 * mode that is silent at install time and only bites later: a splice that is
 * not idempotent grows the user's ~/.zshrc on every run, and a skill whose
 * `${CLAUDE_PROJECT_DIR}` survives the copy points at the wrong directory the
 * moment Claude Code is launched from somewhere else.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { SHELL_BLOCK, hasBlock, readBlock, removeBlock, spliceBlock } from '../src/install/blocks.ts';
import { hasUnresolvedVariables, renderSkill } from '../src/install/skills.ts';

const RC = 'export PATH=/usr/local/bin:$PATH\n\n# opencode\nexport EDITOR=vim\n';
const BODY = 'etch() { node /Users/x/Etch/packages/cli/dist/etch.js "$@"; }';

test('spliceBlock appends a delimited block and finds it again', () => {
  const next = spliceBlock(RC, BODY);
  assert.ok(next.startsWith(RC.trimEnd()));
  assert.ok(hasBlock(next));
  assert.equal(readBlock(next), BODY);
});

test('spliceBlock is idempotent', () => {
  const once = spliceBlock(RC, BODY);
  assert.equal(spliceBlock(once, BODY), once);
});

test('spliceBlock replaces the body in place without disturbing the rest', () => {
  const once = spliceBlock(RC, BODY);
  const twice = spliceBlock(once, 'etch() { echo moved; }');
  assert.equal(readBlock(twice), 'etch() { echo moved; }');
  assert.ok(!twice.includes('/Users/x/Etch'));
  assert.ok(twice.includes('# opencode'));
  assert.equal((twice.match(/# >>> etch >>>/g) ?? []).length, 1);
});

test('removeBlock restores the original file', () => {
  assert.equal(removeBlock(spliceBlock(RC, BODY)), RC);
});

test('removeBlock is a no-op when there is no block', () => {
  assert.equal(removeBlock(RC), RC);
  assert.equal(hasBlock(RC), false);
});

test('spliceBlock handles an empty file', () => {
  const next = spliceBlock('', BODY);
  assert.equal(readBlock(next), BODY);
  assert.ok(next.startsWith(SHELL_BLOCK.begin));
});

test('a half-written block is not mistaken for a real one', () => {
  // A user who deleted the closing marker by hand must not have their file
  // truncated from the opening marker to the end.
  const broken = `${RC}${SHELL_BLOCK.begin}\n${BODY}\n`;
  assert.equal(hasBlock(broken), false);
  assert.equal(removeBlock(broken), broken);
});

test('renderSkill freezes CLAUDE_PROJECT_DIR in the body and in allowed-tools', () => {
  const source = [
    '---',
    'name: etch_pages',
    'allowed-tools: Bash(node ${CLAUDE_PROJECT_DIR}/packages/cli/dist/etch.js:*)',
    '---',
    'Run `node ${CLAUDE_PROJECT_DIR}/packages/cli/dist/etch.js run pages_document_map`.',
    '',
  ].join('\n');

  const rendered = renderSkill(source, '/Users/x/Etch');

  assert.equal(rendered.includes('${CLAUDE_PROJECT_DIR}'), false);
  assert.equal((rendered.match(/\/Users\/x\/Etch\/packages\/cli\/dist\/etch\.js/g) ?? []).length, 2);
  assert.equal(hasUnresolvedVariables(rendered), false);
});

test('hasUnresolvedVariables catches a skill that would break once installed', () => {
  assert.equal(hasUnresolvedVariables('node ${CLAUDE_PLUGIN_ROOT}/x'), true);
  assert.equal(hasUnresolvedVariables('node /abs/x "$@"'), false);
});
