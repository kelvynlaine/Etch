/* eslint-disable */
// Operations that act on a whole range or table at once: sort, clear, merge,
// unmerge, transpose.
//
// These are the commands Numbers exposes at application level
// (`N.sort(table, {by: …})`), not properties, so they take the object as an
// argument rather than being called on it.

function main(args) {
  var app = etchApp(args.bundleId);
  var N = app;
  var doc = etchResolveDoc(app, args.docId).doc;

  var sheetInfo = etchResolveSheet(doc, args.sheetIndex, args.sheetName);
  var tableInfo = etchResolveTable(sheetInfo.sheet, args.tableIndex, args.tableName);
  var table = tableInfo.table;

  etchGuardUnsaved(doc, args.force);

  var action = args.action;
  var rowCount = table.rowCount();
  var columnCount = table.columnCount();
  var address = null;
  var range = null;

  if (action !== 'sort' && action !== 'transpose') {
    if (!args.address) etchFail('BAD_ARG', action + ' needs an address.');
    address = etchCheckAddress(table, args.address);
    range = address.indexOf(':') >= 0 ? table.ranges[address] : table.cells[address];
  }

  /** Snapshot a range's values, so a destructive action leaves a record. */
  function snapshot(target) {
    var out = [];
    try {
      var cells = target.cells;
      var values = cells.value();
      var addresses = cells.name();
      for (var i = 0; i < values.length; i++) {
        var raw = values[i];
        out.push({
          address: addresses[i] === undefined ? null : String(addresses[i]),
          value: raw === undefined || raw === null ? null : raw instanceof Date ? raw.toISOString() : raw,
        });
      }
    } catch (e) {}
    return out;
  }

  var previous = [];
  var sortedBy = null;

  if (action === 'sort') {
    // Numbers' sort command takes ONE column — `by` is typed `column`, not a
    // list, and passing an array fails with -1700. There is no multi-key sort
    // to expose, so the tool takes a single key and says so.
    var colNumber = args.column ? etchColumnToNumber(String(args.column).toUpperCase()) : args.columnIndex;
    if (!colNumber) etchFail('BAD_ARG', 'sort needs a column, as a letter ("C") or a 1-based columnIndex.');
    if (colNumber < 1 || colNumber > columnCount) {
      etchFail('BAD_ARG', 'Sort column ' + (args.column || args.columnIndex) + ' is outside the table, which has ' + columnCount + ' columns.');
    }

    var direction = args.direction || 'ascending';
    var options = { by: table.columns[colNumber - 1], direction: direction };

    if (args.inRows) {
      var rowsAddress = etchCheckAddress(table, args.inRows);
      if (rowsAddress.indexOf(':') < 0) etchFail('BAD_ARG', 'inRows needs a range like A2:D20, not a single cell.');
      options.inRows = table.ranges[rowsAddress];
      address = rowsAddress;
    }

    N.sort(table, options);
    sortedBy = { column: etchNumberToColumn(colNumber), columnIndex: colNumber, direction: direction, inRows: args.inRows || null };
  } else if (action === 'transpose') {
    N.transpose(table);
  } else if (action === 'clear') {
    previous = snapshot(range);
    N.clear(range);
  } else if (action === 'merge') {
    if (!address || address.indexOf(':') < 0) etchFail('BAD_ARG', 'merge needs a range like A1:C1, not a single cell.');

    // Numbers refuses to merge a range that straddles a header band, and says
    // only "Impossible de fusionner les cellules sélectionnées" (-10000). That
    // is indistinguishable from every other merge failure, so we catch the case
    // ourselves and name it. Verified: B6:C6 merges, A8:C8 does not, with one
    // header column.
    var ends = address.split(':');
    var pa = /^([A-Z]{1,3})([0-9]{1,7})$/.exec(ends[0]);
    var pb = /^([A-Z]{1,3})([0-9]{1,7})$/.exec(ends[1]);
    var mc1 = Math.min(etchColumnToNumber(pa[1]), etchColumnToNumber(pb[1]));
    var mc2 = Math.max(etchColumnToNumber(pa[1]), etchColumnToNumber(pb[1]));
    var mr1 = Math.min(parseInt(pa[2], 10), parseInt(pb[2], 10));
    var mr2 = Math.max(parseInt(pa[2], 10), parseInt(pb[2], 10));

    var headerCols = 0, headerRows = 0;
    try { headerCols = table.headerColumnCount(); } catch (e) {}
    try { headerRows = table.headerRowCount(); } catch (e) {}

    if (headerCols > 0 && mc1 <= headerCols && mc2 > headerCols) {
      etchFail(
        'UNSUPPORTED',
        address + ' straddles the header column boundary (this table has ' + headerCols + ' header column(s)), and Numbers will not merge across it. Nothing was changed. Merge within the header or within the body.',
        { headerColumnCount: headerCols },
      );
    }
    if (headerRows > 0 && mr1 <= headerRows && mr2 > headerRows) {
      etchFail(
        'UNSUPPORTED',
        address + ' straddles the header row boundary (this table has ' + headerRows + ' header row(s)), and Numbers will not merge across it. Nothing was changed. Merge within the header or within the body.',
        { headerRowCount: headerRows },
      );
    }

    previous = snapshot(range);
    N.merge(range);
  } else if (action === 'unmerge') {
    N.unmerge(range);
  } else {
    etchFail('BAD_ARG', 'Unknown action: ' + action);
  }

  var current = [];
  if (range) current = snapshot(range);

  return {
    docId: String(doc.id()),
    action: action,
    sheetIndex: sheetInfo.index,
    sheetName: sheetInfo.name,
    tableIndex: tableInfo.index,
    tableName: tableInfo.name,
    refHealed: Boolean(sheetInfo.healed || tableInfo.healed),
    address: address,
    rowCount: table.rowCount(),
    columnCount: table.columnCount(),
    sortedBy: sortedBy,
    previous: previous,
    cells: current,
    note:
      action === 'sort'
        ? 'Sorting moves rows, so every cell address you held before this call may now point at different data. Re-locate before your next edit.'
        : action === 'transpose'
          ? 'Transposing swaps rows and columns: every address is now different. Re-run numbers_workbook_map.'
          : '',
  };
}
