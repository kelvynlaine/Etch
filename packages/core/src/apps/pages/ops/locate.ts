/**
 * Pages locate operations.
 *
 * Same contract as the Keynote ones: find the exact address, return as little
 * text as possible. `pages_read_paragraphs` is the single exception — it hands
 * back real document text — and it is bounded on both axes, paragraphs and
 * characters, so it can never turn into "read the whole document".
 */

import { z } from 'zod';

import { runJxa } from '../../../osa/runner.ts';
import { defineOperation } from '../../../registry/registry.ts';
import { DEADLINES } from '../../../registry/types.ts';
import { APPS, CellStyleOutSchema, cellStyleOut } from '../../../schema/common.ts';
import { documentRef } from '../../../ref/ref.ts';
import {
  DocRefSchema,
  ITEM_KINDS,
  docIdOf,
  itemRef,
  paragraphRef,
  parseTableRef,
  placeholderRef,
  tableRef,
  type ItemKind,
} from '../refs.ts';

const BUNDLE = APPS.pages.bundleId;
const APP_NAME = APPS.pages.displayName;

const KIND_NOTE =
  'A word-processing document has flowing body text and paragraphs. A page-layout document has none at all — every word lives inside a shape or text box, so use pages_list_items and pages_set_item_text there instead.';

/* ----------------------------------------------------- pages_document_map */

defineOperation({
  id: 'pages_document_map',
  app: 'pages',
  family: 'locate',
  effect: 'read',
  title: 'Map a Pages document',
  description:
    'Report the shape of a document without its text: word-processing or page-layout, page and section count, paragraph and word count, how many shapes/tables/images it holds, and how many template placeholders remain. Start here — the answer decides which other Pages tools apply.',
  lang: 'jxa',
  deadlineMs: DEADLINES.locate,
  lock: 'pages',
  input: z.object({ docRef: DocRefSchema }),
  output: z.object({
    docRef: z.string(),
    name: z.string(),
    path: z.string().nullable(),
    modified: z.boolean(),
    kind: z.enum(['word-processing', 'page-layout']),
    note: z.string(),
    facingPages: z.boolean(),
    pageCount: z.number(),
    sectionCount: z.number(),
    paragraphCount: z.number(),
    wordCount: z.number().nullable(),
    placeholderCount: z.number(),
    itemCounts: z.record(z.string(), z.number()).describe('Item kind to count; kinds with none are omitted.'),
  }),
  async run(input, ctx) {
    const result = await runJxa<{
      docId: string;
      name: string;
      path: string | null;
      modified: boolean;
      kind: 'word-processing' | 'page-layout';
      facingPages: boolean;
      pageCount: number;
      sectionCount: number;
      paragraphCount: number;
      wordCount: number | null;
      placeholderCount: number;
      itemCounts: Record<string, number>;
    }>({
      scriptId: 'pages/document-map',
      args: { bundleId: BUNDLE, docId: docIdOf(input.docRef) },
      deadlineMs: DEADLINES.locate,
      signal: ctx.signal,
      app: APP_NAME,
    });

    const v = result.value;
    return { ...v, docRef: documentRef('pages', v.docId), note: KIND_NOTE };
  },
});

/* --------------------------------------------------------- pages_find_text */

defineOperation({
  id: 'pages_find_text',
  app: 'pages',
  family: 'locate',
  effect: 'read',
  title: 'Find text in a Pages document',
  description:
    'Search body paragraphs, shapes and text boxes for a string or regex. Returns a ref and a one-line snippet per match — never the surrounding text. This is how you locate the paragraph to edit without reading the document.',
  lang: 'jxa',
  deadlineMs: DEADLINES.locate,
  lock: 'pages',
  input: z.object({
    docRef: DocRefSchema,
    query: z.string().min(1).describe('Text to look for, or a JavaScript regular expression when regex is true.'),
    regex: z.boolean().default(false),
    caseSensitive: z.boolean().default(false),
    includeItems: z.boolean().default(true).describe('Also search shapes, text boxes and other objects.'),
    limit: z.number().int().min(1).max(100).default(25),
  }),
  output: z.object({
    docRef: z.string(),
    kind: z.enum(['word-processing', 'page-layout']),
    matchCount: z.number(),
    truncated: z.boolean().describe('True when the limit cut the result set short.'),
    matches: z.array(
      z.object({
        ref: z.string().describe('Pass to pages_set_paragraph or pages_set_item_text.'),
        where: z.string().describe('"paragraph", or the item kind: textItem, shape, table…'),
        index: z.number(),
        occurrences: z.number().describe('Matches inside this paragraph or item, capped at 5.'),
        offsets: z.array(z.number()).describe('Character offsets of each match.'),
        length: z.number().describe('Total length of the containing paragraph or item text.'),
        snippet: z.string(),
      }),
    ),
  }),
  async run(input, ctx) {
    const result = await runJxa<{
      docId: string;
      kind: 'word-processing' | 'page-layout';
      matchCount: number;
      truncated: boolean;
      matches: Array<{
        where: string;
        index: number;
        fp: string;
        offsets: number[];
        occurrences: number;
        length: number;
        snippet: string;
      }>;
    }>({
      scriptId: 'pages/find-text',
      args: {
        bundleId: BUNDLE,
        docId: docIdOf(input.docRef),
        query: input.query,
        regex: input.regex,
        caseSensitive: input.caseSensitive,
        includeItems: input.includeItems,
        limit: input.limit,
      },
      deadlineMs: DEADLINES.locate,
      signal: ctx.signal,
      app: APP_NAME,
    });

    const v = result.value;
    return {
      docRef: documentRef('pages', v.docId),
      kind: v.kind,
      matchCount: v.matchCount,
      truncated: v.truncated,
      matches: v.matches.map((match) => ({
        ref:
          match.where === 'paragraph'
            ? paragraphRef(v.docId, match.index, match.fp)
            : itemRef(v.docId, match.where as ItemKind, match.index, match.fp),
        where: match.where,
        index: match.index,
        occurrences: match.occurrences,
        offsets: match.offsets,
        length: match.length,
        snippet: match.snippet,
      })),
    };
  },
});

/* --------------------------------------------------- pages_read_paragraphs */

defineOperation({
  id: 'pages_read_paragraphs',
  app: 'pages',
  family: 'locate',
  effect: 'read',
  title: 'Read a range of paragraphs',
  description:
    'Read an explicit, bounded window of body paragraphs with their refs. Capped on both paragraph count and total characters. Prefer pages_find_text when you are looking for something; use this only when you genuinely need to read a known section.',
  lang: 'jxa',
  deadlineMs: DEADLINES.read,
  lock: 'pages',
  input: z.object({
    docRef: DocRefSchema,
    offset: z.number().int().min(0).default(0).describe('0-based index of the first paragraph.'),
    limit: z.number().int().min(1).max(200).default(20),
    maxChars: z
      .number()
      .int()
      .min(100)
      .max(20000)
      .default(2000)
      .describe('Total characters across the whole response. Text is cut off once this is reached.'),
  }),
  output: z.object({
    docRef: z.string(),
    paragraphCount: z.number(),
    offset: z.number(),
    returned: z.number(),
    hasMore: z.boolean(),
    charactersReturned: z.number(),
    clipped: z.boolean().describe('True when maxChars stopped the response short of the requested limit.'),
    paragraphs: z.array(
      z.object({
        ref: z.string(),
        index: z.number(),
        text: z.string(),
        length: z.number().describe('Full length of the paragraph, even when text was truncated.'),
        truncated: z.boolean(),
      }),
    ),
  }),
  async run(input, ctx) {
    const result = await runJxa<{
      docId: string;
      paragraphCount: number;
      offset: number;
      returned: number;
      charactersReturned: number;
      clipped: boolean;
      paragraphs: Array<{ index: number; fp: string; text: string; length: number; truncated: boolean }>;
    }>({
      scriptId: 'pages/read-paragraphs',
      args: {
        bundleId: BUNDLE,
        docId: docIdOf(input.docRef),
        offset: input.offset,
        limit: input.limit,
        maxChars: input.maxChars,
      },
      deadlineMs: DEADLINES.read,
      signal: ctx.signal,
      app: APP_NAME,
    });

    const v = result.value;
    return {
      docRef: documentRef('pages', v.docId),
      paragraphCount: v.paragraphCount,
      offset: v.offset,
      returned: v.returned,
      hasMore: v.offset + v.returned < v.paragraphCount,
      charactersReturned: v.charactersReturned,
      clipped: v.clipped,
      paragraphs: v.paragraphs.map((p) => ({
        ref: paragraphRef(v.docId, p.index, p.fp),
        index: p.index,
        text: p.text,
        length: p.length,
        truncated: p.truncated,
      })),
    };
  },
});

/* -------------------------------------------------------- pages_list_items */

defineOperation({
  id: 'pages_list_items',
  app: 'pages',
  family: 'locate',
  effect: 'read',
  title: 'List shapes, text boxes and tables',
  description:
    'List the objects in a document, or on one page of it, each with a ref, position, size and text preview. This is the main addressing path for page-layout documents, and the only way to reach a table.',
  lang: 'jxa',
  deadlineMs: DEADLINES.locate,
  lock: 'pages',
  input: z.object({
    docRef: DocRefSchema,
    pageIndex: z.number().int().min(1).optional().describe('Restrict to one page. Omit for the whole document.'),
    offset: z.number().int().min(0).default(0),
    limit: z.number().int().min(1).max(200).default(50),
    previewChars: z.number().int().min(10).max(500).default(100),
  }),
  output: z.object({
    docRef: z.string(),
    scope: z.string(),
    pageIndex: z.number().nullable(),
    pageCount: z.number(),
    kind: z.enum(['word-processing', 'page-layout']),
    itemCount: z.number(),
    offset: z.number(),
    hasMore: z.boolean(),
    note: z.string(),
    items: z.array(
      z.object({
        ref: z.string(),
        kind: z.enum(ITEM_KINDS),
        index: z.number(),
        textPreview: z.string().nullable(),
        hasText: z.boolean(),
        position: z.object({ x: z.number(), y: z.number() }).nullable(),
        width: z.number().nullable(),
        height: z.number().nullable(),
        locked: z.boolean().nullable(),
      }),
    ),
  }),
  async run(input, ctx) {
    const result = await runJxa<{
      docId: string;
      scope: string;
      pageIndex: number | null;
      pageCount: number;
      kind: 'word-processing' | 'page-layout';
      itemCount: number;
      offset: number;
      items: Array<{
        kind: string;
        index: number;
        fp: string;
        textPreview: string | null;
        hasText: boolean;
        position: { x: number; y: number } | null;
        width: number | null;
        height: number | null;
        locked: boolean | null;
      }>;
    }>({
      scriptId: 'pages/list-items',
      args: {
        bundleId: BUNDLE,
        docId: docIdOf(input.docRef),
        pageIndex: input.pageIndex,
        offset: input.offset,
        limit: input.limit,
        previewChars: input.previewChars,
      },
      deadlineMs: DEADLINES.locate,
      signal: ctx.signal,
      app: APP_NAME,
    });

    const v = result.value;
    return {
      docRef: documentRef('pages', v.docId),
      scope: v.scope,
      pageIndex: v.pageIndex,
      pageCount: v.pageCount,
      kind: v.kind,
      itemCount: v.itemCount,
      offset: v.offset,
      hasMore: v.offset + v.items.length < v.itemCount,
      note: 'Pages cannot create shapes, text boxes or tables through automation — these tools edit what the document already contains. Add new objects in Pages itself.',
      items: v.items.map((item) => ({
        ref: itemRef(v.docId, item.kind as ItemKind, item.index, item.fp),
        kind: item.kind as ItemKind,
        index: item.index,
        textPreview: item.textPreview,
        hasText: item.hasText,
        position: item.position,
        width: item.width,
        height: item.height,
        locked: item.locked,
      })),
    };
  },
});

/* ------------------------------------------------- pages_list_placeholders */

defineOperation({
  id: 'pages_list_placeholders',
  app: 'pages',
  family: 'locate',
  effect: 'read',
  title: 'List template placeholders',
  description:
    'List the placeholder text a template left behind, with each one\'s tag and current content. This is the intended way to fill a Pages template — the CV template ships 90 of them. Fill them with pages_fill_placeholders.',
  lang: 'jxa',
  deadlineMs: DEADLINES.locate,
  lock: 'pages',
  input: z.object({
    docRef: DocRefSchema,
    previewChars: z.number().int().min(10).max(500).default(120),
  }),
  output: z.object({
    docRef: z.string(),
    placeholderCount: z.number(),
    note: z.string(),
    placeholders: z.array(
      z.object({
        ref: z.string(),
        index: z.number(),
        tag: z.string().describe('The placeholder tag, which is often just its own visible text.'),
        text: z.string(),
        fullLength: z.number(),
      }),
    ),
  }),
  async run(input, ctx) {
    const result = await runJxa<{
      docId: string;
      placeholderCount: number;
      note: string;
      placeholders: Array<{ index: number; tag: string; text: string; fullLength: number; fp: string }>;
    }>({
      scriptId: 'pages/placeholders',
      args: {
        bundleId: BUNDLE,
        docId: docIdOf(input.docRef),
        mode: 'list',
        previewChars: input.previewChars,
      },
      deadlineMs: DEADLINES.locate,
      signal: ctx.signal,
      app: APP_NAME,
    });

    const v = result.value;
    return {
      docRef: documentRef('pages', v.docId),
      placeholderCount: v.placeholderCount,
      note: v.note,
      placeholders: v.placeholders.map((p) => ({
        ref: placeholderRef(v.docId, p.index, p.fp),
        index: p.index,
        tag: p.tag,
        text: p.text,
        fullLength: p.fullLength,
      })),
    };
  },
});

/* -------------------------------------------------------- pages_read_table */

defineOperation({
  id: 'pages_read_table',
  app: 'pages',
  family: 'locate',
  effect: 'read',
  title: 'Read cells from a Pages table',
  description:
    'Read one cell or an A1 range from a table in a Pages document, with each cell\'s value, displayed text and formula. Addresses outside the table are refused with the table\'s real bounds rather than a generic Apple Events failure.',
  lang: 'jxa',
  deadlineMs: DEADLINES.read,
  lock: 'pages',
  input: z.object({
    docRef: DocRefSchema.describe('Document ref, or a table ref from pages_list_items.'),
    tableIndex: z
      .number()
      .int()
      .min(1)
      .default(1)
      .describe('1-based index among the document\'s tables. Ignored when docRef is already a table ref.'),
    tableName: z.string().optional().describe('Table name. When given, it wins over the index if the table moved.'),
    address: z
      .string()
      .min(2)
      .describe('An A1 cell ("B4") or range ("A1:C3"). Case-insensitive.'),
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
    docRef: z.string(),
    tableIndex: z.number(),
    tableName: z.string(),
    refHealed: z.boolean(),
    address: z.string(),
    rowCount: z.number(),
    columnCount: z.number(),
    cells: z.array(
      z.object({
        address: z.string().nullable(),
        value: z.union([z.string(), z.number(), z.boolean()]).nullable(),
        formatted: z.string().nullable(),
        formula: z
          .string()
          .nullable()
          .describe('Read back in the system language: a formula sent as =SUM(...) returns =SOMME(...) in French.'),
      }),
    ),
    style: CellStyleOutSchema.nullable(),
  }),
  async run(input, ctx) {
    // Accept either a plain document ref or a table ref, so a ref straight out
    // of pages_list_items works without the caller taking it apart.
    const isTableRef = /\/table\//.test(input.docRef);
    const target = isTableRef ? parseTableRef(input.docRef) : null;

    const result = await runJxa<{
      docId: string;
      tableIndex: number;
      tableName: string;
      refHealed: boolean;
      address: string;
      rowCount: number;
      columnCount: number;
      cells: Array<{
        address: string | null;
        value: string | number | boolean | null;
        formatted: string | null;
        formula: string | null;
      }>;
      style: Record<string, unknown> | null;
    }>({
      scriptId: 'pages/table-cells',
      args: {
        bundleId: BUNDLE,
        docId: target ? target.docId : docIdOf(input.docRef),
        mode: 'read',
        tableIndex: target ? target.tableIndex : input.tableIndex,
        tableName: target?.tableName ?? input.tableName,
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
      tableRef: tableRef(v.docId, v.tableIndex, v.tableName),
      docRef: documentRef('pages', v.docId),
      tableIndex: v.tableIndex,
      tableName: v.tableName,
      refHealed: v.refHealed,
      address: v.address,
      rowCount: v.rowCount,
      columnCount: v.columnCount,
      cells: v.cells,
      style: input.includeStyle ? cellStyleOut(v.style) : null,
    };
  },
});
