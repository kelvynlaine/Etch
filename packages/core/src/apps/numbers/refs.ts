/**
 * Numbers ref helpers.
 *
 * Refs look like:
 *   numbers://<docId>                                                  document
 *   numbers://<docId>/sheet/2:Feuille%201                              a sheet
 *   numbers://<docId>/sheet/2:Feuille%201/table/1:Tableau%201          a table
 *   numbers://<docId>/sheet/2:Feuille%201/table/1:Tableau%201/range/A1:C3
 *
 * Sheets and tables carry their localised name alongside the index. That is not
 * decoration: it is the healing mechanism. Numbers has no stable per-object id,
 * and unlike a slide there is no content fingerprint worth taking — a table's
 * contents change constantly while the table itself stays put. Its name doesn't.
 * So an index that no longer holds the named table is relocated by name, and a
 * name that has vanished is an honest STALE_REF.
 */

import { z } from 'zod';

import { EtchError } from '../../errors.ts';
import { formatRef, parseRef, requireApp } from '../../ref/ref.ts';

export const DocRefSchema = z
  .string()
  .describe('Document ref from etch_list_documents, etch_open_document or etch_new_document.');

export const TableRefSchema = z
  .string()
  .describe(
    'Table ref from numbers_workbook_map or numbers_find_cells, e.g. numbers://<id>/sheet/1:Feuille%201/table/1:Tableau%201.',
  );

export interface TableTarget {
  docId: string;
  sheetIndex: number;
  sheetName: string | undefined;
  tableIndex: number;
  tableName: string | undefined;
  /** An A1 address carried on the ref, when it addresses a cell or range. */
  address: string | undefined;
}

export function docIdOf(ref: string): string {
  return requireApp(parseRef(ref), 'numbers').docId;
}

/**
 * Read a table target off a ref.
 *
 * Accepts a bare document ref too, defaulting to the first table of the first
 * sheet — the single-table workbook is by far the common case, and forcing a
 * map call before every read would be ceremony rather than safety.
 */
export function parseTableRef(raw: string): TableTarget {
  const ref = requireApp(parseRef(raw), 'numbers');
  const sheet = ref.segments.find((s) => s.kind === 'sheet');
  const table = ref.segments.find((s) => s.kind === 'table');
  const cell = ref.segments.find((s) => s.kind === 'cell' || s.kind === 'range');

  if (ref.segments.length > 0 && !sheet && !table) {
    throw new EtchError('BAD_REF', `${raw} does not address a sheet or a table.`, {
      hint: 'Use numbers_workbook_map to get a table ref.',
    });
  }

  return {
    docId: ref.docId,
    sheetIndex: sheet?.index ?? 1,
    sheetName: sheet?.name,
    tableIndex: table?.index ?? 1,
    tableName: table?.name,
    address: cell?.address,
  };
}

export function sheetRef(docId: string, index: number, name?: string): string {
  return formatRef({
    app: 'numbers',
    docId,
    segments: [{ kind: 'sheet', index, ...(name ? { name } : {}) }],
  });
}

export function tableRef(
  docId: string,
  sheetIndex: number,
  sheetName: string,
  tableIndex: number,
  tableName: string,
): string {
  return formatRef({
    app: 'numbers',
    docId,
    segments: [
      { kind: 'sheet', index: sheetIndex, name: sheetName },
      { kind: 'table', index: tableIndex, name: tableName },
    ],
  });
}

export function rangeRef(
  docId: string,
  sheetIndex: number,
  sheetName: string,
  tableIndex: number,
  tableName: string,
  address: string,
): string {
  return formatRef({
    app: 'numbers',
    docId,
    segments: [
      { kind: 'sheet', index: sheetIndex, name: sheetName },
      { kind: 'table', index: tableIndex, name: tableName },
      { kind: address.includes(':') ? 'range' : 'cell', address },
    ],
  });
}

/** Cell payload shared by every Numbers read. */
export const CellSchema = z.object({
  address: z.string().nullable(),
  value: z.union([z.string(), z.number(), z.boolean()]).nullable(),
  formatted: z.string().nullable().describe('What the cell displays, currency symbols and all.'),
  formula: z
    .string()
    .nullable()
    .describe('Read back in the system language: a formula written as =SUM(...) reads as =SOMME(...) in French.'),
});

export interface RawCell {
  address: string | null;
  value: string | number | boolean | null;
  formatted: string | null;
  formula: string | null;
}
