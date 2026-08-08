/* eslint-disable */
// Open a document by absolute POSIX path and return its session ref.

function main(args) {
  var app = etchApp(args.bundleId);
  var before = {};

  // Already open? Return the existing document rather than a second window.
  var existing = etchListDocs(app);
  for (var i = 0; i < existing.length; i++) {
    if (existing[i].path === args.path) {
      return { docId: existing[i].id, name: existing[i].name, path: existing[i].path, alreadyOpen: true };
    }
    before[existing[i].id] = true;
  }

  app.open(Path(args.path));

  // `open` does not reliably return a usable reference in JXA, so we diff.
  var after = etchListDocs(app);
  for (var j = 0; j < after.length; j++) {
    if (!before[after[j].id]) {
      return { docId: after[j].id, name: after[j].name, path: after[j].path, alreadyOpen: false };
    }
  }

  etchFail('FS_ERROR', 'The app did not open a document for that path.', { path: args.path });
}
