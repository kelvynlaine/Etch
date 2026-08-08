/* eslint-disable */
// Structural changes: add or remove rows and columns, resize, rename, adjust
// header and footer bands.
//
// Numbers is the one iWork app that lets automation build structure. A new
// sheet or table lands at the END of its collection — the opposite of Keynote,
// where new items land at the front — so the created object is reported with
// its index rather than left for the caller to guess.
//
// Every removal is reported with what it contained, because iWork autosaves and
// this log is the only rollback trail Etch controls.

function main(args) {
  var app = etchApp(args.bundleId);
  var N = app; // Numbers hosts the row/column commands at application level.
  var doc = etchResolveDoc(app, args.docId).doc;

  var sheetInfo = etchResolveSheet(doc, args.sheetIndex, args.sheetName);
  var sheet = sheetInfo.sheet;

  etchGuardUnsaved(doc, args.force);

  var action = args.action;

  /* ---------------------------------------------------------- new sheet ---- */
  if (action === 'addSheet') {
    var before = doc.sheets.length;
    var newSheet = app.Sheet(args.name ? { name: args.name } : {});
    doc.sheets.push(newSheet);
    var afterSheets = doc.sheets.name();
    return {
      docId: String(doc.id()),
      action: action,
      sheetIndex: afterSheets.length,
      sheetName: String(afterSheets[afterSheets.length - 1]),
      tableIndex: null,
      tableName: null,
      refHealed: false,
      rowCount: null,
      columnCount: null,
      created: { kind: 'sheet', index: afterSheets.length, name: String(afterSheets[afterSheets.length - 1]) },
      removed: [],
      note: 'A new sheet is appended at the end, and Numbers gives it one default table.',
      sheetCountBefore: before,
      sheetCountAfter: afterSheets.length,
    };
  }

  /* ---------------------------------------------------------- new table ---- */
  if (action === 'addTable') {
    var tablesBefore = sheet.tables.length;
    var spec = {};
    if (args.name) spec.name = args.name;
    if (args.rowCount) spec.rowCount = args.rowCount;
    if (args.columnCount) spec.columnCount = args.columnCount;
    sheet.tables.push(app.Table(spec));
    var tableNames = sheet.tables.name();
    var newIndex = tableNames.length;
    var created = sheet.tables[newIndex - 1];
    return {
      docId: String(doc.id()),
      action: action,
      sheetIndex: sheetInfo.index,
      sheetName: sheetInfo.name,
      tableIndex: newIndex,
      tableName: String(tableNames[newIndex - 1]),
      refHealed: Boolean(sheetInfo.healed),
      rowCount: created.rowCount(),
      columnCount: created.columnCount(),
      created: { kind: 'table', index: newIndex, name: String(tableNames[newIndex - 1]) },
      removed: [],
      note: 'A new table is appended at the end of the sheet, not the front.',
      tableCountBefore: tablesBefore,
      tableCountAfter: tableNames.length,
    };
  }

  /* ----------------------------------------------- everything else: a table */
  var tableInfo = etchResolveTable(sheet, args.tableIndex, args.tableName);
  var table = tableInfo.table;
  var rowsBefore = table.rowCount();
  var colsBefore = table.columnCount();
  var removed = [];
  var applied = [];

  function rowValues(rowNumber) {
    var out = [];
    try {
      var vals = table.rows[rowNumber - 1].cells.value();
      for (var i = 0; i < vals.length; i++) {
        out.push(vals[i] === undefined || vals[i] === null ? null : vals[i] instanceof Date ? vals[i].toISOString() : vals[i]);
      }
    } catch (e) {}
    return out;
  }

  function columnValues(colNumber) {
    var out = [];
    try {
      var vals = table.columns[colNumber - 1].cells.value();
      for (var i = 0; i < vals.length; i++) {
        out.push(vals[i] === undefined || vals[i] === null ? null : vals[i] instanceof Date ? vals[i].toISOString() : vals[i]);
      }
    } catch (e) {}
    return out;
  }

  if (action === 'rename') {
    if (!args.name) etchFail('BAD_ARG', 'rename needs a name.');
    table.name = args.name;
    applied.push('name');
  } else if (action === 'addRows') {
    var count = args.count || 1;
    if (args.at) {
      // Positional insert: repeat the single-row command so the new rows land
      // together, in order, at the anchor.
      if (args.at < 1 || args.at > rowsBefore) {
        etchFail('BAD_ARG', 'Row ' + args.at + ' is outside the table, which has ' + rowsBefore + ' rows.');
      }
      for (var ar = 0; ar < count; ar++) {
        var anchor = table.rows[args.at - 1 + (args.placement === 'above' ? 0 : ar)];
        if (args.placement === 'above') N.addRowAbove(anchor);
        else N.addRowBelow(anchor);
      }
    } else {
      table.rowCount = rowsBefore + count;
    }
    applied.push('rows');
  } else if (action === 'addColumns') {
    var ccount = args.count || 1;
    if (args.at) {
      if (args.at < 1 || args.at > colsBefore) {
        etchFail('BAD_ARG', 'Column ' + args.at + ' is outside the table, which has ' + colsBefore + ' columns.');
      }
      for (var ac = 0; ac < ccount; ac++) {
        var canchor = table.columns[args.at - 1 + (args.placement === 'before' ? 0 : ac)];
        if (args.placement === 'before') N.addColumnBefore(canchor);
        else N.addColumnAfter(canchor);
      }
    } else {
      table.columnCount = colsBefore + ccount;
    }
    applied.push('columns');
  } else if (action === 'removeRows') {
    if (!args.at) etchFail('BAD_ARG', 'removeRows needs `at`, the 1-based row to start from.');
    var rcount = args.count || 1;
    if (args.at < 1 || args.at + rcount - 1 > rowsBefore) {
      etchFail('BAD_ARG', 'Rows ' + args.at + '-' + (args.at + rcount - 1) + ' are outside the table, which has ' + rowsBefore + ' rows.');
    }
    // Remove from the bottom up: removing row N shifts everything below it.
    for (var rr = args.at + rcount - 1; rr >= args.at; rr--) {
      removed.push({ kind: 'row', index: rr, values: rowValues(rr) });
      N.remove(table.rows[rr - 1]);
    }
    applied.push('rows');
  } else if (action === 'removeColumns') {
    if (!args.at) etchFail('BAD_ARG', 'removeColumns needs `at`, the 1-based column to start from.');
    var xcount = args.count || 1;
    if (args.at < 1 || args.at + xcount - 1 > colsBefore) {
      etchFail('BAD_ARG', 'Columns ' + args.at + '-' + (args.at + xcount - 1) + ' are outside the table, which has ' + colsBefore + ' columns.');
    }
    for (var xx = args.at + xcount - 1; xx >= args.at; xx--) {
      removed.push({ kind: 'column', index: xx, address: etchNumberToColumn(xx), values: columnValues(xx) });
      N.remove(table.columns[xx - 1]);
    }
    applied.push('columns');
  } else if (action === 'resize') {
    if (args.rowCount) {
      // Shrinking discards the rows below the new count. Record them first.
      if (args.rowCount < rowsBefore) {
        for (var dr = rowsBefore; dr > args.rowCount; dr--) removed.push({ kind: 'row', index: dr, values: rowValues(dr) });
      }
      table.rowCount = args.rowCount;
      applied.push('rowCount');
    }
    if (args.columnCount) {
      if (args.columnCount < colsBefore) {
        for (var dc = colsBefore; dc > args.columnCount; dc--) {
          removed.push({ kind: 'column', index: dc, address: etchNumberToColumn(dc), values: columnValues(dc) });
        }
      }
      table.columnCount = args.columnCount;
      applied.push('columnCount');
    }
  } else if (action === 'bands') {
    if (args.headerRowCount !== undefined && args.headerRowCount !== null) {
      table.headerRowCount = args.headerRowCount;
      applied.push('headerRowCount');
    }
    if (args.headerColumnCount !== undefined && args.headerColumnCount !== null) {
      table.headerColumnCount = args.headerColumnCount;
      applied.push('headerColumnCount');
    }
    if (args.footerRowCount !== undefined && args.footerRowCount !== null) {
      table.footerRowCount = args.footerRowCount;
      applied.push('footerRowCount');
    }
    if (applied.length === 0) {
      etchFail('BAD_ARG', 'bands needs at least one of headerRowCount, headerColumnCount or footerRowCount.');
    }
  } else {
    etchFail('BAD_ARG', 'Unknown action: ' + action);
  }

  return {
    docId: String(doc.id()),
    action: action,
    sheetIndex: sheetInfo.index,
    sheetName: sheetInfo.name,
    tableIndex: tableInfo.index,
    tableName: String(table.name()),
    refHealed: Boolean(sheetInfo.healed || tableInfo.healed),
    applied: applied,
    rowCount: table.rowCount(),
    columnCount: table.columnCount(),
    rowCountBefore: rowsBefore,
    columnCountBefore: colsBefore,
    created: null,
    removed: removed,
    note: removed.length
      ? 'The removed contents are reported above — that is the only record of them Etch keeps. ⌘Z in Numbers still works while the document is open.'
      : '',
  };
}
