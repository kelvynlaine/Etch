/* eslint-disable */
// Close a document.
//
// `saving: 'ask'` is deliberately unreachable: it raises a modal sheet, which
// then blocks the NEXT Apple Event indefinitely. The caller must decide.

function main(args) {
  var app = etchApp(args.bundleId);
  var resolved = etchResolveDoc(app, args.docId);
  var doc = resolved.doc;

  var info = {
    docId: String(doc.id()),
    name: String(doc.name()),
    path: etchDocPath(doc),
    wasModified: Boolean(doc.modified()),
  };

  if (args.saving === 'yes' && !info.path) {
    etchFail(
      'BAD_ARG',
      'Cannot save on close: this document has never been saved anywhere. Call etch_save_document with a path first, or close with saving:"no".',
      { name: info.name },
    );
  }

  doc.close({ saving: args.saving === 'yes' ? 'yes' : 'no' });

  return { closed: true, saved: args.saving === 'yes', previous: info };
}
