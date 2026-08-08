/* eslint-disable */
// Read an explicit, bounded range of body paragraphs.
//
// This is the one place Etch hands back real document text, and it is capped on
// both axes — how many paragraphs, and how many characters of each.

function main(args) {
  var app = etchApp(args.bundleId);
  var doc = etchResolveDoc(app, args.docId).doc;
  etchRequireBody(doc);

  var rows = etchPagesParagraphs(doc);
  var offset = args.offset || 0;
  var limit = args.limit || 20;
  var maxChars = args.maxChars || 2000;

  var page = rows.slice(offset, offset + limit);
  var paragraphs = [];
  var used = 0;
  var clipped = false;

  for (var i = 0; i < page.length; i++) {
    if (used >= maxChars) {
      clipped = true;
      break;
    }
    var text = page[i].text;
    var room = maxChars - used;
    var truncated = text.length > room;
    if (truncated) {
      text = text.slice(0, room);
      clipped = true;
    }
    used += text.length;
    paragraphs.push({
      index: page[i].index,
      fp: page[i].fp,
      text: text,
      length: page[i].text.length,
      truncated: truncated,
    });
  }

  return {
    docId: String(doc.id()),
    paragraphCount: rows.length,
    offset: offset,
    returned: paragraphs.length,
    charactersReturned: used,
    clipped: clipped,
    paragraphs: paragraphs,
  };
}
