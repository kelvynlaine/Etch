/* eslint-disable */
// Search a Pages document and return paragraph or item refs — not its text.
//
// No `whose` clause: we pull every paragraph in one Apple Event and filter here
// in JavaScript, which is both faster and cannot fail in surprising ways.

function main(args) {
  var app = etchApp(args.bundleId);
  var doc = etchResolveDoc(app, args.docId).doc;

  var useRegex = Boolean(args.regex);
  var re = null;
  if (useRegex) {
    try {
      re = new RegExp(args.query, args.caseSensitive ? 'g' : 'gi');
    } catch (e) {
      etchFail('BAD_ARG', 'Invalid regular expression: ' + String(e));
    }
  }
  var needle = args.caseSensitive ? String(args.query) : String(args.query).toLowerCase();

  function offsetsIn(text) {
    var found = [];
    if (useRegex) {
      re.lastIndex = 0;
      var m;
      while ((m = re.exec(text)) !== null) {
        found.push(m.index);
        if (m.index === re.lastIndex) re.lastIndex++;
        if (found.length >= 5) break;
      }
      return found;
    }
    var hay = args.caseSensitive ? text : text.toLowerCase();
    var at = hay.indexOf(needle);
    while (at >= 0 && found.length < 5) {
      found.push(at);
      at = hay.indexOf(needle, at + Math.max(1, needle.length));
    }
    return found;
  }

  function snippetAt(text, at) {
    var start = Math.max(0, at - 30);
    return (start > 0 ? '…' : '') + etchPreview(text.slice(start, at + 90), 120);
  }

  var limit = args.limit || 25;
  var matches = [];

  // --- body paragraphs -------------------------------------------------------
  if (etchPagesHasBody(doc)) {
    var rows = etchPagesParagraphs(doc);
    for (var i = 0; i < rows.length && matches.length < limit; i++) {
      var offsets = offsetsIn(rows[i].text);
      if (offsets.length === 0) continue;
      matches.push({
        where: 'paragraph',
        index: rows[i].index,
        fp: rows[i].fp,
        offsets: offsets,
        occurrences: offsets.length,
        length: rows[i].text.length,
        snippet: snippetAt(rows[i].text, offsets[0]),
      });
    }
  }

  // --- shapes and text boxes -------------------------------------------------
  if (args.includeItems !== false) {
    for (var k = 0; k < ETCH_ITEM_COLLECTIONS.length && matches.length < limit; k++) {
      var plural = ETCH_ITEM_COLLECTIONS[k][0];
      var kind = ETCH_ITEM_COLLECTIONS[k][1];
      var collection = doc[plural];
      var texts;
      try {
        if (!collection.length) continue;
        texts = collection.objectText();
      } catch (e) {
        continue;
      }
      var fps = etchItemFingerprints(collection, kind);
      for (var j = 0; j < texts.length && matches.length < limit; j++) {
        var text = texts[j] === undefined ? '' : String(texts[j]);
        if (!text) continue;
        var itemOffsets = offsetsIn(text);
        if (itemOffsets.length === 0) continue;
        matches.push({
          where: kind,
          index: j + 1,
          fp: fps[j],
          offsets: itemOffsets,
          occurrences: itemOffsets.length,
          length: text.length,
          snippet: snippetAt(text, itemOffsets[0]),
        });
      }
    }
  }

  return {
    docId: String(doc.id()),
    kind: etchPagesHasBody(doc) ? 'word-processing' : 'page-layout',
    matchCount: matches.length,
    truncated: matches.length >= limit,
    matches: matches,
  };
}
