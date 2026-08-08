/* eslint-disable */
// Rewrite ONE body paragraph.
//
// Two behaviours worth knowing, both verified:
//
//  - Assigning to a paragraph replaces it wholesale. Pages exposes only font,
//    size and colour on text, and no attribute runs at all, so any mixed inline
//    formatting inside that paragraph is gone and unrecoverable through
//    automation. The caller is told in the tool description.
//
//  - A newline in the assigned string SPLITS the paragraph. That is genuinely
//    useful (it is how pages_insert_paragraphs works) but it silently shifts
//    every later paragraph index, so here it is refused outright.

function main(args) {
  var app = etchApp(args.bundleId);
  var doc = etchResolveDoc(app, args.docId).doc;
  etchRequireBody(doc);

  var rows = etchPagesParagraphs(doc);
  var fps = [];
  for (var i = 0; i < rows.length; i++) fps.push(rows[i].fp);

  var report = {};
  var index = etchResolveIndex(
    etchHeal(args.paragraphIndex, args.fp, fps),
    args.paragraphIndex,
    report,
    'pages_find_text',
  );

  etchGuardUnsaved(doc, args.force);

  var previous = rows[index - 1].text;
  var next;

  if (args.mode === 'append') next = previous + args.text;
  else if (args.mode === 'prepend') next = args.text + previous;
  else next = args.text;

  if (next.indexOf('\n') >= 0 || next.indexOf('\r') >= 0) {
    etchFail(
      'BAD_ARG',
      'A newline would split this into several paragraphs and shift every paragraph index after it. Nothing was changed. Use pages_insert_paragraphs if that is what you want.',
      { paragraphIndex: index },
    );
  }

  var paragraph = doc.bodyText.paragraphs[index - 1];
  paragraph.set(next);

  var applied = ['text'];
  if (args.style) {
    // Re-fetch: the assignment above may have invalidated the specifier.
    var styled = doc.bodyText.paragraphs[index - 1];
    etchApplyTextStyle(styled, args.style);
    applied.push('style');
  }

  var after = etchPagesParagraphs(doc);
  if (after.length !== rows.length) {
    etchFail('INTERNAL', 'The paragraph count changed from ' + rows.length + ' to ' + after.length + '.');
  }

  return {
    docId: String(doc.id()),
    paragraphIndex: index,
    fp: after[index - 1].fp,
    refHealed: Boolean(report.refHealed),
    previousIndex: report.previousIndex === undefined ? null : report.previousIndex,
    applied: applied,
    previous: { text: previous, length: previous.length },
    current: { text: etchPreview(after[index - 1].text, 200), length: after[index - 1].text.length },
    paragraphCount: after.length,
  };
}
