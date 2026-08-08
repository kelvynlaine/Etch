/**
 * Keynote mutate operations.
 *
 * Each of these takes a ref produced by a locate tool and writes to exactly
 * that element. There is deliberately no "replace the deck" or "set all slides"
 * tool: a localised change must stay localised.
 *
 * Every write reports the value it overwrote (`previous`), because iWork
 * autosaves in place — there is no dry run, and the audit log is the only
 * rollback trail Etch controls. ⌘Z in the app remains the user's real undo.
 */

import { z } from 'zod';

import { EtchError } from '../../../errors.ts';
import { runAppleScript, runJxa } from '../../../osa/runner.ts';
import { defineOperation } from '../../../registry/registry.ts';
import { DEADLINES } from '../../../registry/types.ts';
import { APPS, TextStyleSchema, rgb16ToHex } from '../../../schema/common.ts';
import { ITEM_KINDS, parseItemRef, parseSlideRef, slideRef, SlideRefSchema } from '../refs.ts';

const BUNDLE = APPS.keynote.bundleId;
const APP_NAME = APPS.keynote.displayName;

const ForceSchema = z
  .boolean()
  .default(false)
  .describe(
    "Proceed even though the document has unsaved changes of its own. Only ever needed once per document — Etch stops asking after its first edit.",
  );

const StyleOut = z
  .object({ fontName: z.string().optional(), fontSize: z.number().optional(), color: z.string().nullable().optional() })
  .describe('Font, size and colour as hex.');

function styleOut(raw: { fontName?: string; fontSize?: number; color?: number[] } | undefined): z.infer<typeof StyleOut> {
  if (!raw) return {};
  return {
    ...(raw.fontName ? { fontName: raw.fontName } : {}),
    ...(raw.fontSize !== undefined ? { fontSize: raw.fontSize } : {}),
    ...(raw.color ? { color: rgb16ToHex(raw.color) } : {}),
  };
}

/* -------------------------------------------------- keynote_set_slide_text */

defineOperation({
  id: 'keynote_set_slide_text',
  app: 'keynote',
  family: 'mutate',
  effect: 'write',
  title: 'Set slide title, body or notes',
  description:
    "Set the title, body text and/or presenter notes of one slide. Writes only to that slide's placeholders and leaves everything else untouched. Returns the previous values.",
  lang: 'jxa',
  deadlineMs: DEADLINES.mutate,
  lock: 'keynote',
  input: z.object({
    slideRef: SlideRefSchema,
    title: z.string().optional().describe('New title text. Omit to leave the title alone.'),
    body: z.string().optional().describe('New body text. Use \\n between bullet lines.'),
    notes: z.string().optional().describe('New presenter notes.'),
    titleStyle: TextStyleSchema.optional().describe('Font/size/colour for the title.'),
    bodyStyle: TextStyleSchema.optional().describe('Font/size/colour for the body.'),
    force: ForceSchema,
  }),
  output: z.object({
    slideRef: z.string().describe('A fresh ref for the slide, with an up-to-date fingerprint.'),
    slideIndex: z.number(),
    refHealed: z.boolean(),
    previousIndex: z.number().nullable(),
    applied: z.array(z.string()),
    previous: z.object({ title: z.string(), body: z.string(), notes: z.string() }),
    current: z.object({ title: z.string(), body: z.string(), notes: z.string() }),
  }),
  async run(input, ctx) {
    const target = parseSlideRef(input.slideRef);
    if (input.title === undefined && input.body === undefined && input.notes === undefined) {
      throw new EtchError('BAD_ARG', 'Pass at least one of title, body or notes.');
    }

    const result = await runJxa<{
      docId: string;
      slideIndex: number;
      fp: string;
      refHealed: boolean;
      previousIndex: number | null;
      applied: string[];
      previous: { title: string; body: string; notes: string };
      current: { title: string; body: string; notes: string };
    }>({
      scriptId: 'keynote/set-slide-text',
      args: {
        bundleId: BUNDLE,
        docId: target.docId,
        slideIndex: target.slideIndex,
        fp: target.fp,
        title: input.title,
        body: input.body,
        notes: input.notes,
        titleStyle: input.titleStyle,
        bodyStyle: input.bodyStyle,
        force: input.force,
      },
      deadlineMs: DEADLINES.mutate,
      signal: ctx.signal,
      app: APP_NAME,
    });

    const v = result.value;
    return {
      slideRef: slideRef(v.docId, v.slideIndex, v.fp),
      slideIndex: v.slideIndex,
      refHealed: v.refHealed,
      previousIndex: v.previousIndex,
      applied: v.applied,
      previous: v.previous,
      current: v.current,
    };
  },
});

/* --------------------------------------------------- keynote_set_item_text */

defineOperation({
  id: 'keynote_set_item_text',
  app: 'keynote',
  family: 'mutate',
  effect: 'write',
  title: 'Edit an item on a slide',
  description:
    'Set the text, font, size, colour, position or size of one shape or text box, addressed by a ref from keynote_slide_items. Only that object changes.',
  lang: 'jxa',
  deadlineMs: DEADLINES.mutate,
  lock: 'keynote',
  input: z.object({
    itemRef: z.string().describe('Item ref from keynote_slide_items.'),
    text: z.string().optional().describe('Replacement text for the object.'),
    style: TextStyleSchema.optional().describe(
      'Font name, point size and colour. iWork exposes only these three — there is no bold/italic or alignment via automation.',
    ),
    position: z
      .object({ x: z.number(), y: z.number() })
      .optional()
      .describe('Top-left position in points, from the top-left of the slide.'),
    width: z.number().positive().optional(),
    height: z.number().positive().optional(),
    force: ForceSchema,
  }),
  output: z.object({
    slideIndex: z.number(),
    itemIndex: z.number(),
    kind: z.enum(ITEM_KINDS),
    refHealed: z.boolean(),
    previousSlideIndex: z.number().nullable(),
    previousItemIndex: z.number().nullable(),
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
      slideIndex: number;
      itemIndex: number;
      kind: string;
      refHealed: boolean;
      previousSlideIndex: number | null;
      previousItemIndex: number | null;
      applied: string[];
      previous: { text: string | null; style: { fontName?: string; fontSize?: number; color?: number[] } };
      current: {
        text: string;
        style: { fontName?: string; fontSize?: number; color?: number[] };
        position: { x: number; y: number } | null;
      };
    }>({
      scriptId: 'keynote/set-item-text',
      args: {
        bundleId: BUNDLE,
        docId: target.docId,
        slideIndex: target.slideIndex,
        slideFp: target.slideFp,
        kind: target.kind,
        itemIndex: target.itemIndex,
        itemFp: target.itemFp,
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
      slideIndex: v.slideIndex,
      itemIndex: v.itemIndex,
      kind: v.kind as (typeof ITEM_KINDS)[number],
      refHealed: v.refHealed,
      previousSlideIndex: v.previousSlideIndex,
      previousItemIndex: v.previousItemIndex,
      applied: v.applied,
      previous: { text: v.previous.text, style: styleOut(v.previous.style) },
      current: { text: v.current.text, style: styleOut(v.current.style), position: v.current.position },
    };
  },
});

/* ------------------------------------------------------ keynote_slide_props */

const TRANSITION_EFFECTS = [
  'no transition effect',
  'magic move',
  'dissolve',
  'fade through color',
  'wipe',
  'push',
  'move in',
  'reveal',
  'cube',
  'flip',
  'flop',
  'page flip',
  'swap',
  'objectCube',
  'object flip',
  'object pop',
  'object push',
  'object revolve',
  'object zoom',
  'confetti',
  'shimmer',
  'sparkle',
  'swing',
  'perspective',
  'clothesline',
  'droplet',
  'grid',
  'iris',
  'switch',
  'blinds',
  'color planes',
  'doorway',
  'fall',
  'mosaic',
  'pivot',
  'reflection',
  'revolving door',
  'scale',
  'swoosh',
  'twirl',
  'twist',
  'drop',
  'fade and move',
] as const;

defineOperation({
  id: 'keynote_slide_props',
  app: 'keynote',
  family: 'mutate',
  effect: 'write',
  title: 'Set slide layout, skip flag or transition',
  description:
    'Change one slide\'s layout, whether it is skipped during playback, and its transition effect, duration and delay. Layout names are localised — get them from keynote_outline or pass layoutIndex.',
  lang: 'jxa',
  deadlineMs: DEADLINES.mutate,
  lock: 'keynote',
  input: z.object({
    slideRef: SlideRefSchema,
    layout: z.string().optional().describe('Exact layout name for this theme, e.g. "Titre et puces" on a French system.'),
    layoutIndex: z.number().int().min(1).optional().describe('1-based layout index. Use when unsure of the name.'),
    skipped: z.boolean().optional().describe('Skip this slide during playback and in exports by default.'),
    transition: z
      .object({
        effect: z.enum(TRANSITION_EFFECTS).optional().describe('Transition effect name.'),
        duration: z.number().min(0).max(60).optional().describe('Seconds.'),
        delay: z.number().min(0).max(60).optional().describe('Seconds before the transition starts.'),
        automatic: z.boolean().optional().describe('Advance without a click.'),
      })
      .optional(),
    force: ForceSchema,
  }),
  output: z.object({
    slideRef: z.string(),
    slideIndex: z.number(),
    refHealed: z.boolean(),
    previousIndex: z.number().nullable(),
    applied: z.array(z.string()),
    previous: z.object({ layout: z.string(), skipped: z.boolean(), transition: z.record(z.string(), z.unknown()) }),
    current: z.object({ layout: z.string(), skipped: z.boolean(), transition: z.record(z.string(), z.unknown()) }),
  }),
  async run(input, ctx) {
    const target = parseSlideRef(input.slideRef);
    if (input.layout && input.layoutIndex) {
      throw new EtchError('BAD_ARG', 'Pass either layout or layoutIndex, not both.');
    }

    const result = await runJxa<{
      docId: string;
      slideIndex: number;
      fp: string;
      refHealed: boolean;
      previousIndex: number | null;
      applied: string[];
      previous: { layout: string; skipped: boolean; transition: Record<string, unknown> };
      current: { layout: string; skipped: boolean; transition: Record<string, unknown> };
    }>({
      scriptId: 'keynote/slide-props',
      args: {
        bundleId: BUNDLE,
        docId: target.docId,
        slideIndex: target.slideIndex,
        fp: target.fp,
        layout: input.layout,
        layoutIndex: input.layoutIndex,
        skipped: input.skipped,
        transition: input.transition,
        force: input.force,
      },
      deadlineMs: DEADLINES.mutate,
      signal: ctx.signal,
      app: APP_NAME,
    });

    const v = result.value;
    return {
      slideRef: slideRef(v.docId, v.slideIndex, v.fp),
      slideIndex: v.slideIndex,
      refHealed: v.refHealed,
      previousIndex: v.previousIndex,
      applied: v.applied,
      previous: v.previous,
      current: v.current,
    };
  },
});

/* -------------------------------------------------------- keynote_add_slide */

interface ResolveResult {
  docId: string;
  slideCount: number;
  modified: boolean;
  path: string | null;
  resolved: Array<{ requested: number; index: number; healed: boolean; title: string }>;
  layouts: string[];
}

/**
 * The unsaved-changes warning, for the operations whose write half runs under
 * AppleScript (the JXA ones use etchGuardUnsaved in the preamble instead).
 * Only fires for a document that exists on disk AND has unsaved changes.
 */
function guardUnsaved(resolved: ResolveResult, force: boolean): void {
  if (force || !resolved.modified || !resolved.path) return;
  throw new EtchError('UNSAVED_CHANGES', 'This document has unsaved changes of its own.', {
    hint: 'iWork autosaves in place, so this edit would be committed to disk alongside them. Save the document first, or pass force:true — later edits to this document will not ask again.',
    details: { path: resolved.path },
  });
}

/**
 * Verify and heal slide refs before handing indices to an AppleScript script.
 *
 * The AppleScript half cannot compute fingerprints, so verification happens in
 * this fast JXA pass first. Both halves run inside the same app lock, so no
 * other Etch call can interleave between them.
 */
async function resolveSlides(
  docId: string,
  targets: Array<{ index: number; fp?: string | undefined }>,
  signal: AbortSignal,
): Promise<ResolveResult> {
  const result = await runJxa<ResolveResult>({
    scriptId: 'keynote/resolve-slide',
    args: { bundleId: BUNDLE, docId, targets },
    deadlineMs: DEADLINES.locate,
    signal,
    app: APP_NAME,
  });
  return result.value;
}

function parseOkLine(raw: string, expected: number): string[] {
  const parts = raw.trim().split(/\s+/);
  if (parts[0] !== 'OK' || parts.length < expected + 1) {
    throw new EtchError('INTERNAL', `Unexpected script result: ${raw.slice(0, 200)}`);
  }
  return parts.slice(1);
}

defineOperation({
  id: 'keynote_add_slide',
  app: 'keynote',
  family: 'mutate',
  effect: 'write',
  title: 'Insert a slide',
  description:
    'Insert a slide at the start, the end, or before/after an existing slide, optionally with a layout, title, body and presenter notes. Returns a ref for the new slide. Inserting shifts the index of every slide after it.',
  lang: 'applescript',
  deadlineMs: DEADLINES.mutate,
  lock: 'keynote',
  input: z.object({
    docRef: z.string().describe('Document ref. Required for placement "beginning" and "end".'),
    placement: z
      .enum(['beginning', 'end', 'before', 'after'])
      .default('end')
      .describe('Where to insert. "before"/"after" need anchorRef.'),
    anchorRef: SlideRefSchema.optional().describe('Existing slide to insert relative to, for placement before/after.'),
    layout: z.string().optional().describe('Exact layout name from keynote_outline. Omit for the theme default.'),
    title: z.string().optional(),
    body: z.string().optional(),
    notes: z.string().optional(),
    force: ForceSchema,
  }),
  output: z.object({
    slideRef: z.string(),
    slideIndex: z.number(),
    layout: z.string(),
    slideCountBefore: z.number(),
    slideCountAfter: z.number(),
    anchorHealed: z.boolean(),
    note: z.string(),
  }),
  async run(input, ctx) {
    const needsAnchor = input.placement === 'before' || input.placement === 'after';
    if (needsAnchor && !input.anchorRef) {
      throw new EtchError('BAD_ARG', `placement "${input.placement}" requires anchorRef.`, {
        hint: 'Pass a slide ref from keynote_outline, or use placement "beginning"/"end".',
      });
    }

    const docId = needsAnchor && input.anchorRef ? parseSlideRef(input.anchorRef).docId : docIdFromDocRef(input.docRef);

    let anchorIndex = 0;
    let anchorHealed = false;
    let resolvedDoc: ResolveResult;

    if (needsAnchor && input.anchorRef) {
      const anchor = parseSlideRef(input.anchorRef);
      resolvedDoc = await resolveSlides(docId, [{ index: anchor.slideIndex, fp: anchor.fp }], ctx.signal);
      const first = resolvedDoc.resolved[0];
      if (!first) throw new EtchError('INTERNAL', 'Anchor resolution returned nothing.');
      anchorIndex = first.index;
      anchorHealed = first.healed;
    } else {
      resolvedDoc = await resolveSlides(docId, [], ctx.signal);
    }

    guardUnsaved(resolvedDoc, input.force);

    // An empty string is a legitimate value to write, so which fields the
    // caller supplied has to travel separately from the values themselves.
    // (Null bytes cannot cross a spawn argv boundary, so no in-band sentinel.)
    const flags =
      `${input.title !== undefined ? 't' : ''}` +
      `${input.body !== undefined ? 'b' : ''}` +
      `${input.notes !== undefined ? 'n' : ''}`;

    const result = await runAppleScript({
      scriptId: 'keynote/add-slide',
      positional: [
        docId,
        input.placement,
        String(anchorIndex),
        input.layout ?? '',
        flags,
        input.title ?? '',
        input.body ?? '',
        input.notes ?? '',
      ],
      deadlineMs: DEADLINES.mutate,
      signal: ctx.signal,
      app: APP_NAME,
    });

    const [newIndex, before, after, ...layoutParts] = parseOkLine(result.value, 4);

    return {
      slideRef: slideRef(docId, Number(newIndex)),
      slideIndex: Number(newIndex),
      layout: layoutParts.join(' '),
      slideCountBefore: Number(before),
      slideCountAfter: Number(after),
      anchorHealed,
      note: 'Slide refs you obtained earlier for slides after this one are now off by one. Their fingerprints will heal automatically, but re-run keynote_outline if you need exact indices.',
    };
  },
});

/* --------------------------------------------------- keynote_arrange_slides */

defineOperation({
  id: 'keynote_arrange_slides',
  app: 'keynote',
  family: 'mutate',
  effect: 'write',
  title: 'Move, duplicate or delete a slide',
  description:
    'Reorder, copy or remove one slide. Deleting is destructive and cannot be undone through automation — only with Cmd-Z inside Keynote while the document stays open.',
  lang: 'applescript',
  deadlineMs: DEADLINES.mutate,
  lock: 'keynote',
  input: z.object({
    slideRef: SlideRefSchema.describe('The slide to move, duplicate or delete.'),
    action: z.enum(['move', 'duplicate', 'delete']),
    placement: z
      .enum(['beginning', 'end', 'before', 'after'])
      .optional()
      .describe('For action "move": where to put it. "before"/"after" need anchorRef.'),
    anchorRef: SlideRefSchema.optional().describe('The slide to move relative to.'),
    force: ForceSchema,
  }),
  output: z.object({
    action: z.string(),
    slideIndex: z.number().describe('Index the slide occupied before the operation.'),
    resultRef: z.string().nullable().describe('Ref for the moved or duplicated slide; null after a delete.'),
    resultIndex: z.number().nullable(),
    slideCountBefore: z.number(),
    slideCountAfter: z.number(),
    refHealed: z.boolean(),
  }),
  async run(input, ctx) {
    const target = parseSlideRef(input.slideRef);

    if (input.action === 'move') {
      if (!input.placement) {
        throw new EtchError('BAD_ARG', 'action "move" requires placement.');
      }
      if ((input.placement === 'before' || input.placement === 'after') && !input.anchorRef) {
        throw new EtchError('BAD_ARG', `placement "${input.placement}" requires anchorRef.`);
      }
    }

    const anchor = input.anchorRef ? parseSlideRef(input.anchorRef) : null;
    const targets = [{ index: target.slideIndex, fp: target.fp }];
    if (anchor) targets.push({ index: anchor.slideIndex, fp: anchor.fp });

    const resolved = await resolveSlides(target.docId, targets, ctx.signal);
    guardUnsaved(resolved, input.force);

    const slideEntry = resolved.resolved[0];
    if (!slideEntry) throw new EtchError('INTERNAL', 'Slide resolution returned nothing.');
    const anchorEntry = resolved.resolved[1];

    const result = await runAppleScript({
      scriptId: 'keynote/arrange-slides',
      positional: [
        target.docId,
        input.action,
        String(slideEntry.index),
        input.placement ?? '',
        String(anchorEntry?.index ?? 0),
      ],
      deadlineMs: DEADLINES.mutate,
      signal: ctx.signal,
      app: APP_NAME,
    });

    const [resultIndex, before, after] = parseOkLine(result.value, 3);
    const finalIndex = Number(resultIndex);

    return {
      action: input.action,
      slideIndex: slideEntry.index,
      resultRef: finalIndex > 0 ? slideRef(target.docId, finalIndex) : null,
      resultIndex: finalIndex > 0 ? finalIndex : null,
      slideCountBefore: Number(before),
      slideCountAfter: Number(after),
      refHealed: slideEntry.healed || Boolean(anchorEntry?.healed),
    };
  },
});

/* -------------------------------------------------------- keynote_add_chart */

const CHART_TYPES = [
  'vertical_bar_2d',
  'stacked_vertical_bar_2d',
  'horizontal_bar_2d',
  'stacked_horizontal_bar_2d',
  'line_2d',
  'area_2d',
  'stacked_area_2d',
  'pie_2d',
  'scatterplot_2d',
  'vertical_bar_3d',
  'stacked_vertical_bar_3d',
  'horizontal_bar_3d',
  'stacked_horizontal_bar_3d',
  'line_3d',
  'area_3d',
  'stacked_area_3d',
  'pie_3d',
] as const;

defineOperation({
  id: 'keynote_add_chart',
  app: 'keynote',
  family: 'mutate',
  effect: 'write',
  title: 'Add a chart to a slide',
  description:
    'Create a chart on a slide from row names, column names and a numeric matrix. This is the only way to create a chart anywhere in iWork — and charts cannot be read or edited afterwards through automation, only deleted.',
  lang: 'applescript',
  deadlineMs: DEADLINES.mutate,
  lock: 'keynote',
  input: z.object({
    slideRef: SlideRefSchema,
    rowNames: z.array(z.string().min(1)).min(1).describe('Series labels, one per row of data.'),
    columnNames: z.array(z.string().min(1)).min(1).describe('Category labels, one per column of data.'),
    data: z
      .array(z.array(z.number()))
      .min(1)
      .describe('Numeric matrix: one array per row name, each with one value per column name.'),
    chartType: z.enum(CHART_TYPES).default('vertical_bar_2d'),
    groupBy: z.enum(['row', 'column']).default('row').describe('Whether each row or each column becomes a series.'),
    force: ForceSchema,
  }),
  output: z.object({
    slideIndex: z.number(),
    chartCount: z.number().describe('Charts on the slide after the insert.'),
    refHealed: z.boolean(),
    note: z.string(),
  }),
  async run(input, ctx) {
    const target = parseSlideRef(input.slideRef);

    if (input.data.length !== input.rowNames.length) {
      throw new EtchError('BAD_ARG', `data has ${input.data.length} rows but rowNames has ${input.rowNames.length}.`);
    }
    for (const [i, row] of input.data.entries()) {
      if (row.length !== input.columnNames.length) {
        throw new EtchError(
          'BAD_ARG',
          `data row ${i + 1} has ${row.length} values but columnNames has ${input.columnNames.length}.`,
        );
      }
    }
    // Tabs and newlines are the field separators on the way to AppleScript.
    for (const name of [...input.rowNames, ...input.columnNames]) {
      if (/[\t\n\r]/.test(name)) {
        throw new EtchError('BAD_ARG', 'Row and column names cannot contain tabs or newlines.');
      }
    }

    const resolved = await resolveSlides(target.docId, [{ index: target.slideIndex, fp: target.fp }], ctx.signal);
    const entry = resolved.resolved[0];
    if (!entry) throw new EtchError('INTERNAL', 'Slide resolution returned nothing.');

    guardUnsaved(resolved, input.force);

    const result = await runAppleScript({
      scriptId: 'keynote/add-chart',
      positional: [
        target.docId,
        String(entry.index),
        input.rowNames.join('\t'),
        input.columnNames.join('\t'),
        input.data.map((row) => row.join('\t')).join('\n'),
        input.chartType,
        input.groupBy,
      ],
      deadlineMs: DEADLINES.mutate,
      signal: ctx.signal,
      app: APP_NAME,
    });

    const [slideIndex, chartCount] = parseOkLine(result.value, 2);

    return {
      slideIndex: Number(slideIndex),
      chartCount: Number(chartCount),
      refHealed: entry.healed,
      note: 'iWork exposes no scriptable properties on a chart, so its data, type and styling cannot be read back or changed. To alter it, delete it and create a new one.',
    };
  },
});

function docIdFromDocRef(ref: string): string {
  const withoutScheme = ref.slice(ref.indexOf('://') + 3);
  const [docPart] = withoutScheme.split('/');
  const docId = decodeURIComponent((docPart ?? '').split('?')[0] ?? '');
  if (!docId) {
    throw new EtchError('BAD_REF', `Could not read a document id from ${ref}.`);
  }
  return docId;
}
