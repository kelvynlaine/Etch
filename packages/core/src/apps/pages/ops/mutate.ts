/**
 * Pages mutate operations.
 *
 * Two hard limits shape this whole file, both verified on this machine rather
 * than read off the dictionary:
 *
 *  1. Pages cannot create a text item, a table or a shape in either scripting
 *     language. So nothing here claims to — these tools edit what is already
 *     in the document or in its template.
 *
 *  2. The only way to add a paragraph is that assigning a string containing a
 *     newline splits the paragraph it is assigned to. pages_insert_paragraphs
 *     uses that on purpose, on a single anchor paragraph; pages_set_paragraph
 *     refuses it, because an accidental split silently shifts every paragraph
 *     ref after it.
 */

import { z } from 'zod';

import { EtchError } from '../../../errors.ts';
import { runJxa } from '../../../osa/runner.ts';
import { defineOperation } from '../../../registry/registry.ts';
import { DEADLINES } from '../../../registry/types.ts';
import { APPS, CellStyleSchema, TextStyleSchema, rgb16ToHex } from '../../../schema/common.ts';
import { documentRef } from '../../../ref/ref.ts';
import {
  DocRefSchema,
  ITEM_KINDS,
  ItemRefSchema,
  ParagraphRefSchema,
  docIdOf,
  itemRef,
  paragraphRef,
  parseItemRef,
  parseParagraphRef,
  parseTableRef,
  tableRef,
  type ItemKind,
} from '../refs.ts';

const BUNDLE = APPS.pages.bundleId;
const APP_NAME = APPS.pages.displayName;

const ForceSchema = z
  .boolean()
  .default(false)
  .describe(
    'Proceed even though the document has unsaved changes of its own. Only ever needed once per document — Etch stops asking after its first edit.',
  );

const StyleOut = z.object({
  fontName: z.string().optional(),
  fontSize: z.number().optional(),
  color: z.string().nullable().optional(),
});

function styleOut(raw: { fontName?: string; fontSize?: number; color?: number[] } | undefined): z.infer<typeof StyleOut> {
  if (!raw) return {};
  return {
    ...(raw.fontName ? { fontName: raw.fontName } : {}),
    ...(raw.fontSize !== undefined ? { fontSize: raw.fontSize } : {}),
    ...(raw.color ? { color: rgb16ToHex(raw.color) } : {}),
  };
}

/* ----------------------------------------------------- pages_set_paragraph */

defineOperation({
  id: 'pages_set_paragraph',
  app: 'pages',
  family: 'mutate',
  effect: 'write',
  title: 'Rewrite one paragraph',
  description:
    'Replace, append to or prepend to the text of exactly one body paragraph, optionally restyling it. Nothing else in the document is touched. Newlines are refused: they would split the paragraph and shift every later ref — use pages_insert_paragraphs. Rewriting flattens mixed inline formatting inside the paragraph.',
  lang: 'jxa',
  deadlineMs: DEADLINES.mutate,
  lock: 'pages',
  input: z.object({
    paragraphRef: ParagraphRefSchema,
    text: z.string().describe('The new text. No newlines.'),
    mode: z
      .enum(['replace', 'append', 'prepend'])
      .default('replace')
      .describe('replace swaps the paragraph out; append/prepend keep the existing text.'),
    style: TextStyleSchema.optional().describe('Font, size and colour to apply to the whole paragraph.'),
    force: ForceSchema,
  }),
  output: z.object({
    paragraphRef: z.string().describe('A fresh ref with an up-to-date fingerprint.'),
    paragraphIndex: z.number(),
    refHealed: z.boolean().describe('True when the paragraph had moved and the ref was relocated.'),
    previousIndex: z.number().nullable(),
    applied: z.array(z.string()),
    previous: z.object({ text: z.string(), length: z.number() }),
    current: z.object({ text: z.string(), length: z.number() }),
    paragraphCount: z.number(),
  }),
  async run(input, ctx) {
    const target = parseParagraphRef(input.paragraphRef);

    const result = await runJxa<{
      docId: string;
      paragraphIndex: number;
      fp: string;
      refHealed: boolean;
      previousIndex: number | null;
      applied: string[];
      previous: { text: string; length: number };
      current: { text: string; length: number };
      paragraphCount: number;
    }>({
      scriptId: 'pages/set-paragraph',
      args: {
        bundleId: BUNDLE,
        docId: target.docId,
        paragraphIndex: target.paragraphIndex,
        fp: target.fp,
        text: input.text,
        mode: input.mode,
        style: input.style,
        force: input.force,
      },
      deadlineMs: DEADLINES.mutate,
      signal: ctx.signal,
      app: APP_NAME,
    });

    const v = result.value;
    return {
      paragraphRef: paragraphRef(v.docId, v.paragraphIndex, v.fp),
      paragraphIndex: v.paragraphIndex,
      refHealed: v.refHealed,
      previousIndex: v.previousIndex,
      applied: v.applied,
      previous: v.previous,
      current: v.current,
      paragraphCount: v.paragraphCount,
    };
  },
});

/* ------------------------------------------------- pages_insert_paragraphs */

defineOperation({
  id: 'pages_insert_paragraphs',
  app: 'pages',
  family: 'mutate',
  effect: 'write',
  title: 'Insert paragraphs',
  description:
    'Insert one or more new paragraphs before or after an existing one. Only the anchor paragraph is rewritten — the rest of the body is never read or replaced. Every paragraph ref after the insertion point shifts by the number of paragraphs added, so re-locate before your next edit.',
  lang: 'jxa',
  deadlineMs: DEADLINES.mutate,
  lock: 'pages',
  input: z.object({
    docRef: DocRefSchema.describe('Document ref, or a paragraph ref to use as the anchor.'),
    paragraphRef: ParagraphRefSchema.optional().describe(
      'Anchor paragraph. Omit to append at the end of the document.',
    ),
    paragraphs: z
      .array(z.string())
      .min(1)
      .max(100)
      .describe('The new paragraphs, one string each. Do not put newlines inside them.'),
    placement: z.enum(['before', 'after']).default('after'),
    force: ForceSchema,
  }),
  output: z.object({
    docRef: z.string(),
    insertedAt: z.number().describe('1-based index of the first inserted paragraph.'),
    insertedCount: z.number(),
    firstRef: z.string(),
    lastRef: z.string(),
    refHealed: z.boolean(),
    previousIndex: z.number().nullable(),
    paragraphCountBefore: z.number(),
    paragraphCountAfter: z.number(),
    note: z.string(),
  }),
  async run(input, ctx) {
    const anchor = input.paragraphRef ? parseParagraphRef(input.paragraphRef) : null;
    const docId = anchor ? anchor.docId : docIdOf(input.docRef);

    for (const paragraph of input.paragraphs) {
      if (paragraph.includes('\n') || paragraph.includes('\r')) {
        throw new EtchError(
          'BAD_ARG',
          'A newline inside one of the paragraphs would create extra paragraphs beyond the ones you listed. Split them into separate array entries instead.',
        );
      }
    }

    const result = await runJxa<{
      docId: string;
      insertedAt: number;
      insertedCount: number;
      refHealed: boolean;
      previousIndex: number | null;
      paragraphCountBefore: number;
      paragraphCountAfter: number;
      firstNewIndex: number;
      lastNewIndex: number;
    }>({
      scriptId: 'pages/insert-paragraphs',
      args: {
        bundleId: BUNDLE,
        docId,
        paragraphIndex: anchor?.paragraphIndex,
        fp: anchor?.fp,
        paragraphs: input.paragraphs,
        placement: input.placement,
        force: input.force,
      },
      deadlineMs: DEADLINES.mutate,
      signal: ctx.signal,
      app: APP_NAME,
    });

    const v = result.value;
    return {
      docRef: documentRef('pages', v.docId),
      insertedAt: v.insertedAt,
      insertedCount: v.insertedCount,
      // No fingerprint: these refs were never located, and a made-up one would
      // be worse than none. Re-run pages_find_text to get healing back.
      firstRef: paragraphRef(v.docId, v.firstNewIndex),
      lastRef: paragraphRef(v.docId, v.lastNewIndex),
      refHealed: v.refHealed,
      previousIndex: v.previousIndex,
      paragraphCountBefore: v.paragraphCountBefore,
      paragraphCountAfter: v.paragraphCountAfter,
      note: 'The returned refs carry no fingerprint, so they cannot self-heal. Re-run pages_find_text or pages_read_paragraphs before editing further.',
    };
  },
});

/* ------------------------------------------------------ pages_set_item_text */

defineOperation({
  id: 'pages_set_item_text',
  app: 'pages',
  family: 'mutate',
  effect: 'write',
  title: 'Edit a shape or text box',
  description:
    'Set the text, font, position or size of one shape, text box or other object. This is the only way to write into a page-layout document. Pages cannot create objects through automation, so the target must already exist — find it with pages_list_items.',
  lang: 'jxa',
  deadlineMs: DEADLINES.mutate,
  lock: 'pages',
  input: z.object({
    itemRef: ItemRefSchema,
    text: z.string().optional().describe('Replacement text for the object.'),
    style: TextStyleSchema.optional(),
    position: z
      .object({ x: z.number(), y: z.number() })
      .optional()
      .describe('Top-left corner in points, from the top-left of the page.'),
    width: z.number().positive().optional(),
    height: z.number().positive().optional(),
    force: ForceSchema,
  }),
  output: z.object({
    itemRef: z.string(),
    kind: z.enum(ITEM_KINDS),
    itemIndex: z.number(),
    refHealed: z.boolean(),
    previousIndex: z.number().nullable(),
    applied: z.array(z.string()),
    previous: z.object({ text: z.string().nullable(), style: StyleOut }),
    current: z.object({
      text: z.string(),
      style: StyleOut,
      position: z.object({ x: z.number(), y: z.number() }).nullable(),
    }),
  }),
  async run(input, ctx) {
    const target = parseItemRef(input.itemRef);
    if (
      input.text === undefined &&
      !input.style &&
      !input.position &&
      input.width === undefined &&
      input.height === undefined
    ) {
      throw new EtchError('BAD_ARG', 'Pass at least one of text, style, position, width or height.');
    }

    const result = await runJxa<{
      docId: string;
      kind: string;
      itemIndex: number;
      refHealed: boolean;
      previousIndex: number | null;
      applied: string[];
      previous: { text: string | null; style: { fontName?: string; fontSize?: number; color?: number[] } };
      current: {
        text: string;
        style: { fontName?: string; fontSize?: number; color?: number[] };
        position: { x: number; y: number } | null;
      };
    }>({
      scriptId: 'pages/set-item-text',
      args: {
        bundleId: BUNDLE,
        docId: target.docId,
        kind: target.kind,
        itemIndex: target.itemIndex,
        fp: target.fp,
        text: input.text,
        style: input.style,
        position: input.position,
        width: input.width,
        height: input.height,
        force: input.force,
      },
      deadlineMs: DEADLINES.mutate,
      signal: ctx.signal,
      app: APP_NAME,
    });

    const v = result.value;
    return {
      itemRef: itemRef(v.docId, v.kind as ItemKind, v.itemIndex, target.fp),
      kind: v.kind as ItemKind,
      itemIndex: v.itemIndex,
      refHealed: v.refHealed,
      previousIndex: v.previousIndex,
      applied: v.applied,
      previous: { text: v.previous.text, style: styleOut(v.previous.style) },
      current: { text: v.current.text, style: styleOut(v.current.style), position: v.current.position },
    };
  },
});

/* -------------------------------------------------- pages_fill_placeholders */

defineOperation({
  id: 'pages_fill_placeholders',
  app: 'pages',
  family: 'mutate',
  effect: 'write',
  title: 'Fill template placeholders',
  description:
    'Fill one or more template placeholders, matching each by tag, by its current text, or by index from pages_list_placeholders. Fills are independent: one that matches nothing is reported in notFound and the rest still go through. A filled placeholder stops being a placeholder, so indices shift as you go — this handles that internally.',
  lang: 'jxa',
  deadlineMs: DEADLINES.mutate,
  lock: 'pages',
  input: z.object({
    docRef: DocRefSchema,
    fills: z
      .array(
        z
          .object({
            match: z
              .string()
              .optional()
              .describe('Placeholder tag or current text. Exact match wins over a substring match.'),
            index: z.number().int().min(1).optional().describe('Index from pages_list_placeholders. Beats match.'),
            value: z.string().describe('The text to put in.'),
          })
          .refine((f) => f.match !== undefined || f.index !== undefined, {
            message: 'Each fill needs either match or index.',
          }),
      )
      .min(1)
      .max(100),
    force: ForceSchema,
  }),
  output: z.object({
    docRef: z.string(),
    placeholderCount: z.number().describe('How many placeholders the document had before this call.'),
    filledCount: z.number(),
    remaining: z.number().describe('Placeholders still unfilled.'),
    filled: z.array(
      z.object({ index: z.number(), tag: z.string(), previous: z.string(), value: z.string() }),
    ),
    notFound: z
      .array(z.object({ requested: z.record(z.string(), z.unknown()), reason: z.string() }))
      .describe('Fills that matched nothing. The other fills still went through.'),
    note: z.string(),
  }),
  async run(input, ctx) {
    const result = await runJxa<{
      docId: string;
      placeholderCount: number;
      filled: Array<{ index: number; tag: string; previous: string; value: string }>;
      notFound: Array<{ requested: Record<string, unknown>; reason: string }>;
      remaining: number;
      note: string;
    }>({
      scriptId: 'pages/placeholders',
      args: {
        bundleId: BUNDLE,
        docId: docIdOf(input.docRef),
        mode: 'fill',
        fills: input.fills,
        force: input.force,
      },
      deadlineMs: DEADLINES.mutate,
      signal: ctx.signal,
      app: APP_NAME,
    });

    const v = result.value;
    return {
      docRef: documentRef('pages', v.docId),
      placeholderCount: v.placeholderCount,
      filledCount: v.filled.length,
      remaining: v.remaining,
      filled: v.filled,
      notFound: v.notFound ?? [],
      note: v.note,
    };
  },
});

/* --------------------------------------------------- pages_write_table_cells */

defineOperation({
  id: 'pages_write_table_cells',
  app: 'pages',
  family: 'mutate',
  effect: 'write',
  title: 'Write cells in a Pages table',
  description:
    'Write a grid of values into a table starting at an A1 address, and/or restyle that range. Only the addressed cells change. A null in the grid skips its cell. Formulas go in as text ("=SUM(B1:B4)") and read back in the system language. Pages cannot create or resize tables through automation — the cells must already exist.',
  lang: 'jxa',
  deadlineMs: DEADLINES.mutate,
  lock: 'pages',
  input: z.object({
    docRef: DocRefSchema.describe('Document ref, or a table ref from pages_list_items.'),
    tableIndex: z.number().int().min(1).default(1),
    tableName: z.string().optional().describe('Table name. When given, it wins over the index if the table moved.'),
    address: z
      .string()
      .min(2)
      .describe('Where the grid starts, or the range to style: "B4" or "A1:C3".'),
    values: z
      .array(z.array(z.union([z.string(), z.number(), z.boolean(), z.null()])))
      .optional()
      .describe('Row-major grid laid down from the address. null skips a cell. Omit to only apply styling.'),
    style: CellStyleSchema.optional().describe('Formatting for the addressed range.'),
    force: ForceSchema,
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
    written: z.number().describe('Cells whose value was set.'),
    appliedStyle: z.array(z.string()),
    previous: z.array(
      z.object({
        address: z.string().nullable(),
        value: z.union([z.string(), z.number(), z.boolean()]).nullable(),
        formatted: z.string().nullable(),
        formula: z.string().nullable(),
      }),
    ),
    cells: z.array(
      z.object({
        address: z.string().nullable(),
        value: z.union([z.string(), z.number(), z.boolean()]).nullable(),
        formatted: z.string().nullable(),
        formula: z.string().nullable(),
      }),
    ),
  }),
  async run(input, ctx) {
    if (!input.values && !input.style) {
      throw new EtchError('BAD_ARG', 'Pass values, style, or both.');
    }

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
      written: number;
      appliedStyle: string[];
      previous: Array<{
        address: string | null;
        value: string | number | boolean | null;
        formatted: string | null;
        formula: string | null;
      }>;
      cells: Array<{
        address: string | null;
        value: string | number | boolean | null;
        formatted: string | null;
        formula: string | null;
      }>;
    }>({
      scriptId: 'pages/table-cells',
      args: {
        bundleId: BUNDLE,
        docId: target ? target.docId : docIdOf(input.docRef),
        mode: 'write',
        tableIndex: target ? target.tableIndex : input.tableIndex,
        tableName: target?.tableName ?? input.tableName,
        address: input.address,
        values: input.values,
        style: input.style,
        force: input.force,
      },
      deadlineMs: DEADLINES.mutate,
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
      written: v.written,
      appliedStyle: v.appliedStyle,
      previous: v.previous,
      cells: v.cells,
    };
  },
});
