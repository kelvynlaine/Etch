/* eslint-disable */
// The shape of a Pages document, without its text.
//
// The first thing this answers is which KIND of document it is. A page-layout
// document has no body text at all, so half the Pages toolset does not apply to
// it — better to say so up front than to fail one operation at a time.

function main(args) {
  var app = etchApp(args.bundleId);
  var doc = etchResolveDoc(app, args.docId).doc;

  var hasBody = etchPagesHasBody(doc);
  var paragraphCount = 0;
  var wordCount = null;
  if (hasBody) {
    try {
      paragraphCount = doc.bodyText.paragraphs.length;
      wordCount = doc.bodyText.words.length;
    } catch (e) {
      paragraphCount = 0;
    }
  }

  var counts = {};
  for (var k = 0; k < ETCH_ITEM_COLLECTIONS.length; k++) {
    var plural = ETCH_ITEM_COLLECTIONS[k][0];
    try {
      var n = doc[plural].length;
      if (n) counts[ETCH_ITEM_COLLECTIONS[k][1]] = n;
    } catch (e) {}
  }

  var placeholderCount = 0;
  try {
    placeholderCount = doc.placeholderTexts.length;
  } catch (e) {}

  return {
    docId: String(doc.id()),
    name: String(doc.name()),
    path: etchDocPath(doc),
    modified: Boolean(doc.modified()),
    kind: hasBody ? 'word-processing' : 'page-layout',
    facingPages: Boolean(doc.facingPages()),
    pageCount: doc.pages.length,
    sectionCount: doc.sections.length,
    paragraphCount: paragraphCount,
    wordCount: wordCount,
    placeholderCount: placeholderCount,
    itemCounts: counts,
  };
}
