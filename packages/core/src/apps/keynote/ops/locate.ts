/**
 * Keynote locate operations.
 *
 * These find exact addresses. They never return the full content of a
 * document — previews are truncated and result sets are bounded, by design, so
 * that "which slide is the pricing on?" costs a page of metadata rather than a
 * whole deck of text.
 */

import { z } from 'zod';

import { runJxa } from '../../../osa/runner.ts';
import { defineOperation } from '../../../registry/registry.ts';
import { DEADLINES } from '../../../registry/types.ts';
import { APPS } from '../../../schema/common.ts';
import { documentRef } from '../../../ref/ref.ts';
import { ITEM_KINDS, itemRef, parseSlideRef, slideRef, SlideRefSchema } from '../refs.ts';

const BUNDLE = APPS.keynote.bundleId;
const APP_NAME = APPS.keynote.displayName;

const DocRefSchema = z
  .string()
  .describe('Document ref from etch_list_documents / etch_open_document / etch_new_document.');

function docIdOf(ref: string): string {
  return parseDocId(ref);
}

function parseDocId(ref: string): string {
  const withoutScheme = ref.slice(ref.indexOf('://') + 3);
  const [docPart] = withoutScheme.split('/');
  return decodeURIComponent((docPart ?? '').split('?')[0] ?? '');
}

/* --------------------------------------------------------- keynote_outline */

interface OutlineSlide {
  index: number;
  fp: string;
  layout: string;
  title: string;
  bodyPreview: string;
  notesPreview: string;
  itemCount: number;
  skipped: boolean;
}

defineOperation({
  id: 'keynote_outline',
  app: 'keynote',
  family: 'locate',
  effect: 'read',
  title: 'Outline a presentation',
  description:
    'List a page of slides with their refs, layout, and truncated title/body/notes previews. This is the map of a deck — use it to find the slide you need, then act on its ref. Returns previews, never full slide content.',
  lang: 'jxa',
  deadlineMs: DEADLINES.locate,
  lock: 'keynote',
  input: z.object({
    docRef: DocRefSchema,
    offset: z.number().int().min(0).default(0).describe('0-based index of the first slide to return.'),
    limit: z.number().int().min(1).max(200).default(20).describe('How many slides to return. Hard cap 200.'),
    previewChars: z
      .number()
      .int()
      .min(10)
      .max(300)
      .default(80)
      .describe('Characters of title/body/notes preview per slide. Keep small; use keynote_slide_items for detail.'),
  }),
  output: z.object({
    docRef: z.string(),
    name: z.string(),
    path: z.string().nullable(),
    modified: z.boolean(),
    slideCount: z.number(),
    offset: z.number(),
    returned: z.number(),
    hasMore: z.boolean(),
    width: z.number(),
    height: z.number(),
    slideNumbersShowing: z.boolean(),
    slides: z.array(
      z.object({
        ref: z.string().describe('Pass this to keynote_set_slide_text, keynote_slide_props, etc.'),
        index: z.number(),
        layout: z.string(),
        title: z.string(),
        bodyPreview: z.string(),
        notesPreview: z.string(),
        itemCount: z.number(),
        skipped: z.boolean(),
      }),
    ),
  }),
  async run(input, ctx) {
    const docId = docIdOf(input.docRef);
    const result = await runJxa<{
      docId: string;
      name: string;
      path: string | null;
      modified: boolean;
      slideCount: number;
      offset: number;
      returned: number;
      width: number;
      height: number;
      slideNumbersShowing: boolean;
      slides: OutlineSlide[];
    }>({
      scriptId: 'keynote/outline',
      args: {
        bundleId: BUNDLE,
        docId,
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
      docRef: documentRef('keynote', v.docId),
      name: v.name,
      path: v.path,
      modified: v.modified,
      slideCount: v.slideCount,
      offset: v.offset,
      returned: v.returned,
      hasMore: v.offset + v.returned < v.slideCount,
      width: v.width,
      height: v.height,
      slideNumbersShowing: v.slideNumbersShowing,
      slides: v.slides.map((slide) => ({
        ref: slideRef(v.docId, slide.index, slide.fp),
        index: slide.index,
        layout: slide.layout,
        title: slide.title,
        bodyPreview: slide.bodyPreview,
        notesPreview: slide.notesPreview,
        itemCount: slide.itemCount,
        skipped: slide.skipped,
      })),
    };
  },
});

/* ----------------------------------------------------- keynote_find_slides */

defineOperation({
  id: 'keynote_find_slides',
  app: 'keynote',
  family: 'locate',
  effect: 'read',
  title: 'Find slides by text',
  description:
    'Search a deck for slides whose title, body, presenter notes or text boxes match a string or regex. Returns slide refs plus a one-line snippet, so you can jump straight to the right slide without reading the deck.',
  lang: 'jxa',
  deadlineMs: DEADLINES.locate,
  lock: 'keynote',
  input: z.object({
    docRef: DocRefSchema,
    query: z.string().min(1).describe('Text to look for, or a regular expression when regex is true.'),
    regex: z.boolean().default(false).describe('Treat query as a JavaScript regular expression.'),
    caseSensitive: z.boolean().default(false),
    fields: z
      .array(z.enum(['title', 'body', 'notes', 'items']))
      .default(['title', 'body', 'notes', 'items'])
      .describe('Which parts of a slide to search. "items" covers text boxes and shapes.'),
    limit: z.number().int().min(1).max(100).default(25),
  }),
  output: z.object({
    docRef: z.string(),
    slideCount: z.number(),
    matchCount: z.number(),
    truncated: z.boolean().describe('True when the limit cut the result set short.'),
    matches: z.array(
      z.object({
        ref: z.string(),
        index: z.number(),
        layout: z.string(),
        title: z.string(),
        matchedIn: z.array(z.string()).describe('Which fields matched: title, body, notes, textItem, shape.'),
        snippet: z.string(),
      }),
    ),
  }),
  async run(input, ctx) {
    const docId = docIdOf(input.docRef);
    const result = await runJxa<{
      docId: string;
      slideCount: number;
      matchCount: number;
      truncated: boolean;
      matches: Array<{
        index: number;
        fp: string;
        layout: string;
        matchedIn: string[];
        snippet: string;
        title: string;
      }>;
    }>({
      scriptId: 'keynote/find-slides',
      args: {
        bundleId: BUNDLE,
        docId,
        query: input.query,
        regex: input.regex,
        caseSensitive: input.caseSensitive,
        fields: input.fields,
        limit: input.limit,
      },
      deadlineMs: DEADLINES.locate,
      signal: ctx.signal,
      app: APP_NAME,
    });

    const v = result.value;
    return {
      docRef: documentRef('keynote', v.docId),
      slideCount: v.slideCount,
      matchCount: v.matchCount,
      truncated: v.truncated,
      matches: v.matches.map((match) => ({
        ref: slideRef(v.docId, match.index, match.fp),
        index: match.index,
        layout: match.layout,
        title: match.title,
        matchedIn: match.matchedIn,
        snippet: match.snippet,
      })),
    };
  },
});

/* ----------------------------------------------------- keynote_slide_items */

defineOperation({
  id: 'keynote_slide_items',
  app: 'keynote',
  family: 'locate',
  effect: 'read',
  title: 'List the items on a slide',
  description:
    'List the shapes, text boxes, images, tables, charts and other objects on one slide, each with a ref, its position and size, and a text preview. Use this before editing anything other than the slide title, body or notes.',
  lang: 'jxa',
  deadlineMs: DEADLINES.locate,
  lock: 'keynote',
  input: z.object({
    slideRef: SlideRefSchema,
    previewChars: z.number().int().min(10).max(500).default(100),
  }),
  output: z.object({
    slideRef: z.string().describe('The slide ref as it stands now — may differ from the input if it was healed.'),
    slideIndex: z.number(),
    refHealed: z.boolean().describe('True when the slide had moved and the reference was relocated.'),
    previousIndex: z.number().nullable(),
    layout: z.string(),
    titleShowing: z.boolean(),
    bodyShowing: z.boolean(),
    note: z.string(),
    itemCount: z.number(),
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
    const target = parseSlideRef(input.slideRef);

    const result = await runJxa<{
      docId: string;
      slideIndex: number;
      refHealed: boolean;
      previousIndex: number | null;
      layout: string;
      titleShowing: boolean;
      bodyShowing: boolean;
      itemCount: number;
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
      scriptId: 'keynote/slide-items',
      args: {
        bundleId: BUNDLE,
        docId: target.docId,
        slideIndex: target.slideIndex,
        fp: target.fp,
        previewChars: input.previewChars,
      },
      deadlineMs: DEADLINES.locate,
      signal: ctx.signal,
      app: APP_NAME,
    });

    const v = result.value;
    return {
      slideRef: slideRef(v.docId, v.slideIndex, target.fp),
      slideIndex: v.slideIndex,
      refHealed: v.refHealed,
      previousIndex: v.previousIndex,
      layout: v.layout,
      titleShowing: v.titleShowing,
      bodyShowing: v.bodyShowing,
      note: "A slide's text items include the layout's title and body placeholders, which read as empty when unused. Set those with keynote_set_slide_text rather than as items.",
      itemCount: v.itemCount,
      items: v.items.map((item) => ({
        ref: itemRef(
          v.docId,
          v.slideIndex,
          item.kind as (typeof ITEM_KINDS)[number],
          item.index,
          item.fp,
          target.fp,
        ),
        kind: item.kind as (typeof ITEM_KINDS)[number],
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
