/* eslint-disable */
// Themes (Keynote) and templates (Pages, Numbers).
//
// This tool is not optional. Every name iWork exposes is localised — on a
// French system Keynote's themes are "Blanc basique", "Couleur dynamique", …
// Without this, a model guesses "Basic White" and every document creation fails.

function main(args) {
  var app = etchApp(args.bundleId);
  var names = args.kind === 'theme' ? app.themes.name() : app.templates.name();

  var out = [];
  for (var i = 0; i < names.length; i++) {
    out.push({ index: i + 1, name: String(names[i]) });
  }
  return { kind: args.kind, count: out.length, items: out };
}
