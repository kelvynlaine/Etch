/* eslint-disable */
// Read or write a rectangular block of cells in a Pages table.
//
// Pages tables look like Numbers tables in the dictionary and behave nothing
// like them. Verified on this machine:
//
//   table.cells['A1']        -> "Il est impossible d'obtenir l'objet."
//   table.ranges['A1:C3'].cells / .fontSize
//                            -> "Impossible de récupérer les valeurs de la plage."
//   table.cells.value()      -> every cell, row-major, in one Apple Event  ✓
//   table.cells[n].value = x -> writes                                     ✓
//
// So: no named cells and no ranges. We address by linear index — for a table
// C columns wide, cell (row, col) is at index (row-1)*C + (col-1) — and we
// verify against `name()` rather than trusting the arithmetic blind. Styling is
// applied cell by cell for the same reason: the range object cannot carry it.

function main(args) {
  var app = etchApp(args.bundleId);
  var doc = etchResolveDoc(app, args.docId).doc;

  var names;
  try {
    names = doc.tables.name();
  } catch (e) {
    names = [];
  }
  if (names.length === 0) {
    etchFail(
      'STALE_REF',
      'This document contains no tables, and Pages cannot create one through automation. Add it in Pages first.',
    );
  }

  // Resolve by index, healing from the name — a table is identified far more
  // reliably by its name than by its position among the document's tables.
  var index = args.tableIndex || 1;
  var healed = false;
  if (args.tableName) {
    var atIndex = index >= 1 && index <= names.length ? String(names[index - 1]) : null;
    if (atIndex !== args.tableName) {
      var found = -1;
      for (var i = 0; i < names.length; i++) if (String(names[i]) === args.tableName) found = i;
      if (found < 0) {
        etchFail('STALE_REF', 'No table named "' + args.tableName + '" in this document.', { available: names });
      }
      index = found + 1;
      healed = true;
    }
  } else if (index < 1 || index > names.length) {
    etchFail('STALE_REF', 'No table at index ' + index + '; the document has ' + names.length + '.', {
      available: names,
    });
  }

  var table = doc.tables[index - 1];
  var rowCount = table.rowCount();
  var columnCount = table.columnCount();
  var address = etchCheckAddress(table, args.address);

  // The rectangle, in 1-based row/column terms.
  var ends = address.split(':');
  var a = /^([A-Z]{1,3})([0-9]{1,7})$/.exec(ends[0]);
  var b = ends.length > 1 ? /^([A-Z]{1,3})([0-9]{1,7})$/.exec(ends[1]) : a;
  var col1 = Math.min(etchColumnToNumber(a[1]), etchColumnToNumber(b[1]));
  var col2 = Math.max(etchColumnToNumber(a[1]), etchColumnToNumber(b[1]));
  var row1 = Math.min(parseInt(a[2], 10), parseInt(b[2], 10));
  var row2 = Math.max(parseInt(a[2], 10), parseInt(b[2], 10));
  var span = (col2 - col1 + 1) * (row2 - row1 + 1);

  var maxCells = args.maxCells || 400;
  if (span > maxCells) {
    etchFail(
      'BAD_ARG',
      address + ' covers ' + span + ' cells, over the ' + maxCells + '-cell limit for one call. Ask for a smaller range, or raise maxCells.',
      { cells: span, maxCells: maxCells },
    );
  }

  /** Linear position of a 1-based (row, col) in the flat cell list. */
  function at(row, col) {
    return (row - 1) * columnCount + (col - 1);
  }

  /** Every cell in the table, in four plural reads rather than four per cell. */
  function snapshot() {
    var values = [], formatted = [], formulas = [], addresses = [];
    try { values = table.cells.value(); } catch (e) {}
    try { formatted = table.cells.formattedValue(); } catch (e) {}
    try { formulas = table.cells.formula(); } catch (e) {}
    try { addresses = table.cells.name(); } catch (e) {}

    var out = [];
    for (var r = row1; r <= row2; r++) {
      for (var c = col1; c <= col2; c++) {
        var k = at(r, c);
        var raw = values[k];
        out.push({
          address: addresses[k] === undefined ? etchNumberToColumn(c) + r : String(addresses[k]),
          value: raw === undefined || raw === null ? null : raw instanceof Date ? raw.toISOString() : raw,
          formatted: formatted[k] === undefined || formatted[k] === null ? null : String(formatted[k]),
          // Read back localised: a formula sent as "=SUM(...)" returns "=SOMME(...)" on a French system.
          formula: formulas[k] === undefined || formulas[k] === null ? null : String(formulas[k]),
        });
      }
    }
    return out;
  }

  if (args.mode === 'read') {
    return {
      docId: String(doc.id()),
      tableIndex: index,
      tableName: String(names[index - 1]),
      refHealed: healed,
      address: address,
      rowCount: rowCount,
      columnCount: columnCount,
      cells: snapshot(),
      written: 0,
      style: args.includeStyle ? etchReadCellStyle(table.cells[at(row1, col1)]) : null,
    };
  }

  // --- write -----------------------------------------------------------------
  etchGuardUnsaved(doc, args.force);

  var before = snapshot();
  var written = 0;

  if (args.values && args.values.length) {
    for (var vr = 0; vr < args.values.length; vr++) {
      var rowValues = args.values[vr];
      for (var vc = 0; vc < rowValues.length; vc++) {
        var value = rowValues[vc];
        if (value === null || value === undefined) continue;

        var row = row1 + vr;
        var col = col1 + vc;
        if (row > rowCount || col > columnCount) {
          etchFail(
            'BAD_ARG',
            'The values grid runs past the table at ' + etchNumberToColumn(col) + row + '; it spans A1:' +
              etchNumberToColumn(columnCount) + rowCount + '. ' + written + ' cell(s) were already written.',
            { written: written, rowCount: rowCount, columnCount: columnCount },
          );
        }

        // Check the arithmetic against the cell's own address before writing:
        // a merged cell shifts the flat list, and writing into the wrong cell
        // silently is exactly the failure this whole design exists to prevent.
        var cell = table.cells[at(row, col)];
        var want = etchNumberToColumn(col) + row;
        var actual;
        try {
          actual = String(cell.name());
        } catch (e) {
          actual = null;
        }
        if (actual !== want) {
          etchFail(
            'UNSUPPORTED',
            'Cell ' + want + ' is not where it should be in this table (found ' + actual + ' instead), which usually means merged cells. ' +
              written + ' cell(s) were written before this; nothing further was attempted.',
            { expected: want, actual: actual, written: written },
          );
        }

        // Formulas go in as text through `value`; `formula` is read-only.
        cell.value = value;
        written++;
      }
    }
  }

  // Pages has no working range object, so styling is per cell.
  var appliedStyle = [];
  if (args.style) {
    for (var sr = row1; sr <= row2; sr++) {
      for (var sc = col1; sc <= col2; sc++) {
        appliedStyle = etchApplyCellStyle(table.cells[at(sr, sc)], args.style);
      }
    }
  }

  if (written === 0 && appliedStyle.length === 0) {
    etchFail('BAD_ARG', 'Nothing to do: pass values, style, or both.');
  }

  return {
    docId: String(doc.id()),
    tableIndex: index,
    tableName: String(names[index - 1]),
    refHealed: healed,
    address: address,
    rowCount: rowCount,
    columnCount: columnCount,
    written: written,
    appliedStyle: appliedStyle,
    previous: before,
    cells: snapshot(),
    style: null,
  };
}
