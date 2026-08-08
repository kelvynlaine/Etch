/**
 * Numbers locate operations.
 *
 * The map is metadata only, the search returns addresses, and the read is
 * capped at a cell count you have to raise deliberately. Between them you can
 * answer "where is the Q3 total?" without ever pulling a workbook into context.
 */

import { z } from 'zod';

import { runJxa } from '../../../osa/runner.ts';
import { defineOperation } from '../../../registry/registry.ts';
import { DEADLINES } from '../../../registry/types.ts';
import { APPS, CellStyleOutSchema, cellStyleOut } from '../../../schema/common.ts';
import { documentRef } from '../../../ref/ref.ts';
import {
  CellSchema,
  DocRefSchema,
  TableRefSchema,
  docIdOf,
  parseTableRef,
  rangeRef,
  sheetRef,
  tableRef,
  type RawCell,
} from '../refs.ts';

const BUNDLE = APPS.numbers.bundleId;
const APP_NAME = APPS.numbers.displayName;

/* ---------------------------------------------------- numbers_workbook_map */

defineOperation({
  id: 'numbers_workbook_map',
  app: 'numbers',
  family: 'locate',
  effect: 'read',
  title: 'Map a workbook',
  description:
    'List the sheets and tables of a document with their refs, dimensions and header/footer bands — no cell values. Start here: every other Numbers tool addresses a table this returns.',
  lang: 'jxa',
  deadlineMs: DEADLINES.locate,
  lock: 'numbers',
  input: z.object({
    docRef: DocRefSchema,
    offset: z.number().int().min(0).default(0).describe('0-based index of the first sheet.'),
    limit: z.number().int().min(1).max(200).default(20).describe('How many sheets to return.'),
  }),
  output: z.object({
    docRef: z.string(),
    name: z.string(),
    path: z.string().nullable(),
    modified: z.boolean(),
    sheetCount: z.number(),
    offset: z.number(),
    returned: z.number(),
    hasMore: z.boolean(),
    sheets: z.array(
      z.object({
        ref: z.string(),
        index: z.number(),
        name: z.string(),
        tableCount: z.number(),
        tables: z.array(
          z.object({
            ref: z.string().describe('Pass this to numbers_read_range, numbers_write_cells, etc.'),
            index: z.number(),
            name: z.string(),
            rowCount: z.number().nullable(),
            columnCount: z.number().nullable(),
            extent: z.string().nullable().describe('The table as an A1 range, e.g. A1:D24.'),
            headerRowCount: z.number().nullable(),
            headerColumnCount: z.number().nullable(),
            footerRowCount: z.number().nullable(),
          }),
        ),
      }),
    ),
  }),
  async run(input, ctx) {
    const result = await runJxa<{
      docId: string;
      name: string;
      path: string | null;
      modified: boolean;
      sheetCount: number;
      offset: number;
      returned: number;
      sheets: Array<{
        index: number;
        name: string;
        tableCount: number;
        tables: Array<{
          index: number;
          name: string;
          rowCount: number | null;
          columnCount: number | null;
          extent: string | null;
          headerRowCount: number | null;
          headerColumnCount: number | null;
          footerRowCount: number | null;
        }>;
      }>;
    }>({
      scriptId: 'numbers/workbook-map',
      args: { bundleId: BUNDLE, docId: docIdOf(input.docRef), offset: input.offset, limit: input.limit },
      deadlineMs: DEADLINES.locate,
      signal: ctx.signal,
      app: APP_NAME,
    });

    const v = result.value;
    return {
      docRef: documentRef('numbers', v.docId),
      name: v.name,
      path: v.path,
      modified: v.modified,
      sheetCount: v.sheetCount,
      offset: v.offset,
      returned: v.returned,
      hasMore: v.offset + v.returned < v.sheetCount,
      sheets: v.sheets.map((sheet) => ({
        ref: sheetRef(v.docId, sheet.index, sheet.name),
        index: sheet.index,
        name: sheet.name,
        tableCount: sheet.tableCount,
        tables: sheet.tables.map((table) => ({
          ref: tableRef(v.docId, sheet.index, sheet.name, table.index, table.name),
          ...table,
        })),
      })),
    };
  },
});

/* ------------------------------------------------------ numbers_find_cells */

defineOperation({
  id: 'numbers_find_cells',
  app: 'numbers',
  family: 'locate',
  effect: 'read',
  title: 'Find cells by content',
  description:
    'Search a workbook for cells whose value, displayed text or formula matches a string or regex, and return their addresses. Note that formulas are stored in the system language, so on a French system search for SOMME rather than SUM.',
  lang: 'jxa',
  deadlineMs: DEADLINES.locate,
  lock: 'numbers',
  input: z.object({
    docRef: DocRefSchema,
    query: z.string().min(1),
    regex: z.boolean().default(false),
    exact: z.boolean().default(false).describe('Require the whole cell to equal the query rather than contain it.'),
    caseSensitive: z.boolean().default(false),
    searchFormulas: z.boolean().default(false).describe('Also match against each cell\'s formula.'),
    sheetIndex: z.number().int().min(1).optional().describe('Restrict to one sheet.'),
    tableName: z.string().optional().describe('Restrict to tables with this exact name.'),
    limit: z.number().int().min(1).max(200).default(50),
  }),
  output: z.object({
    docRef: z.string(),
    sheetCount: z.number(),
    scannedTables: z.number(),
    scannedCells: z.number(),
    matchCount: z.number(),
    truncated: z.boolean(),
    matches: z.array(
      z.object({
        ref: z.string().describe('A cell ref, ready for numbers_write_cells or numbers_format_range.'),
        tableRef: z.string(),
        sheetIndex: z.number(),
        sheetName: z.string(),
        tableIndex: z.number(),
        tableName: z.string(),
        address: z.string().nullable(),
        matchedIn: z.enum(['value', 'formatted', 'formula']),
        value: z.union([z.string(), z.number(), z.boolean()]).nullable(),
        formatted: z.string().nullable(),
        formula: z.string().nullable(),
      }),
    ),
  }),
  async run(input, ctx) {
    const result = await runJxa<{
      docId: string;
      sheetCount: number;
      scannedTables: number;
      scannedCells: number;
      matchCount: number;
      truncated: boolean;
      matches: Array<{
        sheetIndex: number;
        sheetName: string;
        tableIndex: number;
        tableName: string;
        address: string | null;
        matchedIn: 'value' | 'formatted' | 'formula';
        value: string | number | boolean | null;
        formatted: string | null;
        formula: string | null;
      }>;
    }>({
      scriptId: 'numbers/find-cells',
      args: {
        bundleId: BUNDLE,
        docId: docIdOf(input.docRef),
        query: input.query,
        regex: input.regex,
        exact: input.exact,
        caseSensitive: input.caseSensitive,
        searchFormulas: input.searchFormulas,
        sheetIndex: input.sheetIndex,
        tableName: input.tableName,
        limit: input.limit,
      },
      deadlineMs: DEADLINES.locate,
      signal: ctx.signal,
      app: APP_NAME,
    });

    const v = result.value;
    return {
      docRef: documentRef('numbers', v.docId),
      sheetCount: v.sheetCount,
      scannedTables: v.scannedTables,
      scannedCells: v.scannedCells,
      matchCount: v.matchCount,
      truncated: v.truncated,
      matches: v.matches.map((match) => ({
        ref: match.address
          ? rangeRef(v.docId, match.sheetIndex, match.sheetName, match.tableIndex, match.tableName, match.address)
          : tableRef(v.docId, match.sheetIndex, match.sheetName, match.tableIndex, match.tableName),
        tableRef: tableRef(v.docId, match.sheetIndex, match.sheetName, match.tableIndex, match.tableName),
        ...match,
      })),
    };
  },
});

/* ------------------------------------------------------ numbers_read_range */

defineOperation({
  id: 'numbers_read_range',
  app: 'numbers',
  family: 'locate',
  effect: 'read',
  title: 'Read a range of cells',
  description:
    'Read one cell or an A1 range from a table: raw value, displayed text and formula for each. Refuses ranges larger than maxCells rather than dumping a table, and refuses addresses outside the table with its real bounds.',
  lang: 'jxa',
  deadlineMs: DEADLINES.read,
  lock: 'numbers',
  input: z.object({
    tableRef: TableRefSchema.describe(
      'Table ref from numbers_workbook_map. A bare document ref means the first table of the first sheet.',
    ),
    address: z.string().min(2).describe('An A1 cell ("B4") or range ("A1:C3"). Case-insensitive.'),
    includeStyle: z.boolean().default(false).describe('Also return the range\'s font, colours and format.'),
    maxCells: z
      .number()
      .int()
      .min(1)
      .max(2000)
      .default(400)
      .describe('Refuse the read rather than return more cells than this.'),
  }),
  output: z.object({
    tableRef: z.string(),
    rangeRef: z.string(),
    sheetIndex: z.number(),
    sheetName: z.string(),
    tableIndex: z.number(),
    tableName: z.string(),
    refHealed: z.boolean().describe('True when a sheet or table had moved and was relocated by name.'),
    address: z.string(),
    rowCount: z.number(),
    columnCount: z.number(),
    cellCount: z.number(),
    cells: z.array(CellSchema),
    style: CellStyleOutSchema.nullable(),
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
      rowCount: number;
      columnCount: number;
      cellCount: number;
      cells: RawCell[];
      style: Record<string, unknown> | null;
    }>({
      scriptId: 'numbers/read-range',
      args: {
        bundleId: BUNDLE,
        docId: target.docId,
        sheetIndex: target.sheetIndex,
        sheetName: target.sheetName,
        tableIndex: target.tableIndex,
        tableName: target.tableName,
        address: input.address,
        includeStyle: input.includeStyle,
        maxCells: input.maxCells,
      },
      deadlineMs: DEADLINES.read,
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
      rowCount: v.rowCount,
      columnCount: v.columnCount,
      cellCount: v.cellCount,
      cells: v.cells,
      style: input.includeStyle ? cellStyleOut(v.style) : null,
    };
  },
});
