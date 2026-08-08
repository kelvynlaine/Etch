/* eslint-disable */
// Formatting only: font, colours, alignment, wrap, cell format.
//
// Split from writing values deliberately. "Make the header row bold blue" and
// "put these numbers in B2:D9" fail in different ways and want different
// confirmations, and a combined tool would let a formatting request silently
// overwrite data.

function main(args) {
  var app = etchApp(args.bundleId);
  var doc = etchResolveDoc(app, args.docId).doc;

  var sheetInfo = etchResolveSheet(doc, args.sheetIndex, args.sheetName);
  var tableInfo = etchResolveTable(sheetInfo.sheet, args.tableIndex, args.tableName);
  var table = tableInfo.table;

  var address = etchCheckAddress(table, args.address);
  var range = address.indexOf(':') >= 0 ? table.ranges[address] : table.cells[address];

  etchGuardUnsaved(doc, args.force);

  var previous = etchReadCellStyle(range);
  var applied = etchApplyCellStyle(range, args.style);

  if (applied.length === 0) {
    etchFail('BAD_ARG', 'Nothing to apply: pass at least one style property.');
  }

  return {
    docId: String(doc.id()),
    sheetIndex: sheetInfo.index,
    sheetName: sheetInfo.name,
    tableIndex: tableInfo.index,
    tableName: tableInfo.name,
    refHealed: Boolean(sheetInfo.healed || tableInfo.healed),
    address: address,
    cellCount: etchSpanOf(address),
    applied: applied,
    previous: previous,
    current: etchReadCellStyle(range),
  };
}
