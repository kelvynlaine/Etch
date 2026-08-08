/**
 * Pages ref helpers.
 *
 * Refs look like:
 *   pages://<docId>                               the document
 *   pages://<docId>/paragraph/17?v=91b0de44       a body paragraph
 *   pages://<docId>/textItem/2?v=1f0c9b44         a shape or text box
 *   pages://<docId>/table/1:Tableau%201           a table
 *
 * Two things differ from Keynote and are worth knowing before reading further:
 *
 *  - Paragraphs hang off the document, not off a page. Pages has no notion of
 *    "the third paragraph on page 2" in its scripting model, and neither do we.
 *  - A page-layout document has no paragraphs at all, so every paragraph ref is
 *    meaningless there. `pages_document_map` reports which kind you have.
 */

import { z } from 'zod';

import { EtchError } from '../../errors.ts';
import { formatRef, parseRef, requireApp } from '../../ref/ref.ts';

export const ITEM_KINDS = [
  'shape',
  'textItem',
  'image',
  'table',
  'chart',
  'line',
  'group',
  'movie',
  'audioClip',
] as const;
export type ItemKind = (typeof ITEM_KINDS)[number];

export const DocRefSchema = z
  .string()
  .describe('Document ref from etch_list_documents, etch_open_document or etch_new_document.');

export const ParagraphRefSchema = z
  .string()
  .describe('Paragraph ref from pages_read_paragraphs or pages_find_text, e.g. pages://<id>/paragraph/17?v=91b0de44.');

export const ItemRefSchema = z
  .string()
  .describe('Item ref from pages_list_items or pages_find_text, e.g. pages://<id>/textItem/2?v=1f0c9b44.');

export function docIdOf(ref: string): string {
  return requireApp(parseRef(ref), 'pages').docId;
}

export interface ParagraphTarget {
  docId: string;
  paragraphIndex: number;
  fp: string | undefined;
}

export function parseParagraphRef(raw: string): ParagraphTarget {
  const ref = requireApp(parseRef(raw), 'pages');
  const paragraph = ref.segments.find((s) => s.kind === 'paragraph');
  if (!paragraph?.index) {
    throw new EtchError('BAD_REF', `${raw} does not address a paragraph.`, {
      hint: 'Use pages_find_text or pages_read_paragraphs to get a paragraph ref.',
    });
  }
  return { docId: ref.docId, paragraphIndex: paragraph.index, fp: ref.fingerprint };
}

export interface ItemTarget {
  docId: string;
  kind: ItemKind;
  itemIndex: number;
  fp: string | undefined;
}

export function parseItemRef(raw: string): ItemTarget {
  const ref = requireApp(parseRef(raw), 'pages');
  const item = ref.segments.find((s) => (ITEM_KINDS as readonly string[]).includes(s.kind));
  if (!item?.index) {
    throw new EtchError('BAD_REF', `${raw} does not address a shape, text box or other item.`, {
      hint: 'Use pages_list_items to get an item ref.',
    });
  }
  return { docId: ref.docId, kind: item.kind as ItemKind, itemIndex: item.index, fp: ref.fingerprint };
}

export interface TableTarget {
  docId: string;
  tableIndex: number;
  tableName: string | undefined;
}

/** A table ref carries its name, which is how a moved table is relocated. */
export function parseTableRef(raw: string): TableTarget {
  const ref = requireApp(parseRef(raw), 'pages');
  const table = ref.segments.find((s) => s.kind === 'table');
  if (!table?.index) {
    throw new EtchError('BAD_REF', `${raw} does not address a table.`, {
      hint: 'Use pages_list_items (kind "table") or pages_document_map to find one.',
    });
  }
  return { docId: ref.docId, tableIndex: table.index, tableName: table.name };
}

export function paragraphRef(docId: string, index: number, fp?: string): string {
  return formatRef({
    app: 'pages',
    docId,
    segments: [{ kind: 'paragraph', index }],
    ...(fp ? { fingerprint: fp } : {}),
  });
}

export function itemRef(docId: string, kind: ItemKind, index: number, fp?: string): string {
  return formatRef({
    app: 'pages',
    docId,
    segments: [{ kind, index }],
    ...(fp ? { fingerprint: fp } : {}),
  });
}

export function tableRef(docId: string, index: number, name?: string): string {
  return formatRef({
    app: 'pages',
    docId,
    segments: [{ kind: 'table', index, ...(name ? { name } : {}) }],
  });
}

export function placeholderRef(docId: string, index: number, fp?: string): string {
  return formatRef({
    app: 'pages',
    docId,
    segments: [{ kind: 'placeholder', index }],
    ...(fp ? { fingerprint: fp } : {}),
  });
}
