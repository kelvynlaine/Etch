/* eslint-disable */
// Create a document from a theme (Keynote) or template (Pages, Numbers).
//
// Keynote's `document theme` is read/write; Pages' and Numbers' `document
// template` is read-only and can only be supplied at creation. Both are handled
// through the same `with properties` record.

function main(args) {
  var app = etchApp(args.bundleId);
  var isKeynote = args.kind === 'theme';

  var names = isKeynote ? app.themes.name() : app.templates.name();
  var index = -1;

  if (args.templateIndex) {
    index = args.templateIndex - 1;
    if (index < 0 || index >= names.length) {
      etchFail('BAD_ARG', 'Index out of range.', { requested: args.templateIndex, available: names.length });
    }
  } else if (args.templateName) {
    for (var i = 0; i < names.length; i++) {
      if (String(names[i]) === args.templateName) {
        index = i;
        break;
      }
    }
    if (index < 0) {
      // Case-insensitive second pass, since a model may have guessed the case.
      var wanted = args.templateName.toLowerCase();
      for (var j = 0; j < names.length; j++) {
        if (String(names[j]).toLowerCase() === wanted) {
          index = j;
          break;
        }
      }
    }
    if (index < 0) {
      etchFail(
        'BAD_ARG',
        'No theme or template with that exact name. Names are localised on this machine — use etch_list_themes and copy a name verbatim, or pass templateIndex.',
        { requested: args.templateName, sample: names.slice(0, 8) },
      );
    }
  }

  var props = {};
  if (index >= 0) {
    if (isKeynote) props.documentTheme = app.themes[index];
    else props.documentTemplate = app.templates[index];
  }
  if (isKeynote && args.width) props.width = args.width;
  if (isKeynote && args.height) props.height = args.height;

  var before = {};
  var existing = etchListDocs(app);
  for (var k = 0; k < existing.length; k++) before[existing[k].id] = true;

  var doc = isKeynote ? app.Document(props) : app.Document(props);
  app.documents.push(doc);

  var after = etchListDocs(app);
  for (var m = 0; m < after.length; m++) {
    if (!before[after[m].id]) {
      return {
        docId: after[m].id,
        name: after[m].name,
        path: after[m].path,
        basedOn: index >= 0 ? String(names[index]) : null,
      };
    }
  }

  etchFail('INTERNAL', 'The document was created but could not be identified afterwards.');
}
