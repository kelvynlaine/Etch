/* eslint-disable */
// Keynote deck outline — the only bulk read in the Keynote toolset.
//
// Returns one bounded page of slides with their refs and fingerprints, plus
// truncated previews. Never the full text of anything: locating is not reading.
//
// Everything here comes from nested plural accessors gathered in a single Apple
// Event (see etchKeynoteSlideData in the preamble). A per-slide loop would be
// ~25x slower.

function main(args) {
  var app = etchApp(args.bundleId);
  var resolved = etchResolveDoc(app, args.docId);
  var doc = resolved.doc;

  var rows = etchKeynoteSlideData(doc);
  var total = rows.length;

  var offset = args.offset || 0;
  var limit = args.limit || 20;
  var page = rows.slice(offset, offset + limit);

  var slides = [];
  for (var i = 0; i < page.length; i++) {
    var row = page[i];
    slides.push({
      index: row.index,
      fp: row.fp,
      layout: row.layout,
      title: etchPreview(row.title, args.previewChars),
      bodyPreview: etchPreview(row.body, args.previewChars),
      notesPreview: etchPreview(row.notes, args.previewChars),
      itemCount: row.itemCount,
      skipped: row.skipped,
    });
  }

  return {
    docId: String(doc.id()),
    name: String(doc.name()),
    path: etchDocPath(doc),
    modified: Boolean(doc.modified()),
    slideCount: total,
    offset: offset,
    returned: slides.length,
    width: doc.width(),
    height: doc.height(),
    slideNumbersShowing: Boolean(doc.slideNumbersShowing()),
    slides: slides,
  };
}
