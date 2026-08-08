/* eslint-disable */
// Insert new body paragraphs.
//
// Pages cannot create a paragraph object: `paragraphs.push()` fails, and there
// is no `make new paragraph` that works. The only mechanism it offers is that
// assigning a string containing newlines to an existing paragraph splits it.
//
// So we rewrite exactly ONE paragraph — the anchor — with its own text plus the
// new lines. The rest of the document is never read or rewritten, which keeps
// the localised-edit guarantee intact even though the operation is an insert.

function main(args) {
  var app = etchApp(args.bundleId);
  var doc = etchResolveDoc(app, args.docId).doc;
  etchRequireBody(doc);

  var rows = etchPagesParagraphs(doc);
  if (rows.length === 0) {
    // Nothing to anchor to: this is the one case where writing the body whole
    // is the only option, and there is nothing to lose by doing it.
    doc.bodyText = args.paragraphs.join('\n');
    var fresh = etchPagesParagraphs(doc);
    return {
      docId: String(doc.id()),
      insertedAt: 1,
      insertedCount: fresh.length,
      refHealed: false,
      previousIndex: null,
      paragraphCountBefore: 0,
      paragraphCountAfter: fresh.length,
      firstNewIndex: 1,
      lastNewIndex: fresh.length,
    };
  }

  var fps = [];
  for (var i = 0; i < rows.length; i++) fps.push(rows[i].fp);

  // Default anchor: the last paragraph, i.e. append to the end of the document.
  var requested = args.paragraphIndex || rows.length;
  var report = {};
  var index = etchResolveIndex(etchHeal(requested, args.fp, fps), requested, report, 'pages_find_text');

  etchGuardUnsaved(doc, args.force);

  var anchor = rows[index - 1].text;
  var block = args.paragraphs.join('\n');
  var next = args.placement === 'before' ? block + '\n' + anchor : anchor + '\n' + block;

  doc.bodyText.paragraphs[index - 1].set(next);

  var after = etchPagesParagraphs(doc);
  var added = after.length - rows.length;
  if (added !== args.paragraphs.length) {
    etchFail(
      'INTERNAL',
      'Expected to add ' + args.paragraphs.length + ' paragraphs but the count moved by ' + added + '.',
    );
  }

  var firstNew = args.placement === 'before' ? index : index + 1;

  return {
    docId: String(doc.id()),
    insertedAt: firstNew,
    insertedCount: added,
    refHealed: Boolean(report.refHealed),
    previousIndex: report.previousIndex === undefined ? null : report.previousIndex,
    paragraphCountBefore: rows.length,
    paragraphCountAfter: after.length,
    firstNewIndex: firstNew,
    lastNewIndex: firstNew + added - 1,
  };
}
