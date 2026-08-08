/* eslint-disable */
// Save a document, optionally giving an untitled one a name and location.
//
// `save as` is useless in iWork — each app's saveable file format enum has
// exactly one value. But `save … in <file>` works, and it is the only way to
// name a never-saved document. Format conversion is etch_export_document's job.
//
// One behaviour worth knowing, verified on iWork 14.4: `save in` only *moves* a
// document that has never been saved. Call it on a document that already has a
// file and you get a COPY at the new path while the open document keeps
// pointing at the original. We detect that and report it rather than letting
// the caller believe the document moved.
//
// Note also that Keynote autosaves an untitled document into iCloud after a
// short while, at which point it counts as "already saved" — so the same call a
// minute apart can behave differently. Hence the explicit `outcome` field.

function main(args) {
  var app = etchApp(args.bundleId);
  var doc = etchResolveDoc(app, args.docId).doc;

  var priorPath = etchDocPath(doc);
  var outcome;

  if (args.path) {
    if (!priorPath) {
      doc.save({ in: Path(args.path) });
      outcome = 'named';
    } else if (priorPath === args.path) {
      doc.save();
      outcome = 'saved';
    } else {
      doc.save({ in: Path(args.path) });
      // Confirm rather than assume: if a future iWork version starts moving the
      // document, report that instead of a stale warning.
      outcome = etchDocPath(doc) === args.path ? 'moved' : 'copied';
    }
  } else {
    if (!priorPath) {
      etchFail(
        'BAD_ARG',
        'This document has never been saved, so it has no location. Pass `path` with an absolute destination.',
        { name: String(doc.name()) },
      );
    }
    doc.save();
    outcome = 'saved';
  }

  return {
    docId: String(doc.id()),
    name: String(doc.name()),
    path: etchDocPath(doc),
    writtenTo: args.path ? args.path : etchDocPath(doc),
    outcome: outcome,
    previous: { path: priorPath },
    modified: Boolean(doc.modified()),
  };
}
