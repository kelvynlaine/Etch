/* eslint-disable */
// Etch JXA preamble — prepended to every .jxa.js script before it reaches osascript.
//
// Contract enforced here so no individual script can get it wrong:
//   * the script body defines `function main(args)`;
//   * `run(argv)` parses argv[0] as JSON, calls main, and ALWAYS JSON.stringifies
//     the result. Returning a bare object from JXA prints an AppleScript record
//     ("a:1, b:x") which is not parseable — this preamble makes that impossible.
//   * console.log goes to stderr, so it is safe for diagnostics.
//   * errors thrown via etchFail() carry a machine-readable code that survives
//     osascript's localised error formatting.

function run(argv) {
  var args;
  try {
    args = argv && argv.length > 0 ? JSON.parse(argv[0]) : {};
  } catch (e) {
    throw new Error('ETCH:BAD_ARG:argv[0] was not valid JSON');
  }
  var result = main(args);
  return JSON.stringify(result === undefined ? null : result);
}

/** Throw an error Node can classify without parsing localised text. */
function etchFail(code, message, details) {
  var suffix = details ? ' ' + JSON.stringify(details) : '';
  throw new Error('ETCH:' + code + ':' + message + suffix);
}

/**
 * FNV-1a 32-bit. Deliberately not a crypto hash: it must be reimplementable
 * byte-for-byte in TypeScript (see ref/fingerprint.ts) so that a fingerprint
 * computed here matches one computed in Node. Keep the two in lockstep.
 */
function etchHash(str) {
  var h = 0x811c9dc5;
  for (var i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i) & 0xff;
    h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0;
    var hi = str.charCodeAt(i) >>> 8;
    if (hi) {
      h ^= hi;
      h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0;
    }
  }
  return ('0000000' + h.toString(16)).slice(-8);
}

/** Collapse whitespace and clip, so fingerprints and previews are stable and small. */
function etchPreview(value, max) {
  if (value === null || value === undefined) return '';
  var s = String(value).replace(/\s+/g, ' ').trim();
  return s.length > max ? s.slice(0, max) : s;
}

function etchApp(bundleId) {
  return Application(bundleId);
}

/** True when the app is running. Avoids launching an app just to ask it a question. */
function etchIsRunning(bundleId) {
  try {
    return Application(bundleId).running();
  } catch (e) {
    return false;
  }
}

/**
 * `document.file()` throws on a never-saved document. Every code path that
 * reports a path must go through this.
 */
function etchDocPath(doc) {
  try {
    var f = doc.file();
    if (!f) return null;
    var s = String(f);
    return s.indexOf('/') === 0 ? s : null;
  } catch (e) {
    return null;
  }
}

/** Bulk document listing: one Apple Event for ids, one for names, one for modified. */
function etchListDocs(app) {
  var ids, names, mods;
  try {
    ids = app.documents.id();
  } catch (e) {
    return [];
  }
  try {
    names = app.documents.name();
  } catch (e) {
    names = [];
  }
  try {
    mods = app.documents.modified();
  } catch (e) {
    mods = [];
  }
  var out = [];
  for (var i = 0; i < ids.length; i++) {
    out.push({
      id: String(ids[i]),
      index: i + 1,
      name: names[i] === undefined ? null : String(names[i]),
      modified: mods[i] === undefined ? null : Boolean(mods[i]),
      path: etchDocPath(app.documents[i]),
    });
  }
  return out;
}

/**
 * Resolve a document by its `id` property. Never `document 1` — with three
 * surfaces in flight, "the front document" is a race, not an address.
 */
function etchResolveDoc(app, docId) {
  var ids;
  try {
    ids = app.documents.id();
  } catch (e) {
    etchFail('APP_UNRESPONSIVE', 'Could not enumerate documents');
  }
  for (var i = 0; i < ids.length; i++) {
    if (String(ids[i]) === String(docId)) {
      return { doc: app.documents[i], index: i };
    }
  }
  etchFail('STALE_DOC', 'No open document with id ' + docId, { openDocumentCount: ids.length });
}

/**
 * Warn once before entangling an automated edit with the user's own unsaved work.
 *
 * Only fires when the document BOTH exists on disk AND has unsaved changes:
 * a never-saved document has nothing to entangle with. Node decides whether
 * this is the first Etch edit of the document and passes `force` accordingly —
 * see session.ts for why that matters.
 */
function etchGuardUnsaved(doc, force) {
  if (force) return;
  var modified = false;
  try {
    modified = Boolean(doc.modified());
  } catch (e) {
    return;
  }
  if (!modified) return;
  if (!etchDocPath(doc)) return;

  etchFail(
    'UNSAVED_CHANGES',
    'This document has unsaved changes of its own. iWork autosaves in place, so this edit would be committed to disk alongside them. Save the document first, or pass force:true to go ahead — later edits in this session will not ask again.',
  );
}

/** iWork wants a 16-bit RGB list. Callers always send us [r,g,b] already scaled. */
function etchApplyTextStyle(target, style) {
  if (!style) return;
  if (style.fontName) target.font = style.fontName;
  if (style.fontSize) target.size = style.fontSize;
  if (style.color) target.color = style.color;
}

/**
 * Read a text style back. iWork returns colours as 0-1 floats even though it
 * only accepts 16-bit integers on write, so we normalise to 16-bit here and let
 * Node turn that into hex.
 */
function etchReadTextStyle(target) {
  var style = {};
  try {
    style.fontName = String(target.font());
  } catch (e) {}
  try {
    style.fontSize = target.size();
  } catch (e) {}
  try {
    var c = target.color();
    if (c && c.length >= 3) {
      var scale = c[0] <= 1 && c[1] <= 1 && c[2] <= 1 ? 65535 : 1;
      style.color = [Math.round(c[0] * scale), Math.round(c[1] * scale), Math.round(c[2] * scale)];
    }
  } catch (e) {}
  return style;
}

/* ------------------------------------------------------- refs & healing ---- */

var ETCH_HEAL_RADIUS = 3;

/**
 * Decide which index the caller meant, given the fingerprints observed right
 * now. Mirrors healIndex() in ref/fingerprint.ts — keep the two in step; the
 * test suite pins them together.
 *
 * Healing happens here, inside the same Apple Event round trip as the mutation,
 * so nothing can shift between the check and the write.
 *
 * `fps` is 0-based; `recorded` is 1-based, the way iWork counts.
 */
function etchHeal(recorded, expected, fps) {
  var at = function (i) {
    return i >= 1 && i <= fps.length ? fps[i - 1] : undefined;
  };

  if (!expected) {
    return at(recorded) !== undefined ? { status: 'exact', index: recorded } : { status: 'gone' };
  }
  if (at(recorded) === expected) return { status: 'exact', index: recorded };

  var matches = [];
  for (var dist = 1; dist <= ETCH_HEAL_RADIUS; dist++) {
    var lo = recorded - dist;
    var hi = recorded + dist;
    if (at(lo) === expected) matches.push(lo);
    if (at(hi) === expected) matches.push(hi);
  }

  if (matches.length === 0) return { status: 'gone' };
  // Several indistinguishable candidates: refuse rather than flip a coin.
  if (matches.length > 1) return { status: 'ambiguous', matches: matches };
  return { status: 'healed', index: matches[0] };
}

/**
 * Turn a heal result into either an index to act on, or a thrown STALE_REF.
 * Sets `report.refHealed` / `report.previousIndex` so the caller can tell the
 * user their reference moved.
 */
function etchResolveIndex(heal, recorded, report, locateTool) {
  if (heal.status === 'exact') {
    report.refHealed = false;
    return heal.index;
  }
  if (heal.status === 'healed') {
    report.refHealed = true;
    report.previousIndex = recorded;
    return heal.index;
  }
  if (heal.status === 'ambiguous') {
    etchFail(
      'STALE_REF',
      'The element moved, and several nearby elements are now identical, so healing the reference would be a guess. Nothing was changed. Re-run ' +
        locateTool +
        ' to get a current reference.',
      { recordedIndex: recorded, candidates: heal.matches },
    );
  }
  etchFail(
    'STALE_REF',
    'The element that reference pointed at is no longer there, and nothing nearby matches it. Nothing was changed. Re-run ' +
      locateTool +
      ' to get a current reference.',
    { recordedIndex: recorded },
  );
}

/* ---------------------------------------------------- Keynote specifics ---- */

/**
 * Fingerprint every slide in one pass.
 *
 * What goes into the fingerprint is a balance, and the choice matters:
 *
 *  - The slide NUMBER is excluded. That is the entire point — the fingerprint
 *    has to survive an index shift, or healing is impossible.
 *  - Layout, title and item count are included. Together they identify a slide
 *    well enough to tell it apart from its neighbours.
 *  - Body text, presenter notes and the text of individual items are
 *    deliberately EXCLUDED. Including them makes fingerprints more unique but
 *    far too brittle: editing one text box would invalidate every slide ref the
 *    caller is holding, and every mutate would be followed by a re-locate.
 *
 * Uses nested plural accessors, which return one array per slide in a single
 * Apple Event (measured ~25x faster than a per-slide loop).
 */
function etchKeynoteSlideData(doc) {
  var layouts, titles, bodies, notes, texts, skipped;
  try {
    layouts = doc.slides.baseLayout.name();
  } catch (e) {
    layouts = [];
  }
  try {
    titles = doc.slides.defaultTitleItem.objectText();
  } catch (e) {
    titles = [];
  }
  try {
    bodies = doc.slides.defaultBodyItem.objectText();
  } catch (e) {
    bodies = [];
  }
  try {
    notes = doc.slides.presenterNotes();
  } catch (e) {
    notes = [];
  }
  try {
    texts = doc.slides.textItems.objectText();
  } catch (e) {
    texts = [];
  }
  try {
    skipped = doc.slides.skipped();
  } catch (e) {
    skipped = [];
  }

  var count = doc.slides.length;
  var rows = [];
  for (var i = 0; i < count; i++) {
    var layout = layouts[i] === undefined ? '' : String(layouts[i]);
    var title = etchPreview(titles[i], 64);
    var body = etchPreview(bodies[i], 64);
    var note = etchPreview(notes[i], 40);
    var itemTexts = texts[i] || [];

    rows.push({
      index: i + 1,
      layout: layout,
      title: title,
      body: body,
      notes: note,
      itemCount: itemTexts.length,
      skipped: skipped[i] === undefined ? false : Boolean(skipped[i]),
      // U+0001 separates the parts so "AB"+"C" cannot collide with "A"+"BC".
      fp: etchHash([layout, title, itemTexts.length].join('\u0001')),
    });
  }
  return rows;
}

/** Just the fingerprints, in index order, for healing. */
function etchKeynoteFingerprints(doc) {
  var rows = etchKeynoteSlideData(doc);
  var fps = [];
  for (var i = 0; i < rows.length; i++) fps.push(rows[i].fp);
  return fps;
}

/* ------------------------------------------------------ shared items ---- */

/**
 * The concrete item collections. `iWorkItems` is unusable in JXA — it reports
 * an undefined length and throws on `.class()` — so we walk the typed
 * collections, which also means we know each item's kind by construction.
 */
var ETCH_ITEM_COLLECTIONS = [
  ['shapes', 'shape'],
  ['textItems', 'textItem'],
  ['images', 'image'],
  ['tables', 'table'],
  ['charts', 'chart'],
  ['lines', 'line'],
  ['groups', 'group'],
  ['movies', 'movie'],
  ['audioClips', 'audioClip'],
];

function etchPluralFor(kind) {
  for (var i = 0; i < ETCH_ITEM_COLLECTIONS.length; i++) {
    if (ETCH_ITEM_COLLECTIONS[i][1] === kind) return ETCH_ITEM_COLLECTIONS[i][0];
  }
  etchFail('BAD_REF', 'Unknown item kind: ' + kind);
}

/**
 * Enumerate the items of a container (a Pages document or page, a Keynote
 * slide) with a fingerprint each. One Apple Event per property per collection,
 * never one per item.
 */
function etchListItems(container, previewChars) {
  var items = [];
  for (var k = 0; k < ETCH_ITEM_COLLECTIONS.length; k++) {
    var plural = ETCH_ITEM_COLLECTIONS[k][0];
    var kind = ETCH_ITEM_COLLECTIONS[k][1];
    var collection = container[plural];
    var count = 0;
    try {
      count = collection.length;
    } catch (e) {
      continue;
    }
    if (!count) continue;

    var texts = [], positions = [], widths = [], heights = [], locks = [];
    try { texts = collection.objectText(); } catch (e) {}
    try { positions = collection.position(); } catch (e) {}
    try { widths = collection.width(); } catch (e) {}
    try { heights = collection.height(); } catch (e) {}
    try { locks = collection.locked(); } catch (e) {}

    for (var i = 0; i < count; i++) {
      var text = texts[i] === undefined ? null : String(texts[i]);
      var pos = positions[i] || null;
      var w = widths[i] === undefined ? null : widths[i];
      var h = heights[i] === undefined ? null : heights[i];
      items.push({
        kind: kind,
        index: i + 1,
        fp: etchHash([kind, pos ? pos.x + ',' + pos.y : '', w, h, etchPreview(text, 48)].join('')),
        textPreview: text === null ? null : etchPreview(text, previewChars || 100),
        hasText: text !== null && text.length > 0,
        position: pos ? { x: pos.x, y: pos.y } : null,
        width: w,
        height: h,
        locked: locks[i] === undefined ? null : Boolean(locks[i]),
      });
    }
  }
  return items;
}

/** Fingerprints for one item collection, matching what etchListItems produced. */
function etchItemFingerprints(collection, kind) {
  var texts = [], positions = [], widths = [], heights = [];
  try { texts = collection.objectText(); } catch (e) { texts = []; }
  try { positions = collection.position(); } catch (e) {}
  try { widths = collection.width(); } catch (e) {}
  try { heights = collection.height(); } catch (e) {}

  var fps = [];
  var count = collection.length;
  for (var i = 0; i < count; i++) {
    var pos = positions[i] || null;
    fps.push(
      etchHash([
        kind,
        pos ? pos.x + ',' + pos.y : '',
        widths[i] === undefined ? null : widths[i],
        heights[i] === undefined ? null : heights[i],
        etchPreview(texts[i], 48),
      ].join('')),
    );
  }
  return fps;
}

/* ------------------------------------------------------ Pages specifics ---- */

/**
 * A Pages document only has body text when `document body` is true. In a
 * page-layout document there is none at all and every word lives inside a shape
 * or text box, so asking for paragraphs is meaningless.
 */
function etchPagesHasBody(doc) {
  try {
    return Boolean(doc.documentBody());
  } catch (e) {
    return false;
  }
}

function etchRequireBody(doc) {
  if (etchPagesHasBody(doc)) return;
  etchFail(
    'UNSUPPORTED',
    'This is a page-layout Pages document: it has no body text and therefore no paragraphs. Its text lives inside shapes and text boxes — use pages_list_items and pages_set_item_text instead.',
  );
}

/** All body paragraphs, in one Apple Event, with fingerprints. */
function etchPagesParagraphs(doc) {
  var texts;
  try {
    texts = doc.bodyText.paragraphs();
  } catch (e) {
    etchFail('UNSUPPORTED', 'Could not read the body text of this document.');
  }
  var rows = [];
  for (var i = 0; i < texts.length; i++) {
    var text = texts[i] === undefined ? '' : String(texts[i]);
    // Length plus a prefix: enough to tell paragraphs apart, and stable against
    // an edit further down the document.
    rows.push({
      index: i + 1,
      text: text,
      fp: etchHash([text.length, etchPreview(text, 64)].join('')),
    });
  }
  return rows;
}

function etchPagesParagraphFingerprints(doc) {
  var rows = etchPagesParagraphs(doc);
  var fps = [];
  for (var i = 0; i < rows.length; i++) fps.push(rows[i].fp);
  return fps;
}

/* ---------------------------------------------------- Numbers specifics ---- */

/** Resolve a sheet by 1-based index, healing from its name when the index moved. */
function etchResolveSheet(doc, index, name) {
  var names = doc.sheets.name();
  if (index >= 1 && index <= names.length) {
    if (!name || String(names[index - 1]) === name) {
      return { sheet: doc.sheets[index - 1], index: index, name: String(names[index - 1]), healed: false };
    }
  }
  // The index moved. Sheet names are unique in practice, so a name match is safe.
  if (name) {
    for (var i = 0; i < names.length; i++) {
      if (String(names[i]) === name) {
        return { sheet: doc.sheets[i], index: i + 1, name: name, healed: true };
      }
    }
  }
  etchFail('STALE_REF', 'No sheet at index ' + index + (name ? ' named "' + name + '"' : '') + '.', {
    available: names,
  });
}

/** Same, for a table within a sheet. */
function etchResolveTable(sheet, index, name) {
  var names = sheet.tables.name();
  if (index >= 1 && index <= names.length) {
    if (!name || String(names[index - 1]) === name) {
      return { table: sheet.tables[index - 1], index: index, name: String(names[index - 1]), healed: false };
    }
  }
  if (name) {
    for (var i = 0; i < names.length; i++) {
      if (String(names[i]) === name) {
        return { table: sheet.tables[i], index: i + 1, name: name, healed: true };
      }
    }
  }
  etchFail('STALE_REF', 'No table at index ' + index + (name ? ' named "' + name + '"' : '') + '.', {
    available: names,
  });
}

var ETCH_A1 = /^([A-Z]{1,3})([0-9]{1,7})$/;

function etchColumnToNumber(letters) {
  var n = 0;
  for (var i = 0; i < letters.length; i++) n = n * 26 + (letters.charCodeAt(i) - 64);
  return n;
}

function etchNumberToColumn(n) {
  var s = '';
  while (n > 0) {
    var rem = (n - 1) % 26;
    s = String.fromCharCode(65 + rem) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

/**
 * Validate an A1 address or range against the table's real bounds.
 *
 * Numbers answers an out-of-bounds address with "Il est impossible d'obtenir
 * l'objet.", which is indistinguishable from a dozen other failures. Checking
 * here turns that into a message that names the actual problem.
 */
function etchCheckAddress(table, address) {
  var rows = table.rowCount();
  var cols = table.columnCount();
  var parts = String(address).toUpperCase().split(':');

  for (var i = 0; i < parts.length; i++) {
    var m = ETCH_A1.exec(parts[i]);
    if (!m) etchFail('BAD_ARG', 'Not an A1 address: ' + parts[i]);
    var col = etchColumnToNumber(m[1]);
    var row = parseInt(m[2], 10);
    if (col > cols || row > rows || row < 1) {
      etchFail(
        'BAD_ARG',
        parts[i] + ' is outside the table, which spans A1:' + etchNumberToColumn(cols) + rows + '.',
        { address: parts[i], rowCount: rows, columnCount: cols },
      );
    }
  }
  return parts.length === 1 ? parts[0] : parts.join(':');
}

/** How many cells an A1 address or range covers. Used to cap a read before it runs. */
function etchSpanOf(address) {
  var parts = String(address).toUpperCase().split(':');
  if (parts.length === 1) return 1;
  var a = ETCH_A1.exec(parts[0]);
  var b = ETCH_A1.exec(parts[1]);
  if (!a || !b) return 1;
  var cols = Math.abs(etchColumnToNumber(b[1]) - etchColumnToNumber(a[1])) + 1;
  var rows = Math.abs(parseInt(b[2], 10) - parseInt(a[2], 10)) + 1;
  return cols * rows;
}

/** Normalise a colour Numbers hands back (0-1 floats) to the 16-bit form we speak. */
function etchNormaliseColor(c) {
  if (!c || c.length < 3) return null;
  var scale = c[0] <= 1 && c[1] <= 1 && c[2] <= 1 ? 65535 : 1;
  return [Math.round(c[0] * scale), Math.round(c[1] * scale), Math.round(c[2] * scale)];
}

/**
 * Apply cell styling. Works identically on a `cell` and on a `range`.
 *
 * `fontName` goes last and on its own: Numbers rejects a display name with
 * spaces ("Helvetica Neue Bold") and demands a PostScript name, so we turn that
 * refusal into an error that says so, rather than failing the call opaquely
 * after the other properties already landed.
 */
function etchApplyCellStyle(target, style) {
  var applied = [];
  if (!style) return applied;

  if (style.backgroundColor) { target.backgroundColor = style.backgroundColor; applied.push('backgroundColor'); }
  if (style.textColor) { target.textColor = style.textColor; applied.push('textColor'); }
  if (style.fontSize !== undefined && style.fontSize !== null) { target.fontSize = style.fontSize; applied.push('fontSize'); }
  if (style.alignment) { target.alignment = style.alignment; applied.push('alignment'); }
  if (style.verticalAlignment) { target.verticalAlignment = style.verticalAlignment; applied.push('verticalAlignment'); }
  if (style.textWrap !== undefined && style.textWrap !== null) { target.textWrap = style.textWrap; applied.push('textWrap'); }
  if (style.format) { target.format = style.format; applied.push('format'); }

  if (style.fontName) {
    try {
      target.fontName = style.fontName;
      applied.push('fontName');
    } catch (e) {
      etchFail(
        'BAD_ARG',
        'Numbers rejected the font name "' + style.fontName + '". It wants a PostScript name — "HelveticaNeue-Bold", not "Helvetica Neue Bold". Everything else in this call was applied.',
        { applied: applied },
      );
    }
  }
  return applied;
}

function etchReadCellStyle(target) {
  var style = {};
  try { style.fontName = String(target.fontName()); } catch (e) {}
  try { style.fontSize = target.fontSize(); } catch (e) {}
  try { style.textColor = etchNormaliseColor(target.textColor()); } catch (e) {}
  try { style.backgroundColor = etchNormaliseColor(target.backgroundColor()); } catch (e) {}
  try { style.alignment = String(target.alignment()); } catch (e) {}
  try { style.verticalAlignment = String(target.verticalAlignment()); } catch (e) {}
  try { style.textWrap = Boolean(target.textWrap()); } catch (e) {}
  try { style.format = String(target.format()); } catch (e) {}
  return style;
}
