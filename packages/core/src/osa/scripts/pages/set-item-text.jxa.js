/* eslint-disable */
// Edit one shape or text box in a Pages document.
//
// Pages cannot CREATE items — `make new text item` fails in both JXA (-10000,
// "cannot create TMAScriptTextInfoProxy") and AppleScript — so this only ever
// edits what the template or the user already put there.

function main(args) {
  var app = etchApp(args.bundleId);
  var doc = etchResolveDoc(app, args.docId).doc;

  var plural = etchPluralFor(args.kind);
  var collection = doc[plural];

  var count = 0;
  try {
    count = collection.length;
  } catch (e) {}
  if (!count) {
    etchFail('STALE_REF', 'This document has no ' + args.kind + ' objects.', { kind: args.kind });
  }

  var report = {};
  var index = etchResolveIndex(
    etchHeal(args.itemIndex, args.fp, etchItemFingerprints(collection, args.kind)),
    args.itemIndex,
    report,
    'pages_list_items',
  );

  etchGuardUnsaved(doc, args.force);

  var item = collection[index - 1];

  // Images and tables have no object text but do have a position and a size,
  // and moving one is an ordinary request. Only refuse when text is what the
  // caller actually asked to change.
  var hasText = true;
  var previousText = null;
  try {
    previousText = String(item.objectText());
  } catch (e) {
    hasText = false;
  }
  if (!hasText && ((args.text !== undefined && args.text !== null) || args.style)) {
    etchFail(
      'UNSUPPORTED',
      'Items of kind "' + args.kind + '" do not carry text, so it cannot be set or styled. Their position and size can still be changed.',
      { kind: args.kind },
    );
  }
  var previousStyle = hasText ? etchReadTextStyle(item.objectText) : {};

  var applied = [];
  if (args.text !== undefined && args.text !== null) {
    item.objectText = args.text;
    applied.push('text');
  }
  if (args.style) {
    etchApplyTextStyle(item.objectText, args.style);
    applied.push('style');
  }
  if (args.position) {
    // Must be an {x, y} record: an array is accepted silently and leaves it at 0,0.
    item.position = { x: args.position.x, y: args.position.y };
    applied.push('position');
  }
  if (args.width !== undefined && args.width !== null) {
    item.width = args.width;
    applied.push('width');
  }
  if (args.height !== undefined && args.height !== null) {
    item.height = args.height;
    applied.push('height');
  }

  if (applied.length === 0) {
    etchFail('BAD_ARG', 'Nothing to set: pass at least one of text, style, position, width or height.');
  }

  var nowPos = null;
  try {
    nowPos = item.position();
  } catch (e) {}

  return {
    docId: String(doc.id()),
    kind: args.kind,
    itemIndex: index,
    refHealed: Boolean(report.refHealed),
    previousIndex: report.previousIndex === undefined ? null : report.previousIndex,
    applied: applied,
    previous: { text: previousText, style: previousStyle },
    current: {
      text: hasText ? String(item.objectText()) : '',
      style: hasText ? etchReadTextStyle(item.objectText) : {},
      position: nowPos ? { x: nowPos.x, y: nowPos.y } : null,
    },
  };
}
