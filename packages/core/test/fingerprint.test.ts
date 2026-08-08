/**
 * The fingerprint hash exists in two places: TypeScript (ref/fingerprint.ts) and
 * JXA (osa/preamble.jxa.js). They must produce identical output — the JXA copy
 * is what lets locate/verify/heal/mutate happen in one Apple Event round trip,
 * and the TS copy is the reference implementation.
 *
 * This test runs the real preamble through osascript and compares. It is the
 * only guard against the two drifting apart.
 */

import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

import { HEAL_RADIUS, etchHash, healIndex, preview } from '../src/ref/fingerprint.ts';

const here = dirname(fileURLToPath(import.meta.url));
const PREAMBLE = join(here, '../src/osa/preamble.jxa.js');

const SAMPLES = [
  '',
  'a',
  'Titre',
  'Blanc basique',
  'Titre et pucesRésultats Q45',
  'Résultats Q4 — marge brute « record »',
  'Vierge0',
  '日本語のスライド',
  'emoji 🎯 and a "quote" and a \\backslash',
  'x'.repeat(500),
];

test('the JXA and TypeScript hashes agree', { skip: process.platform !== 'darwin' }, () => {
  const script = `${readFileSync(PREAMBLE, 'utf8')}
function main(args) {
  var out = [];
  for (var i = 0; i < args.samples.length; i++) out.push(etchHash(args.samples[i]));
  return out;
}`;

  const stdout = execFileSync('/usr/bin/osascript', ['-l', 'JavaScript', '-', JSON.stringify({ samples: SAMPLES })], {
    input: script,
    encoding: 'utf8',
  });

  const fromJxa = JSON.parse(stdout) as string[];
  const fromTs = SAMPLES.map(etchHash);

  assert.deepEqual(fromJxa, fromTs, 'preamble.jxa.js and ref/fingerprint.ts have drifted apart');
  for (const hash of fromTs) assert.match(hash, /^[0-9a-f]{8}$/);
});

test('hashes distinguish the inputs that matter', () => {
  // Different field boundaries must not collide: "AB"+"C" vs "A"+"BC".
  assert.notEqual(etchHash(['AB', 'C'].join('')), etchHash(['A', 'BC'].join('')));
  assert.notEqual(etchHash('Titre'), etchHash('Titre '));
  assert.equal(etchHash('Titre'), etchHash('Titre'));
});

test('preview collapses whitespace and clips', () => {
  assert.equal(preview('  a \n b\tc  ', 80), 'a b c');
  assert.equal(preview('abcdef', 3), 'abc');
  assert.equal(preview(null, 10), '');
  assert.equal(preview(undefined, 10), '');
});

test('healIndex: exact match wins', () => {
  const candidates = new Map([
    [1, 'aaaa'],
    [2, 'bbbb'],
    [3, 'cccc'],
  ]);
  assert.deepEqual(healIndex(2, 'bbbb', candidates), { status: 'exact', index: 2 });
});

test('healIndex: relocates a shifted element', () => {
  // The user inserted a slide at the top, so everything moved down one.
  const candidates = new Map([
    [1, 'new!'],
    [2, 'aaaa'],
    [3, 'bbbb'],
    [4, 'cccc'],
  ]);
  assert.deepEqual(healIndex(2, 'bbbb', candidates), { status: 'healed', index: 3 });
});

test('healIndex: searches both directions, nearest first', () => {
  const candidates = new Map([
    [1, 'target'],
    [5, 'other'],
  ]);
  assert.deepEqual(healIndex(3, 'target', candidates), { status: 'healed', index: 1 });
});

test('healIndex: gives up beyond the heal radius', () => {
  const candidates = new Map([[1, 'target']]);
  assert.deepEqual(healIndex(1 + HEAL_RADIUS + 1, 'target', candidates), { status: 'gone' });
});

test('healIndex: refuses to guess between identical neighbours', () => {
  // A run of freshly inserted blank slides all fingerprint the same. Picking the
  // nearest would be a coin flip presented as precision.
  const candidates = new Map([
    [1, 'same'],
    [2, 'different'],
    [3, 'same'],
  ]);
  const outcome = healIndex(2, 'same', candidates);
  assert.equal(outcome.status, 'ambiguous');
  assert.deepEqual((outcome as { matches: number[] }).matches.sort(), [1, 3]);
});

test('healIndex: no fingerprint means trust the index if it exists', () => {
  const candidates = new Map([[2, 'whatever']]);
  assert.deepEqual(healIndex(2, undefined, candidates), { status: 'exact', index: 2 });
  assert.deepEqual(healIndex(9, undefined, candidates), { status: 'gone' });
});
