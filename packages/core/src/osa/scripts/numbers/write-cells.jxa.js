/* eslint-disable */
// Write a grid of values into one table, starting at an A1 address.
//
// Formulas are written as text through `value` — `formula` is read-only — in
// English function names, and read back in the system language.

function main(args) {
  var app = etchApp(args.bundleId);
  var doc = etchResolveDoc(app, args.docId).doc;

  var sheetInfo = etchResolveSheet(doc, args.sheetIndex, args.sheetName);
  var tableInfo = etchResolveTable(sheetInfo.sheet, args.tableIndex, args.tableName);
  var table = tableInfo.table;

  var address = etchCheckAddress(table, args.address);
  var start = address.split(':')[0];
  var m = /^([A-Z]{1,3})([0-9]{1,7})$/.exec(start);
  var startCol = etchColumnToNumber(m[1]);
  var startRow = parseInt(m[2], 10);

  var rowCount = table.rowCount();
  var columnCount = table.columnCount();

  // Work out the whole footprint before writing anything: a grid that runs off
  // the edge should fail with nothing written, not half written.
  var needRows = args.values.length;
  var needCols = 0;
  for (var r = 0; r < args.values.length; r++) needCols = Math.max(needCols, args.values[r].length);
  var lastRow = startRow + needRows - 1;
  var lastCol = startCol + needCols - 1;

  if (lastRow > rowCount || lastCol > columnCount) {
    if (!args.grow) {
      etchFail(
        'BAD_ARG',
        'The grid needs ' + etchNumberToColumn(lastCol) + lastRow + ' but the table only spans A1:' +
          etchNumberToColumn(columnCount) + rowCount + '. Nothing was written. Pass grow:true to extend the table, or write a smaller grid.',
        { needed: etchNumberToColumn(lastCol) + lastRow, rowCount: rowCount, columnCount: columnCount },
      );
    }
    if (lastRow > rowCount) table.rowCount = lastRow;
    if (lastCol > columnCount) table.columnCount = lastCol;
    rowCount = table.rowCount();
    columnCount = table.columnCount();
    if (lastRow > rowCount || lastCol > columnCount) {
      etchFail('INTERNAL', 'Numbers would not extend the table to ' + etchNumberToColumn(lastCol) + lastRow + '.');
    }
  }

  etchGuardUnsaved(doc, args.force);

  var block = etchNumberToColumn(startCol) + startRow + ':' + etchNumberToColumn(lastCol) + lastRow;
  var before = [];
  try {
    var cellsBefore = table.ranges[block].cells;
    var vb = cellsBefore.value();
    var ab = cellsBefore.name();
    for (var b = 0; b < vb.length; b++) {
      var rawBefore = vb[b];
      before.push({
        address: ab[b] === undefined ? null : String(ab[b]),
        value: rawBefore === undefined || rawBefore === null ? null : rawBefore instanceof Date ? rawBefore.toISOString() : rawBefore,
      });
    }
  } catch (e) {}

  var written = 0;
  var skipped = 0;
  for (var vr = 0; vr < args.values.length; vr++) {
    var rowValues = args.values[vr];
    for (var vc = 0; vc < rowValues.length; vc++) {
      var value = rowValues[vc];
      if (value === null || value === undefined) {
        skipped++;
        continue;
      }
      table.cells[etchNumberToColumn(startCol + vc) + (startRow + vr)].value = value;
      written++;
    }
  }

  var appliedStyle = etchApplyCellStyle(table.ranges[block], args.style);

  var after = [];
  try {
    var cellsAfter = table.ranges[block].cells;
    var va = cellsAfter.value();
    var fa = cellsAfter.formattedValue();
    var qa = cellsAfter.formula();
    var aa = cellsAfter.name();
    for (var a = 0; a < va.length; a++) {
      var rawAfter = va[a];
      after.push({
        address: aa[a] === undefined ? null : String(aa[a]),
        value: rawAfter === undefined || rawAfter === null ? null : rawAfter instanceof Date ? rawAfter.toISOString() : rawAfter,
        formatted: fa[a] === undefined || fa[a] === null ? null : String(fa[a]),
        formula: qa[a] === undefined || qa[a] === null ? null : String(qa[a]),
      });
    }
  } catch (e) {}

  return {
    docId: String(doc.id()),
    sheetIndex: sheetInfo.index,
    sheetName: sheetInfo.name,
    tableIndex: tableInfo.index,
    tableName: tableInfo.name,
    refHealed: Boolean(sheetInfo.healed || tableInfo.healed),
    address: block,
    written: written,
    skipped: skipped,
    appliedStyle: appliedStyle,
    rowCount: rowCount,
    columnCount: columnCount,
    previous: before,
    cells: after,
  };
}
