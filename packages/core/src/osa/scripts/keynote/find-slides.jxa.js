/* eslint-disable */
// Search slides by text and return refs, not content.
//
// No `whose` clause: those are slow and historically unreliable on iWork. We
// pull every column we need in one Apple Event and filter here in JavaScript,
// inside the same script, which is both faster and cannot fail in surprising
// ways.

function main(args) {
  var app = etchApp(args.bundleId);
  var doc = etchResolveDoc(app, args.docId).doc;

  var rows = etchKeynoteSlideData(doc);

  // The document's own text items, per slide, for searching beyond the placeholders.
  var itemTexts;
  try {
    itemTexts = doc.slides.textItems.objectText();
  } catch (e) {
    itemTexts = [];
  }
  var shapeTexts;
  try {
    shapeTexts = doc.slides.shapes.objectText();
  } catch (e) {
    shapeTexts = [];
  }

  var useRegex = Boolean(args.regex);
  var needle = useRegex ? null : String(args.query).toLowerCase();
  var re = null;
  if (useRegex) {
    try {
      re = new RegExp(args.query, args.caseSensitive ? '' : 'i');
    } catch (e) {
      etchFail('BAD_ARG', 'Invalid regular expression: ' + String(e));
    }
  }

  function hit(text) {
    if (text === null || text === undefined) return false;
    var s = String(text);
    if (useRegex) return re.test(s);
    return (args.caseSensitive ? s : s.toLowerCase()).indexOf(args.caseSensitive ? args.query : needle) >= 0;
  }

  var fields = args.fields || ['title', 'body', 'notes', 'items'];
  function wants(name) {
    return fields.indexOf(name) >= 0;
  }

  var matches = [];
  for (var i = 0; i < rows.length && matches.length < (args.limit || 25); i++) {
    var row = rows[i];
    var where = [];
    var snippet = '';

    if (wants('title') && hit(row.title)) {
      where.push('title');
      snippet = snippet || row.title;
    }
    if (wants('body') && hit(row.body)) {
      where.push('body');
      snippet = snippet || row.body;
    }
    if (wants('notes') && hit(row.notes)) {
      where.push('notes');
      snippet = snippet || row.notes;
    }

    if (wants('items')) {
      var pools = [itemTexts[i] || [], shapeTexts[i] || []];
      for (var p = 0; p < pools.length; p++) {
        for (var k = 0; k < pools[p].length; k++) {
          if (hit(pools[p][k])) {
            where.push(p === 0 ? 'textItem' : 'shape');
            snippet = snippet || etchPreview(pools[p][k], 120);
            break;
          }
        }
      }
    }

    if (where.length > 0) {
      matches.push({
        index: row.index,
        fp: row.fp,
        layout: row.layout,
        matchedIn: where,
        snippet: etchPreview(snippet, 120),
        title: etchPreview(row.title, 60),
      });
    }
  }

  return {
    docId: String(doc.id()),
    slideCount: rows.length,
    matchCount: matches.length,
    truncated: matches.length >= (args.limit || 25),
    matches: matches,
  };
}
