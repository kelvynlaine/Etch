/**
 * Keynote ref helpers.
 *
 * Refs look like:
 *   keynote://<docId>                          the document
 *   keynote://<docId>/slide/3?v=a7f3c210       a slide
 *   keynote://<docId>/slide/3/textItem/2?v=…   an item on a slide
 *
 * `?v=` is the content fingerprint captured when the element was located. It
 * deliberately excludes the index, so inserting a slide above shifts the index
 * but not the fingerprint — which is what makes healing possible.
 */

import { z } from 'zod';

import { EtchError } from '../../errors.ts';
import { formatRef, parseRef, requireApp, type EtchRef } from '../../ref/ref.ts';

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

export const SlideRefSchema = z
  .string()
  .describe('Slide ref from keynote_outline or keynote_find_slides, e.g. keynote://<id>/slide/3?v=a7f3c210.');

export interface SlideTarget {
  docId: string;
  slideIndex: number;
  fp: string | undefined;
}

export function parseSlideRef(raw: string): SlideTarget {
  const ref = requireApp(parseRef(raw), 'keynote');
  const slide = ref.segments.find((s) => s.kind === 'slide');
  if (!slide?.index) {
    throw new EtchError('BAD_REF', `${raw} does not address a slide.`, {
      hint: 'Use keynote_outline or keynote_find_slides to get a slide ref.',
    });
  }
  return { docId: ref.docId, slideIndex: slide.index, fp: ref.fingerprint };
}

export interface ItemTarget extends SlideTarget {
  kind: ItemKind;
  itemIndex: number;
  itemFp: string | undefined;
  /** Fingerprint of the enclosing slide, carried separately from the item's own. */
  slideFp: string | undefined;
}

/**
 * An item ref carries two fingerprints: the slide's (in a `sv` query param) and
 * the item's (in `v`). Both are verified, because a shifted slide and a shifted
 * item are different failures with different fixes.
 */
export function parseItemRef(raw: string): ItemTarget {
  const ref = requireApp(parseRef(raw), 'keynote');
  const slide = ref.segments.find((s) => s.kind === 'slide');
  const item = ref.segments.find((s) => (ITEM_KINDS as readonly string[]).includes(s.kind));

  if (!slide?.index || !item?.index) {
    throw new EtchError('BAD_REF', `${raw} does not address an item on a slide.`, {
      hint: 'Use keynote_slide_items to get an item ref.',
    });
  }

  const slideFp = new URLSearchParams(raw.split('?')[1] ?? '').get('sv') ?? undefined;

  return {
    docId: ref.docId,
    slideIndex: slide.index,
    fp: ref.fingerprint,
    slideFp,
    kind: item.kind as ItemKind,
    itemIndex: item.index,
    itemFp: ref.fingerprint,
  };
}

export function slideRef(docId: string, index: number, fp?: string): string {
  return formatRef({
    app: 'keynote',
    docId,
    segments: [{ kind: 'slide', index }],
    ...(fp ? { fingerprint: fp } : {}),
  });
}

export function itemRef(
  docId: string,
  slideIndex: number,
  kind: ItemKind,
  itemIndex: number,
  itemFp?: string,
  slideFp?: string,
): string {
  const base = formatRef({
    app: 'keynote',
    docId,
    segments: [
      { kind: 'slide', index: slideIndex },
      { kind, index: itemIndex },
    ],
    ...(itemFp ? { fingerprint: itemFp } : {}),
  });
  if (!slideFp) return base;
  return `${base}${itemFp ? '&' : '?'}sv=${slideFp}`;
}

export function documentIdOf(ref: string): { docId: string; parsed: EtchRef } {
  const parsed = requireApp(parseRef(ref), 'keynote');
  return { docId: parsed.docId, parsed };
}
