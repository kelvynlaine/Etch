import assert from 'node:assert/strict';
import { test } from 'node:test';

import { EtchError } from '../src/errors.ts';
import { documentRef, formatRef, parseRef, requireApp, requireIndex } from '../src/ref/ref.ts';
import { parseItemRef, parseSlideRef, itemRef, slideRef } from '../src/apps/keynote/refs.ts';
import {
  itemRef as pagesItemRef,
  paragraphRef as pagesParagraphRef,
  parseParagraphRef as parsePagesParagraphRef,
} from '../src/apps/pages/refs.ts';
import {
  parseTableRef as parseNumbersTableRef,
  rangeRef as numbersRangeRef,
  tableRef as numbersTableRef,
} from '../src/apps/numbers/refs.ts';

test('round-trips a document ref', () => {
  const raw = documentRef('keynote', 'F59A2882-34F7');
  assert.equal(raw, 'keynote://F59A2882-34F7');
  const parsed = parseRef(raw);
  assert.equal(parsed.app, 'keynote');
  assert.equal(parsed.docId, 'F59A2882-34F7');
  assert.deepEqual(parsed.segments, []);
});

test('round-trips a slide ref with a fingerprint', () => {
  const raw = slideRef('DOC1', 3, 'a7f3c210');
  assert.equal(raw, 'keynote://DOC1/slide/3?v=a7f3c210');
  const target = parseSlideRef(raw);
  assert.deepEqual(target, { docId: 'DOC1', slideIndex: 3, fp: 'a7f3c210' });
});

test('an item ref carries both the item and slide fingerprints', () => {
  const raw = itemRef('DOC1', 3, 'textItem', 2, '1f0c9b44', '28433363');
  const target = parseItemRef(raw);
  assert.equal(target.docId, 'DOC1');
  assert.equal(target.slideIndex, 3);
  assert.equal(target.kind, 'textItem');
  assert.equal(target.itemIndex, 2);
  assert.equal(target.itemFp, '1f0c9b44');
  // A shifted slide and a shifted item are different failures with different
  // fixes, so both are verified independently.
  assert.equal(target.slideFp, '28433363');
});

test('localised names survive URL encoding', () => {
  // Sheet and table names are localised and routinely contain spaces and accents.
  const raw = formatRef({
    app: 'numbers',
    docId: 'D',
    segments: [
      { kind: 'sheet', index: 2, name: 'Feuille 1' },
      { kind: 'table', index: 1, name: 'Tableau évalué' },
      { kind: 'cell', address: 'B4' },
    ],
  });
  assert.equal(raw, 'numbers://D/sheet/2:Feuille%201/table/1:Tableau%20%C3%A9valu%C3%A9/cell/B4');

  const parsed = parseRef(raw);
  assert.deepEqual(parsed.segments, [
    { kind: 'sheet', index: 2, name: 'Feuille 1' },
    { kind: 'table', index: 1, name: 'Tableau évalué' },
    { kind: 'cell', address: 'B4' },
  ]);
});

test('cell addresses are normalised to upper case', () => {
  const parsed = parseRef('numbers://D/cell/b4');
  assert.equal(parsed.segments[0]?.address, 'B4');
});

test('rejects malformed refs with an actionable error', () => {
  for (const bad of ['', 'not-a-ref', 'excel://D/sheet/1', 'keynote://', 'keynote://D/slide/0', 'keynote://D/slide/x']) {
    assert.throws(
      () => parseRef(bad),
      (error: unknown) => error instanceof EtchError && error.code === 'BAD_REF',
      `expected ${JSON.stringify(bad)} to be rejected`,
    );
  }
});

test('rejects a ref for the wrong app', () => {
  assert.throws(
    () => requireApp(parseRef('pages://D/body/paragraph/1'), 'keynote'),
    (error: unknown) => error instanceof EtchError && error.code === 'BAD_REF',
  );
});

test('a document ref is not accepted where a slide ref is required', () => {
  assert.throws(
    () => parseSlideRef('keynote://DOC1'),
    (error: unknown) =>
      error instanceof EtchError && error.code === 'BAD_REF' && String(error.hint).includes('keynote_outline'),
  );
});

test('requireIndex names the locate tool to re-run', () => {
  assert.throws(
    () => requireIndex(parseRef('keynote://D'), 'slide', 'keynote_outline'),
    (error: unknown) => error instanceof EtchError && String(error.hint).includes('keynote_outline'),
  );
});

/* -------------------------------------------------------------------- Pages */

test('a Pages paragraph ref round-trips', () => {
  const raw = pagesParagraphRef('DOC2', 17, '91b0de44');
  assert.equal(raw, 'pages://DOC2/paragraph/17?v=91b0de44');
  assert.deepEqual(parsePagesParagraphRef(raw), { docId: 'DOC2', paragraphIndex: 17, fp: '91b0de44' });
});

test('a Pages item ref is refused when asked for a paragraph', () => {
  const raw = pagesItemRef('DOC2', 'textItem', 2, '1f0c9b44');
  assert.throws(() => parsePagesParagraphRef(raw), (error: unknown) => {
    assert.ok(error instanceof EtchError);
    assert.equal(error.code, 'BAD_REF');
    return true;
  });
});

/* ------------------------------------------------------------------ Numbers */

test('a Numbers table ref carries localised sheet and table names', () => {
  // The names are the healing mechanism, not decoration: they survive an index
  // change, which is the failure mode that actually happens.
  const raw = numbersTableRef('DOC3', 2, 'Feuille 1', 1, 'Tableau 1');
  assert.equal(raw, 'numbers://DOC3/sheet/2:Feuille%201/table/1:Tableau%201');
  const target = parseNumbersTableRef(raw);
  assert.equal(target.sheetIndex, 2);
  assert.equal(target.sheetName, 'Feuille 1');
  assert.equal(target.tableIndex, 1);
  assert.equal(target.tableName, 'Tableau 1');
  assert.equal(target.address, undefined);
});

test('a Numbers range ref keeps its A1 address, uppercased', () => {
  const raw = numbersRangeRef('DOC3', 1, 'Feuille 1', 1, 'Tableau 1', 'b2:d9');
  const target = parseNumbersTableRef(raw);
  assert.equal(target.address, 'B2:D9');
});

test('a bare Numbers document ref means the first table of the first sheet', () => {
  // Forcing a workbook_map call before every read of a single-table workbook
  // would be ceremony rather than safety.
  const target = parseNumbersTableRef('numbers://DOC3');
  assert.equal(target.sheetIndex, 1);
  assert.equal(target.tableIndex, 1);
  assert.equal(target.sheetName, undefined);
});
