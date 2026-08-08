/**
 * Numbers mutate operations.
 *
 * Numbers is the one iWork app where automation can build as well as edit —
 * sheets, tables, rows, columns, sorting, merging all work. The tools stay
 * split by intent rather than by convenience: writing values, formatting,
 * restructuring and range-wide commands are four tools, because they fail
 * differently and a combined one would let a formatting request quietly
 * overwrite data.
 */

import { z } from 'zod';

import { runJxa } from '../../../osa/runner.ts';
import { defineOperation } from '../../../registry/registry.ts';
import { DEADLINES } from '../../../registry/types.ts';
import { APPS, CellStyleOutSchema, CellStyleSchema, cellStyleOut } from '../../../schema/common.ts';
import { documentRef } from '../../../ref/ref.ts';
import {
  CellSchema,
  DocRefSchema,
  TableRefSchema,
  parseTableRef,
  rangeRef,
  sheetRef,
  tableRef,
  type RawCell,
} from '../refs.ts';

const BUNDLE = APPS.numbers.bundleId;
const APP_NAME = APPS.numbers.displayName;

const ForceSchema = z
  .boolean()
  .default(false)
  .describe(
    'Proceed even though the document has unsaved changes of its own. Only ever needed once per document — Etch stops asking after its first edit.',
  );

const PreviousCellSchema = z.object({
  address: z.string().nullable(),
  value: z.union([z.string(), z.number(), z.boolean()]).nullable(),
});

/* ----------------------------------------------------- numbers_write_cells */

defineOperation({
  id: 'numbers_write_cells',
  app: 'numbers',
  family: 'mutate',
  effect: 'write',
  title: 'Write cells',
  description:
    'Write a row-major grid of values into a table starting at an A1 address. Only the addressed cells change; a null skips its cell. Formulas go in as text with English function names ("=SUM(B2:B9)") and read back in the system language. A grid that would run off the edge is refused with nothing written unless grow is true.',
  lang: 'jxa',
  deadlineMs: DEADLINES.mutate,
  lock: 'numbers',
  input: z.object({
    tableRef: TableRefSchema,
    address: z.string().min(2).describe('Top-left cell of the grid, e.g. "B2".'),
    values: z
      .array(z.array(z.union([z.string(), z.number(), z.boolean(), z.null()])))
      .min(1)
      .describe('Rows of values, laid down from the address. null leaves a cell alone.'),
    grow: z
      .boolean()
      .default(false)
      .describe('Extend the table when the grid runs past its edge, instead of refusing.'),
    style: CellStyleSchema.optional().describe('Formatting for the block just written.'),
    force: ForceSchema,
  }),
  output: z.object({
    tableRef: z.string(),
    rangeRef: z.string(),
    sheetIndex: z.number(),
    sheetName: z.string(),
    tableIndex: z.number(),
    tableName: z.string(),
    refHealed: z.boolean(),
    address: z.string().describe('The full block that was written, as an A1 range.'),
    written: z.number(),
    skipped: z.number().describe('Cells left alone because the grid held null there.'),
    appliedStyle: z.array(z.string()),
    rowCount: z.number(),
    columnCount: z.number(),
    previous: z.array(PreviousCellSchema).describe('What those cells held before. The only rollback record Etch keeps.'),
    cells: z.array(CellSchema),
  }),
  async run(input, ctx) {
    const target = parseTableRef(input.tableRef);

    const result = await runJxa<{
      docId: string;
      sheetIndex: number;
      sheetName: string;
      tableIndex: number;
      tableName: string;
      refHealed: boolean;
      address: string;
      written: number;
      skipped: number;
      appliedStyle: string[];
      rowCount: number;
      columnCount: number;
      previous: Array<{ address: string | null; value: string | number | boolean | null }>;
      cells: RawCell[];
    }>({
      scriptId: 'numbers/write-cells',
      args: {
        bundleId: BUNDLE,
        docId: target.docId,
        sheetIndex: target.sheetIndex,
        sheetName: target.sheetName,
        tableIndex: target.tableIndex,
        tableName: target.tableName,
        address: input.address,
        values: input.values,
        grow: input.grow,
        style: input.style,
        force: input.force,
      },
      deadlineMs: DEADLINES.mutate,
      signal: ctx.signal,
      app: APP_NAME,
    });

    const { docId, ...rest } = result.value;
    return {
      tableRef: tableRef(docId, rest.sheetIndex, rest.sheetName, rest.tableIndex, rest.tableName),
      rangeRef: rangeRef(docId, rest.sheetIndex, rest.sheetName, rest.tableIndex, rest.tableName, rest.address),
      ...rest,
    };
  },
});

/* ---------------------------------------------------- numbers_format_range */

defineOperation({
  id: 'numbers_format_range',
  app: 'numbers',
  family: 'mutate',
  effect: 'write',
  title: 'Format a range',
  description:
    'Set font, size, text and background colour, alignment, wrapping or cell format on one cell or an A1 range, without touching any value. Numbers wants a PostScript font name ("HelveticaNeue-Bold"); a display name with spaces is refused with an error that says so.',
  lang: 'jxa',
  deadlineMs: DEADLINES.mutate,
  lock: 'numbers',
  input: z.object({
    tableRef: TableRefSchema,
    address: z.string().min(2).describe('An A1 cell or range.'),
    style: CellStyleSchema,
    force: ForceSchema,
  }),
  output: z.object({
    tableRef: z.string(),
    rangeRef: z.string(),
    sheetIndex: z.number(),
    sheetName: z.string(),
    tableIndex: z.number(),
    tableName: z.string(),
    refHealed: z.boolean(),
    address: z.string(),
    cellCount: z.number(),
    applied: z.array(z.string()),
    previous: CellStyleOutSchema,
    current: CellStyleOutSchema,
  }),
  async run(input, ctx) {
    const target = parseTableRef(input.tableRef);

    const result = await runJxa<{
      docId: string;
      sheetIndex: number;
      sheetName: string;
      tableIndex: number;
      tableName: string;
      refHealed: boolean;
      address: string;
      cellCount: number;
      applied: string[];
      previous: Record<string, unknown>;
      current: Record<string, unknown>;
    }>({
      scriptId: 'numbers/format-range',
      args: {
        bundleId: BUNDLE,
        docId: target.docId,
        sheetIndex: target.sheetIndex,
        sheetName: target.sheetName,
        tableIndex: target.tableIndex,
        tableName: target.tableName,
        address: input.address,
        style: input.style,
        force: input.force,
      },
      deadlineMs: DEADLINES.mutate,
      signal: ctx.signal,
      app: APP_NAME,
    });

    const v = result.value;
    return {
      tableRef: tableRef(v.docId, v.sheetIndex, v.sheetName, v.tableIndex, v.tableName),
      rangeRef: rangeRef(v.docId, v.sheetIndex, v.sheetName, v.tableIndex, v.tableName, v.address),
      sheetIndex: v.sheetIndex,
      sheetName: v.sheetName,
      tableIndex: v.tableIndex,
      tableName: v.tableName,
      refHealed: v.refHealed,
      address: v.address,
      cellCount: v.cellCount,
      applied: v.applied,
      previous: cellStyleOut(v.previous),
      current: cellStyleOut(v.current),
    };
  },
});

/* -------------------------------------------------- numbers_table_structure */

defineOperation({
  id: 'numbers_table_structure',
  app: 'numbers',
  family: 'mutate',
  effect: 'write',
  title: 'Add or remove sheets, tables, rows and columns',
  description:
    'Structural changes: create a sheet or table, add or remove rows and columns at a position, resize a table, rename it, or set its header and footer bands. Removals report what they contained. New sheets and tables are appended at the END of their collection.',
  lang: 'jxa',
  deadlineMs: DEADLINES.mutate,
  lock: 'numbers',
  input: z.object({
    tableRef: TableRefSchema.describe(
      'Table ref. For addSheet only the document matters; for addTable, the sheet.',
    ),
    action: z
      .enum(['addSheet', 'addTable', 'addRows', 'addColumns', 'removeRows', 'removeColumns', 'resize', 'rename', 'bands'])
      .describe('What to do.'),
    name: z.string().optional().describe('Name for addSheet, addTable or rename.'),
    count: z.number().int().min(1).max(1000).default(1).describe('How many rows or columns to add or remove.'),
    at: z
      .number()
      .int()
      .min(1)
      .optional()
      .describe('1-based row or column to act on. For adds, omit to append at the end.'),
    placement: z
      .enum(['above', 'below', 'before', 'after'])
      .default('below')
      .describe('Where new rows (above/below) or columns (before/after) go relative to `at`.'),
    rowCount: z.number().int().min(1).max(100000).optional().describe('Target size for resize, or for addTable.'),
    columnCount: z.number().int().min(1).max(1000).optional(),
    headerRowCount: z.number().int().min(0).max(5).optional().describe('For the bands action.'),
    headerColumnCount: z.number().int().min(0).max(5).optional(),
    footerRowCount: z.number().int().min(0).max(5).optional(),
    force: ForceSchema,
  }),
  output: z.object({
    docRef: z.string(),
    ref: z.string().describe('The sheet or table this acted on, or created.'),
    action: z.string(),
    sheetIndex: z.number(),
    sheetName: z.string(),
    tableIndex: z.number().nullable(),
    tableName: z.string().nullable(),
    refHealed: z.boolean(),
    applied: z.array(z.string()),
    rowCount: z.number().nullable(),
    columnCount: z.number().nullable(),
    rowCountBefore: z.number().optional(),
    columnCountBefore: z.number().optional(),
    created: z
      .object({ kind: z.enum(['sheet', 'table']), index: z.number(), name: z.string() })
      .nullable(),
    removed: z
      .array(
        z.object({
          kind: z.enum(['row', 'column']),
          index: z.number(),
          address: z.string().optional(),
          values: z.array(z.union([z.string(), z.number(), z.boolean(), z.null()])),
        }),
      )
      .describe('What each removed row or column held. The only record of it Etch keeps.'),
    note: z.string(),
  }),
  async run(input, ctx) {
    const target = parseTableRef(input.tableRef);

    const result = await runJxa<{
      docId: string;
      action: string;
      sheetIndex: number;
      sheetName: string;
      tableIndex: number | null;
      tableName: string | null;
      refHealed: boolean;
      applied?: string[];
      rowCount: number | null;
      columnCount: number | null;
      rowCountBefore?: number;
      columnCountBefore?: number;
      created: { kind: 'sheet' | 'table'; index: number; name: string } | null;
      removed: Array<{
        kind: 'row' | 'column';
        index: number;
        address?: string;
        values: Array<string | number | boolean | null>;
      }>;
      note: string;
    }>({
      scriptId: 'numbers/table-structure',
      args: {
        bundleId: BUNDLE,
        docId: target.docId,
        sheetIndex: target.sheetIndex,
        sheetName: target.sheetName,
        tableIndex: target.tableIndex,
        tableName: target.tableName,
        action: input.action,
        name: input.name,
        count: input.count,
        at: input.at,
        placement: input.placement,
        rowCount: input.rowCount,
        columnCount: input.columnCount,
        headerRowCount: input.headerRowCount,
        headerColumnCount: input.headerColumnCount,
        footerRowCount: input.footerRowCount,
        force: input.force,
      },
      deadlineMs: DEADLINES.mutate,
      signal: ctx.signal,
      app: APP_NAME,
    });

    const v = result.value;
    return {
      docRef: documentRef('numbers', v.docId),
      ref:
        v.tableIndex && v.tableName
          ? tableRef(v.docId, v.sheetIndex, v.sheetName, v.tableIndex, v.tableName)
          : sheetRef(v.docId, v.sheetIndex, v.sheetName),
      action: v.action,
      sheetIndex: v.sheetIndex,
      sheetName: v.sheetName,
      tableIndex: v.tableIndex,
      tableName: v.tableName,
      refHealed: v.refHealed,
      applied: v.applied ?? [],
      rowCount: v.rowCount,
      columnCount: v.columnCount,
      ...(v.rowCountBefore !== undefined ? { rowCountBefore: v.rowCountBefore } : {}),
      ...(v.columnCountBefore !== undefined ? { columnCountBefore: v.columnCountBefore } : {}),
      created: v.created,
      removed: v.removed,
      note: v.note,
    };
  },
});

/* ------------------------------------------------------ numbers_range_ops */

defineOperation({
  id: 'numbers_range_ops',
  app: 'numbers',
  family: 'mutate',
  effect: 'write',
  title: 'Sort, clear, merge, unmerge or transpose',
  description:
    'Commands that act on a whole table or range: sort rows by a column, clear a range, merge or unmerge cells, transpose a table. Numbers sorts by exactly one column — it has no multi-key sort. Sorting and transposing move data, so every address you were holding becomes stale; the result says so.',
  lang: 'jxa',
  deadlineMs: DEADLINES.mutate,
  lock: 'numbers',
  input: z.object({
    tableRef: TableRefSchema,
    action: z.enum(['sort', 'clear', 'merge', 'unmerge', 'transpose']),
    address: z.string().optional().describe('The range for clear, merge and unmerge. Not used by sort or transpose.'),
    column: z.string().optional().describe('Sort key as a column letter, e.g. "C".'),
    columnIndex: z.number().int().min(1).optional().describe('Sort key as a 1-based column number, as an alternative.'),
    direction: z.enum(['ascending', 'descending']).default('ascending'),
    inRows: z
      .string()
      .optional()
      .describe('Limit a sort to these rows, as a range like A2:D20. Omit to sort the whole table.'),
    force: ForceSchema,
  }),
  output: z.object({
    tableRef: z.string(),
    action: z.string(),
    sheetIndex: z.number(),
    sheetName: z.string(),
    tableIndex: z.number(),
    tableName: z.string(),
    refHealed: z.boolean(),
    address: z.string().nullable(),
    rowCount: z.number(),
    columnCount: z.number(),
    sortedBy: z
      .object({
        column: z.string(),
        columnIndex: z.number(),
        direction: z.string(),
        inRows: z.string().nullable(),
      })
      .nullable(),
    previous: z.array(PreviousCellSchema),
    cells: z.array(PreviousCellSchema),
    note: z.string(),
  }),
  async run(input, ctx) {
    const target = parseTableRef(input.tableRef);

    const result = await runJxa<{
      docId: string;
      action: string;
      sheetIndex: number;
      sheetName: string;
      tableIndex: number;
      tableName: string;
      refHealed: boolean;
      address: string | null;
      rowCount: number;
      columnCount: number;
      sortedBy: { column: string; columnIndex: number; direction: string; inRows: string | null } | null;
      previous: Array<{ address: string | null; value: string | number | boolean | null }>;
      cells: Array<{ address: string | null; value: string | number | boolean | null }>;
      note: string;
    }>({
      scriptId: 'numbers/range-ops',
      args: {
        bundleId: BUNDLE,
        docId: target.docId,
        sheetIndex: target.sheetIndex,
        sheetName: target.sheetName,
        tableIndex: target.tableIndex,
        tableName: target.tableName,
        action: input.action,
        address: input.address ?? target.address,
        column: input.column,
        columnIndex: input.columnIndex,
        direction: input.direction,
        inRows: input.inRows,
        force: input.force,
      },
      deadlineMs: DEADLINES.mutate,
      signal: ctx.signal,
      app: APP_NAME,
    });

    const v = result.value;
    return {
      tableRef: tableRef(v.docId, v.sheetIndex, v.sheetName, v.tableIndex, v.tableName),
      action: v.action,
      sheetIndex: v.sheetIndex,
      sheetName: v.sheetName,
      tableIndex: v.tableIndex,
      tableName: v.tableName,
      refHealed: v.refHealed,
      address: v.address,
      rowCount: v.rowCount,
      columnCount: v.columnCount,
      sortedBy: v.sortedBy,
      previous: v.previous,
      cells: v.cells,
      note: v.note,
    };
  },
});
