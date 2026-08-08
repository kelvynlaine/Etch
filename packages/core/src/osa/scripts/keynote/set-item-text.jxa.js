/* eslint-disable */
// Set the text (and optionally font, size, colour) of ONE item on ONE slide.
//
// Two levels of healing: the slide index, then the item index within its
// collection. Both are verified in this same round trip.

function main(args) {
  var app = etchApp(args.bundleId);
  var doc = etchResolveDoc(app, args.docId).doc;

  var slideReport = {};
  var slideIndex = etchResolveIndex(
    etchHeal(args.slideIndex, args.slideFp, etchKeynoteFingerprints(doc)),
    args.slideIndex,
    slideReport,
    'keynote_outline',
  );
  var slide = doc.slides[slideIndex - 1];

  var plural = args.kind + 's';
  if (args.kind === 'textItem') plural = 'textItems';
  if (args.kind === 'audioClip') plural = 'audioClips';

  var collection = slide[plural];
  if (!collection) etchFail('BAD_REF', 'Unknown item kind: ' + args.kind);

  // A chart, an image or a movie has no object text, but it does have a
  // position and a size — and moving one is a perfectly ordinary request. So
  // the absence of text is only fatal when the caller actually asked to write
  // text or restyle it; otherwise we carry on with an empty text column.
  var wantsText = (args.text !== undefined && args.text !== null) || Boolean(args.style);

  var texts, positions, widths, heights;
  var hasText = true;
  try {
    texts = collection.objectText();
  } catch (e) {
    hasText = false;
    texts = [];
    if (wantsText) {
      etchFail(
        'UNSUPPORTED',
        'Items of kind "' + args.kind + '" do not carry text, so it cannot be set or styled. Their position and size can still be changed.',
        { kind: args.kind },
      );
    }
  }
  try {
    positions = collection.position();
  } catch (e) {
    positions = [];
  }
  try {
    widths = collection.width();
  } catch (e) {
    widths = [];
  }
  try {
    heights = collection.height();
  } catch (e) {
    heights = [];
  }

  // Rebuild the item fingerprints exactly as keynote_slide_items produced them.
  // Drive the loop off the collection, not off `texts`: a textless kind has an
  // empty text column but still has items to address.
  var fps = [];
  for (var i = 0; i < collection.length; i++) {
    var pos = positions[i] || null;
    fps.push(
      etchHash(
        [
          args.kind,
          pos ? pos.x + ',' + pos.y : '',
          widths[i] === undefined ? null : widths[i],
          heights[i] === undefined ? null : heights[i],
          etchPreview(texts[i], 48),
        ].join(' '),
      ),
    );
  }

  var itemReport = {};
  var itemIndex = etchResolveIndex(
    etchHeal(args.itemIndex, args.itemFp, fps),
    args.itemIndex,
    itemReport,
    'keynote_slide_items',
  );

  etchGuardUnsaved(doc, args.force);

  var item = collection[itemIndex - 1];
  var previousText = texts[itemIndex - 1] === undefined ? null : String(texts[itemIndex - 1]);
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
    // Must be an {x, y} record. An array is silently accepted and leaves it at 0,0.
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
    slideIndex: slideIndex,
    itemIndex: itemIndex,
    kind: args.kind,
    refHealed: Boolean(slideReport.refHealed) || Boolean(itemReport.refHealed),
    previousSlideIndex: slideReport.previousIndex === undefined ? null : slideReport.previousIndex,
    previousItemIndex: itemReport.previousIndex === undefined ? null : itemReport.previousIndex,
    applied: applied,
    previous: { text: previousText, style: previousStyle },
    current: {
      text: hasText ? String(item.objectText()) : '',
      style: hasText ? etchReadTextStyle(item.objectText) : {},
      position: nowPos ? { x: nowPos.x, y: nowPos.y } : null,
    },
  };
}
