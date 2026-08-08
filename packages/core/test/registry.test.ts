/**
 * Invariants that hold across the whole registry. These catch the kind of drift
 * that only shows up in a client months later: a tool whose description is too
 * long to be useful, a destructive operation advertised as safe, a locate tool
 * with no bound on how much it can return.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { EtchError, annotationsFor, executeOperation, listOperations } from '../src/index.ts';
import { ColorSchema, PosixPathSchema, rgb16ToHex } from '../src/schema/common.ts';
import { classifyOsaFailure, parseAeCode } from '../src/errors.ts';

const operations = listOperations();

test('operations are registered', () => {
  assert.ok(operations.length >= 16, `only ${operations.length} operations`);
});

test('all three apps are covered, each with both families', () => {
  // A slice that shipped locate tools but no mutate tools (or the reverse) is
  // half an app, and the failure is silent from any single surface.
  for (const app of ['keynote', 'pages', 'numbers'] as const) {
    const mine = operations.filter((op) => op.app === app);
    assert.ok(
      mine.some((op) => op.family === 'locate'),
      `${app} has no locate operation`,
    );
    assert.ok(
      mine.some((op) => op.family === 'mutate'),
      `${app} has no mutate operation`,
    );
  }
});

test('ids are unique, snake_case, and app-prefixed', () => {
  const ids = operations.map((op) => op.id);
  assert.equal(new Set(ids).size, ids.length, 'duplicate operation id');
  for (const op of operations) {
    assert.match(op.id, /^[a-z][a-z0-9_]{2,63}$/, op.id);
    const prefix = op.app === 'shared' ? 'etch_' : `${op.app}_`;
    assert.ok(op.id.startsWith(prefix), `${op.id} should start with ${prefix}`);
  }
});

test('descriptions are present and short enough to keep tool listings cheap', () => {
  for (const op of operations) {
    assert.ok(op.description.length > 40, `${op.id} description is too thin`);
    assert.ok(op.description.length < 400, `${op.id} description is ${op.description.length} chars`);
    assert.ok(op.title.length > 0 && op.title.length < 60, op.id);
  }
});

test('annotations are derived consistently from effect', () => {
  for (const op of operations) {
    const annotations = annotationsFor(op);
    assert.equal(annotations.readOnlyHint, op.effect === 'read', op.id);
    // Everything Etch does is local; nothing reaches an open world.
    assert.equal(annotations.openWorldHint, false, op.id);
    if (annotations.readOnlyHint) {
      assert.equal(annotations.destructiveHint, false, op.id);
      assert.equal(annotations.idempotentHint, true, op.id);
    }
  }
});

test('locate operations never write, mutate operations never claim to be read-only', () => {
  for (const op of operations) {
    if (op.family === 'locate') assert.equal(op.effect, 'read', `${op.id} locates but has effect ${op.effect}`);
    if (op.family === 'mutate') assert.notEqual(op.effect, 'read', `${op.id} mutates but claims read`);
  }
});

test('deleting a slide is advertised as destructive', () => {
  const arrange = operations.find((op) => op.id === 'keynote_arrange_slides');
  assert.ok(arrange);
  assert.equal(annotationsFor(arrange).destructiveHint, true);
});

test('every locate operation that touches document content bounds its output', () => {
  // The whole point of the locate/mutate split is that locating is cheap. A
  // locate tool over document content with no cap would quietly reintroduce
  // "read the whole document".
  //
  // These are exempt because what they return is metadata of naturally fixed
  // size — the installed themes, the open documents, a document's counts — not
  // content that grows with the document. Capping them would be actively
  // harmful: a truncated theme list is how a model ends up guessing a name.
  const METADATA_ONLY = new Set(['etch_list_documents', 'etch_list_themes', 'pages_document_map']);
  const BOUND_KEYS = ['limit', 'previewChars', 'maxChars', 'maxCells'];

  const unbounded: string[] = [];
  for (const op of operations.filter((o) => o.family === 'locate' && !METADATA_ONLY.has(o.id))) {
    const shape = (op.input as unknown as { shape?: Record<string, unknown> }).shape ?? {};
    const keys = Object.keys(shape);
    if (!BOUND_KEYS.some((k) => keys.includes(k))) unbounded.push(op.id);
  }
  assert.deepEqual(unbounded, [], `unbounded locate operations: ${unbounded.join(', ')}`);
});

test('every mutate operation takes a ref rather than acting on "the front document"', () => {
  for (const op of operations.filter((o) => o.family === 'mutate')) {
    const shape = (op.input as unknown as { shape?: Record<string, unknown> }).shape ?? {};
    const keys = Object.keys(shape);
    const addressed = keys.some((k) => k.endsWith('Ref')) || keys.includes('app') || keys.includes('path');
    assert.ok(addressed, `${op.id} has no way to address a target: ${keys.join(', ')}`);
  }
});

test('deadlines are sane, and the movie export gets a real budget', () => {
  for (const op of operations) {
    assert.ok(op.deadlineMs >= 5_000 && op.deadlineMs <= 1_800_000, `${op.id}: ${op.deadlineMs}ms`);
  }
  const exportOp = operations.find((op) => op.id === 'etch_export_document');
  // A 1080p Keynote render is minutes of real time; reporting failure while the
  // app quietly finishes is the worst outcome, so the ceiling is generous.
  assert.ok((exportOp?.deadlineMs ?? 0) >= 600_000);
});

test('only export and chart-and-position work use the AppleScript runner', () => {
  const applescript = operations.filter((op) => op.lang === 'applescript').map((op) => op.id).sort();
  assert.deepEqual(applescript, [
    'etch_export_document',
    'keynote_add_chart',
    'keynote_add_slide',
    'keynote_arrange_slides',
  ]);
});

test('colours convert hex to 16-bit and back', () => {
  assert.deepEqual(ColorSchema.parse('#ff0000'), [65535, 0, 0]);
  assert.deepEqual(ColorSchema.parse('#000'), [0, 0, 0]);
  assert.deepEqual(ColorSchema.parse('fff'), [65535, 65535, 65535]);
  assert.deepEqual(ColorSchema.parse([200, 30, 30]), [51400, 7710, 7710]);
  assert.equal(rgb16ToHex([65535, 0, 0]), '#ff0000');
  // iWork reads colours back as 0-1 floats; the JXA preamble rescales them, so
  // by the time they reach here they are 16-bit again.
  assert.equal(rgb16ToHex([0, 0, 65535]), '#0000ff');
  assert.throws(() => ColorSchema.parse('not-a-colour'));
});

test('paths must be absolute, and ~ is expanded', () => {
  assert.equal(PosixPathSchema.parse('/tmp/a.key'), '/tmp/a.key');
  assert.equal(PosixPathSchema.parse('/tmp//a//b/'), '/tmp/a/b');
  assert.equal(PosixPathSchema.parse('~/Documents/a.key'), `${process.env.HOME}/Documents/a.key`);
  // iWork apps are sandboxed and cannot resolve a relative path.
  assert.throws(() => PosixPathSchema.parse('relative/a.key'));
});

test('Apple Event failures are classified by code, never by message text', () => {
  // Verified on this machine: the messages come back localised.
  const french = 'execution error: Keynote a eu une erreur : Il est impossible d’obtenir l’objet. (-1728)';
  assert.equal(parseAeCode(french), -1728);
  const classified = classifyOsaFailure(french, { scriptId: 'test' });
  assert.equal(classified.code, 'STALE_REF');
  assert.ok(classified.hint);

  assert.equal(classifyOsaFailure('boom (-1743)', { scriptId: 't' }).code, 'TCC_DENIED');
  assert.equal(classifyOsaFailure('boom (-600)', { scriptId: 't' }).code, 'APP_NOT_RUNNING');
  assert.equal(classifyOsaFailure('boom (-1712)', { scriptId: 't' }).code, 'OSA_TIMEOUT');
  assert.equal(classifyOsaFailure('boom (-1700)', { scriptId: 't' }).code, 'BAD_ARG');
  // Unknown codes must degrade to something, not throw.
  assert.equal(classifyOsaFailure('boom (-99999)', { scriptId: 't' }).code, 'SCRIPT_ERROR');
  assert.equal(classifyOsaFailure('no code at all', { scriptId: 't' }).code, 'SCRIPT_ERROR');
});

test('an invented parameter is refused rather than dropped', async () => {
  // Zod strips unknown keys by default. Left alone, `position: 2` on an
  // operation that takes placement + anchorRef would vanish and the call would
  // report success while having done something else entirely.
  await assert.rejects(
    () => executeOperation('keynote_add_slide', { docRef: 'keynote://X', position: 2 }),
    (error: unknown) => {
      assert.ok(error instanceof EtchError);
      assert.equal(error.code, 'BAD_ARG');
      assert.match(error.message, /no parameter named "position"/);
      return true;
    },
  );
});
