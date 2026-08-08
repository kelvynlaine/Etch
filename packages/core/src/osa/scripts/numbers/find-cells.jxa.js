/* eslint-disable */
// Find cells across a workbook and return their addresses — not the workbook.
//
// Searches values and, optionally, formulas. Bear in mind that formulas read
// back in the system language, so a French system stores "=SOMME(A1:A9)" and
// searching for "SUM" finds nothing. The tool description says so.
//
// No `whose` clause anywhere: we pull each table's cells with plural accessors
// and filter in JavaScript. One Apple Event per table beats one per cell by
// three orders of magnitude.

function main(args) {
  var app = etchApp(args.bundleId);
  var doc = etchResolveDoc(app, args.docId).doc;

  var useRegex = Boolean(args.regex);
  var re = null;
  if (useRegex) {
    try {
      re = new RegExp(args.query, args.caseSensitive ? '' : 'i');
    } catch (e) {
      etchFail('BAD_ARG', 'Invalid regular expression: ' + String(e));
    }
  }
  var needle = args.caseSensitive ? String(args.query) : String(args.query).toLowerCase();

  function hits(text) {
    if (text === null || text === undefined) return false;
    var s = String(text);
    if (useRegex) return re.test(s);
    if (args.exact) return args.caseSensitive ? s === String(args.query) : s.toLowerCase() === needle;
    return (args.caseSensitive ? s : s.toLowerCase()).indexOf(needle) >= 0;
  }

  var limit = args.limit || 50;
  var matches = [];
  var scannedTables = 0;
  var scannedCells = 0;
  var truncated = false;

  var sheetNames = doc.sheets.name();
  for (var s = 0; s < sheetNames.length && !truncated; s++) {
    if (args.sheetIndex && args.sheetIndex !== s + 1) continue;
    var sheet = doc.sheets[s];
    var tableNames = [];
    try {
      tableNames = sheet.tables.name();
    } catch (e) {
      continue;
    }

    for (var t = 0; t < tableNames.length && !truncated; t++) {
      if (args.tableName && String(tableNames[t]) !== args.tableName) continue;
      var table = sheet.tables[t];
      scannedTables++;

      var values = [], formatted = [], formulas = [], addresses = [];
      try { values = table.cells.value(); } catch (e) { continue; }
      try { formatted = table.cells.formattedValue(); } catch (e) {}
      try { addresses = table.cells.name(); } catch (e) {}
      if (args.searchFormulas) {
        try { formulas = table.cells.formula(); } catch (e) {}
      }
      scannedCells += values.length;

      for (var i = 0; i < values.length; i++) {
        var where = null;
        if (hits(values[i])) where = 'value';
        else if (formatted.length && hits(formatted[i])) where = 'formatted';
        else if (formulas.length && hits(formulas[i])) where = 'formula';
        if (!where) continue;

        var raw = values[i];
        matches.push({
          sheetIndex: s + 1,
          sheetName: String(sheetNames[s]),
          tableIndex: t + 1,
          tableName: String(tableNames[t]),
          address: addresses[i] === undefined ? null : String(addresses[i]),
          matchedIn: where,
          value: raw === undefined || raw === null ? null : raw instanceof Date ? raw.toISOString() : raw,
          formatted: formatted[i] === undefined || formatted[i] === null ? null : etchPreview(String(formatted[i]), 60),
          formula: formulas[i] === undefined || formulas[i] === null ? null : etchPreview(String(formulas[i]), 80),
        });

        if (matches.length >= limit) {
          truncated = true;
          break;
        }
      }
    }
  }

  return {
    docId: String(doc.id()),
    sheetCount: sheetNames.length,
    scannedTables: scannedTables,
    scannedCells: scannedCells,
    matchCount: matches.length,
    truncated: truncated,
    matches: matches,
  };
}
