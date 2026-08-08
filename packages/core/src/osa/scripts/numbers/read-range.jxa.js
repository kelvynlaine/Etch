/* eslint-disable */
// Read a bounded A1 range from one table.
//
// Unlike Pages, Numbers ranges work properly: `table.ranges['A1:C3'].cells` is
// a real collection and its plural accessors return the whole block in one
// Apple Event (154 cells measured at 2 ms).

function main(args) {
  var app = etchApp(args.bundleId);
  var doc = etchResolveDoc(app, args.docId).doc;

  var sheetInfo = etchResolveSheet(doc, args.sheetIndex, args.sheetName);
  var tableInfo = etchResolveTable(sheetInfo.sheet, args.tableIndex, args.tableName);
  var table = tableInfo.table;

  var address = etchCheckAddress(table, args.address);
  var span = etchSpanOf(address);
  var maxCells = args.maxCells || 400;
  if (span > maxCells) {
    etchFail(
      'BAD_ARG',
      address + ' covers ' + span + ' cells, over the ' + maxCells + '-cell limit for one read. Ask for a smaller range, or raise maxCells.',
      { cells: span, maxCells: maxCells },
    );
  }

  var range = address.indexOf(':') >= 0 ? table.ranges[address] : table.cells[address];
  var cells = address.indexOf(':') >= 0 ? range.cells : null;

  var values = [], formatted = [], formulas = [], addresses = [];
  if (cells) {
    try { values = cells.value(); } catch (e) {}
    try { formatted = cells.formattedValue(); } catch (e) {}
    try { formulas = cells.formula(); } catch (e) {}
    try { addresses = cells.name(); } catch (e) {}
  } else {
    try { values = [range.value()]; } catch (e) {}
    try { formatted = [range.formattedValue()]; } catch (e) {}
    try { formulas = [range.formula()]; } catch (e) {}
    try { addresses = [range.name()]; } catch (e) {}
  }

  var rows = [];
  var count = Math.max(values.length, formatted.length, addresses.length);
  for (var i = 0; i < count; i++) {
    var raw = values[i];
    rows.push({
      address: addresses[i] === undefined ? null : String(addresses[i]),
      value: raw === undefined || raw === null ? null : raw instanceof Date ? raw.toISOString() : raw,
      formatted: formatted[i] === undefined || formatted[i] === null ? null : String(formatted[i]),
      // Formulas come back in the system language: =SUM(...) reads as =SOMME(...) in French.
      formula: formulas[i] === undefined || formulas[i] === null ? null : String(formulas[i]),
    });
  }

  return {
    docId: String(doc.id()),
    sheetIndex: sheetInfo.index,
    sheetName: sheetInfo.name,
    tableIndex: tableInfo.index,
    tableName: tableInfo.name,
    refHealed: Boolean(sheetInfo.healed || tableInfo.healed),
    address: address,
    rowCount: table.rowCount(),
    columnCount: table.columnCount(),
    cellCount: rows.length,
    cells: rows,
    style: args.includeStyle ? etchReadCellStyle(range) : null,
  };
}
