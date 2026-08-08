/* eslint-disable */
// Set title / body / presenter notes on ONE slide.
//
// Verification, healing and the write all happen inside this single Apple Event
// round trip, so nothing can shift between the check and the write.
//
// `default title item` and `default body item` are read-only as references, but
// the shape they return has a read/write `objectText` — that is the supported
// way to fill a slide's placeholders.

function main(args) {
  var app = etchApp(args.bundleId);
  var doc = etchResolveDoc(app, args.docId).doc;

  var rows = etchKeynoteSlideData(doc);
  var fps = [];
  for (var i = 0; i < rows.length; i++) fps.push(rows[i].fp);

  var report = {};
  var index = etchResolveIndex(etchHeal(args.slideIndex, args.fp, fps), args.slideIndex, report, 'keynote_outline');

  var slide = doc.slides[index - 1];
  etchGuardUnsaved(doc, args.force);

  var previous = { title: rows[index - 1].title, body: rows[index - 1].body, notes: rows[index - 1].notes };
  var applied = [];

  if (args.title !== undefined && args.title !== null) {
    if (!slide.titleShowing()) slide.titleShowing = true;
    slide.defaultTitleItem.objectText = args.title;
    if (args.titleStyle) etchApplyTextStyle(slide.defaultTitleItem.objectText, args.titleStyle);
    applied.push('title');
  }

  if (args.body !== undefined && args.body !== null) {
    if (!slide.bodyShowing()) slide.bodyShowing = true;
    slide.defaultBodyItem.objectText = args.body;
    if (args.bodyStyle) etchApplyTextStyle(slide.defaultBodyItem.objectText, args.bodyStyle);
    applied.push('body');
  }

  if (args.notes !== undefined && args.notes !== null) {
    slide.presenterNotes = args.notes;
    applied.push('notes');
  }

  if (applied.length === 0) {
    etchFail('BAD_ARG', 'Nothing to set: pass at least one of title, body or notes.');
  }

  // Recompute so the caller gets a ref that is valid right now.
  var after = etchKeynoteSlideData(doc)[index - 1];

  return {
    docId: String(doc.id()),
    slideIndex: index,
    fp: after.fp,
    refHealed: Boolean(report.refHealed),
    previousIndex: report.previousIndex === undefined ? null : report.previousIndex,
    applied: applied,
    previous: previous,
    current: { title: after.title, body: after.body, notes: after.notes },
  };
}
