/* eslint-disable */
// List the shapes, text boxes, tables and images in a Pages document, or on one
// page of it. This is the addressing path for page-layout documents, where
// there is no body text and every word lives inside an object.

function main(args) {
  var app = etchApp(args.bundleId);
  var doc = etchResolveDoc(app, args.docId).doc;

  var container = doc;
  var scope = 'document';
  if (args.pageIndex) {
    var pageCount = doc.pages.length;
    if (args.pageIndex < 1 || args.pageIndex > pageCount) {
      etchFail('BAD_ARG', 'Page ' + args.pageIndex + ' is out of range; the document has ' + pageCount + '.', {
        pageCount: pageCount,
      });
    }
    container = doc.pages[args.pageIndex - 1];
    scope = 'page ' + args.pageIndex;
  }

  var items = etchListItems(container, args.previewChars);
  var offset = args.offset || 0;
  var limit = args.limit || 50;

  return {
    docId: String(doc.id()),
    scope: scope,
    pageIndex: args.pageIndex || null,
    pageCount: doc.pages.length,
    kind: etchPagesHasBody(doc) ? 'word-processing' : 'page-layout',
    itemCount: items.length,
    offset: offset,
    items: items.slice(offset, offset + limit),
  };
}
