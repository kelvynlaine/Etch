/* eslint-disable */
// Resolve (and heal) one or more slide refs to current indices.
//
// Used by the operations whose write half must run under AppleScript —
// positional insertion, reordering and chart creation, none of which JXA can do
// correctly. Those scripts cannot compute a fingerprint, so verification
// happens here first and the healed index is handed over.
//
// The app lock is held across both halves, so no other Etch call can interleave.

function main(args) {
  var app = etchApp(args.bundleId);
  var doc = etchResolveDoc(app, args.docId).doc;

  var rows = etchKeynoteSlideData(doc);
  var fps = [];
  for (var i = 0; i < rows.length; i++) fps.push(rows[i].fp);

  var resolved = [];
  for (var j = 0; j < args.targets.length; j++) {
    var target = args.targets[j];
    var report = {};
    var index = etchResolveIndex(
      etchHeal(target.index, target.fp, fps),
      target.index,
      report,
      'keynote_outline',
    );
    resolved.push({
      requested: target.index,
      index: index,
      healed: Boolean(report.refHealed),
      title: rows[index - 1].title,
    });
  }

  var layouts = doc.slideLayouts.name();
  var layoutNames = [];
  for (var k = 0; k < layouts.length; k++) layoutNames.push(String(layouts[k]));

  return {
    docId: String(doc.id()),
    slideCount: rows.length,
    modified: Boolean(doc.modified()),
    // A document with no file on disk has no user work to entangle with, so it
    // never triggers the unsaved-changes warning.
    path: etchDocPath(doc),
    resolved: resolved,
    layouts: layoutNames,
  };
}
