/* eslint-disable */
// List and fill Pages placeholder text.
//
// This is the intended way to drive a Pages template, and templates lean on it
// heavily — "Rapport" ships 6 placeholders, "Curriculum Vitae" 90.
//
// A placeholder's `tag` is usually its own visible text rather than a clean
// identifier, so matching accepts either the tag or the current content, and
// the listing returns both.

function main(args) {
  var app = etchApp(args.bundleId);
  var doc = etchResolveDoc(app, args.docId).doc;

  var count = 0;
  try {
    count = doc.placeholderTexts.length;
  } catch (e) {
    etchFail('UNSUPPORTED', 'This document does not expose placeholder text.');
  }

  if (count === 0) {
    return {
      docId: String(doc.id()),
      mode: args.mode,
      placeholderCount: 0,
      placeholders: [],
      filled: [],
      note: 'This document has no placeholders. They come from a template; a blank document has none.',
    };
  }

  var tags = [];
  try {
    tags = doc.placeholderTexts.tag();
  } catch (e) {}

  // Placeholder content has to be read one at a time: the collection has no
  // usable plural text accessor. Templates hold tens of these, not thousands.
  var rows = [];
  for (var i = 0; i < count; i++) {
    var text = '';
    try {
      text = String(doc.placeholderTexts[i]());
    } catch (e) {}
    var tag = tags[i] === undefined ? '' : String(tags[i]);
    rows.push({
      index: i + 1,
      tag: etchPreview(tag, 120),
      text: etchPreview(text, args.previewChars || 120),
      fullLength: text.length,
      fp: etchHash([tag, text.length, etchPreview(text, 64)].join('')),
    });
  }

  if (args.mode === 'list') {
    return {
      docId: String(doc.id()),
      mode: 'list',
      placeholderCount: count,
      placeholders: rows,
      filled: [],
      note: "A placeholder's tag is often just its own visible text rather than a distinct identifier. Match on whichever is more distinctive.",
    };
  }

  // --- fill ------------------------------------------------------------------
  etchGuardUnsaved(doc, args.force);

  var filled = [];
  var notFound = [];
  // 1-based original indices already filled. Filling removes a placeholder from
  // the collection, so everything after it shifts down by one — and templates
  // routinely reuse the same tag twice ("Titre du rapport" appears on the cover
  // and in the header), which makes re-resolving by tag actively wrong. We
  // count the shift instead, and verify it after every write.
  var done = [];

  function matchesFor(fill) {
    var wanted = String(fill.match);
    var loose = wanted.toLowerCase();
    var hits = [];
    // Exact tag, then exact text, then substring — most specific first, so a
    // vague match can never shadow a precise one.
    for (var a = 0; a < rows.length; a++) if (rows[a].tag === wanted) hits.push(a);
    if (hits.length) return hits;
    for (var b = 0; b < rows.length; b++) if (rows[b].text === wanted) hits.push(b);
    if (hits.length) return hits;
    for (var c = 0; c < rows.length; c++) {
      if (rows[c].tag.toLowerCase().indexOf(loose) >= 0 || rows[c].text.toLowerCase().indexOf(loose) >= 0) hits.push(c);
    }
    return hits;
  }

  for (var f = 0; f < args.fills.length; f++) {
    var fill = args.fills[f];
    var target = -1;

    if (fill.index) {
      if (fill.index < 1 || fill.index > count) {
        notFound.push({ requested: fill, reason: 'index ' + fill.index + ' is out of range (1-' + count + ')' });
        continue;
      }
      target = fill.index - 1;
    } else {
      var hits = matchesFor(fill);
      if (hits.length === 0) {
        notFound.push({ requested: fill, reason: 'no placeholder matched' });
        continue;
      }
      if (hits.length > 1) {
        // Refuse rather than guess: templates reuse tags, and picking the first
        // would write the right text into the wrong place, silently.
        var indices = [];
        for (var h = 0; h < hits.length; h++) indices.push(hits[h] + 1);
        notFound.push({
          requested: fill,
          reason: 'ambiguous: matches placeholders ' + indices.join(', ') + '. Pass one of those as index.',
        });
        continue;
      }
      target = hits[0];
    }

    if (done.indexOf(target + 1) >= 0) {
      notFound.push({ requested: fill, reason: 'placeholder ' + (target + 1) + ' was already filled by an earlier entry' });
      continue;
    }

    var before = rows[target];
    var shift = 0;
    for (var s = 0; s < done.length; s++) if (done[s] < before.index) shift++;
    var live = before.index - shift; // 1-based position in the live collection

    var liveCount = doc.placeholderTexts.length;
    if (live < 1 || live > liveCount) {
      notFound.push({ requested: fill, reason: 'the placeholder is no longer in the document' });
      continue;
    }

    try {
      doc.placeholderTexts[live - 1].set(fill.value);
    } catch (e) {
      notFound.push({ requested: fill, reason: String(e) });
      continue;
    }

    var after = doc.placeholderTexts.length;
    if (after !== liveCount - 1) {
      // The shift arithmetic just stopped being trustworthy. Stop here rather
      // than write the remaining fills into whatever is now at those positions.
      etchFail(
        'INTERNAL',
        'Filling placeholder ' + before.index + ' changed the placeholder count from ' + liveCount + ' to ' + after +
          ', not by one as expected. ' + filled.length + ' fill(s) were applied before this; the rest were not attempted.',
        { filled: filled },
      );
    }

    done.push(before.index);
    filled.push({ index: before.index, tag: before.tag, previous: before.text, value: fill.value });
  }

  var remaining = 0;
  try {
    remaining = doc.placeholderTexts.length;
  } catch (e) {}

  return {
    docId: String(doc.id()),
    mode: 'fill',
    placeholderCount: count,
    placeholders: [],
    filled: filled,
    notFound: notFound,
    remaining: remaining,
    note: 'A filled placeholder stops being a placeholder, so the remaining count drops as you fill them.',
  };
}
