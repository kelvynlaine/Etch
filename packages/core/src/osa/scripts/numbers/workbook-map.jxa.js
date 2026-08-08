/* eslint-disable */
// The shape of a Numbers document: sheets, tables, dimensions. No cell values.
//
// This is the map you read before anything else. A workbook with 12 sheets of
// 40 tables costs a page of metadata here, versus a document's worth of numbers
// if you tried to read it.

function main(args) {
  var app = etchApp(args.bundleId);
  var doc = etchResolveDoc(app, args.docId).doc;

  var sheetNames = doc.sheets.name();
  var offset = args.offset || 0;
  var limit = args.limit || 20;
  var sheets = [];

  for (var s = offset; s < sheetNames.length && sheets.length < limit; s++) {
    var sheet = doc.sheets[s];
    var tables = [];
    var tableNames = [];
    try {
      tableNames = sheet.tables.name();
    } catch (e) {}

    // Four plural reads for the whole sheet, not four per table.
    var rows = [], cols = [], headerRows = [], headerCols = [], footerRows = [];
    try { rows = sheet.tables.rowCount(); } catch (e) {}
    try { cols = sheet.tables.columnCount(); } catch (e) {}
    try { headerRows = sheet.tables.headerRowCount(); } catch (e) {}
    try { headerCols = sheet.tables.headerColumnCount(); } catch (e) {}
    try { footerRows = sheet.tables.footerRowCount(); } catch (e) {}

    for (var t = 0; t < tableNames.length; t++) {
      var rowCount = rows[t] === undefined ? null : rows[t];
      var colCount = cols[t] === undefined ? null : cols[t];
      tables.push({
        index: t + 1,
        name: String(tableNames[t]),
        rowCount: rowCount,
        columnCount: colCount,
        extent: rowCount && colCount ? 'A1:' + etchNumberToColumn(colCount) + rowCount : null,
        headerRowCount: headerRows[t] === undefined ? null : headerRows[t],
        headerColumnCount: headerCols[t] === undefined ? null : headerCols[t],
        footerRowCount: footerRows[t] === undefined ? null : footerRows[t],
      });
    }

    sheets.push({ index: s + 1, name: String(sheetNames[s]), tableCount: tables.length, tables: tables });
  }

  return {
    docId: String(doc.id()),
    name: String(doc.name()),
    path: etchDocPath(doc),
    modified: Boolean(doc.modified()),
    sheetCount: sheetNames.length,
    offset: offset,
    returned: sheets.length,
    sheets: sheets,
  };
}
