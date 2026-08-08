/* eslint-disable */
// Enumerate the items on ONE slide, with refs.
//
// We walk the concrete collections rather than `iWorkItems`, which in JXA
// reports an undefined length and throws on `.class()`. Reading each collection
// separately also means we know each item's type by construction.
//
// The `kind` in a ref is the collection name, so a ref round-trips to exactly
// the same specifier: keynote://<doc>/slide/3/textItem/2.

var ETCH_ITEM_KINDS = ['shapes', 'textItems', 'images', 'tables', 'charts', 'lines', 'groups', 'movies', 'audioClips'];

var ETCH_KIND_SINGULAR = {
  shapes: 'shape',
  textItems: 'textItem',
  images: 'image',
  tables: 'table',
  charts: 'chart',
  lines: 'line',
  groups: 'group',
  movies: 'movie',
  audioClips: 'audioClip',
};

function main(args) {
  var app = etchApp(args.bundleId);
  var doc = etchResolveDoc(app, args.docId).doc;

  var fps = etchKeynoteFingerprints(doc);
  var report = {};
  var index = etchResolveIndex(etchHeal(args.slideIndex, args.fp, fps), args.slideIndex, report, 'keynote_outline');

  var slide = doc.slides[index - 1];
  var items = [];

  for (var k = 0; k < ETCH_ITEM_KINDS.length; k++) {
    var kind = ETCH_ITEM_KINDS[k];
    var collection = slide[kind];
    var count = 0;
    try {
      count = collection.length;
    } catch (e) {
      continue;
    }
    if (!count) continue;

    // One Apple Event per property, per collection — not per item.
    var texts = [];
    var positions = [];
    var widths = [];
    var heights = [];
    var locks = [];
    try {
      texts = collection.objectText();
    } catch (e) {}
    try {
      positions = collection.position();
    } catch (e) {}
    try {
      widths = collection.width();
    } catch (e) {}
    try {
      heights = collection.height();
    } catch (e) {}
    try {
      locks = collection.locked();
    } catch (e) {}

    for (var i = 0; i < count; i++) {
      var text = texts[i] === undefined ? null : String(texts[i]);
      var pos = positions[i] || null;
      var w = widths[i] === undefined ? null : widths[i];
      var h = heights[i] === undefined ? null : heights[i];

      items.push({
        kind: ETCH_KIND_SINGULAR[kind],
        index: i + 1,
        fp: etchHash(
          [ETCH_KIND_SINGULAR[kind], pos ? pos.x + ',' + pos.y : '', w, h, etchPreview(text, 48)].join(' '),
        ),
        textPreview: text === null ? null : etchPreview(text, args.previewChars),
        hasText: text !== null && text.length > 0,
        position: pos ? { x: pos.x, y: pos.y } : null,
        width: w,
        height: h,
        locked: locks[i] === undefined ? null : Boolean(locks[i]),
      });
    }
  }

  return {
    docId: String(doc.id()),
    slideIndex: index,
    refHealed: Boolean(report.refHealed),
    previousIndex: report.previousIndex === undefined ? null : report.previousIndex,
    layout: String(slide.baseLayout.name()),
    // A slide's textItems include the layout's title and body placeholders,
    // even on a blank layout where they read as empty. Say so rather than
    // pretending they are not there.
    titleShowing: Boolean(slide.titleShowing()),
    bodyShowing: Boolean(slide.bodyShowing()),
    itemCount: items.length,
    items: items,
  };
}
