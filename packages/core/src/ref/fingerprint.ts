/**
 * Fingerprints for located elements.
 *
 * A locate tool returns an index plus a fingerprint of the element's *content*.
 * The fingerprint deliberately excludes the index — that is the whole point: if
 * the user inserts a slide, the index shifts but the fingerprint does not, which
 * is what lets us heal the reference instead of writing to the wrong slide.
 *
 * The hash is FNV-1a 32-bit rather than SHA-256 because it must be computable
 * inside the JXA script (see osa/preamble.jxa.js), so that a whole
 * locate/verify/heal/mutate cycle fits in ONE Apple Event round trip. The two
 * implementations must stay byte-identical; `test/fingerprint.test.ts` pins them.
 */

/** FNV-1a 32-bit over UTF-16 code units, low byte then high byte. */
export function etchHash(str: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    h ^= code & 0xff;
    h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0;
    const hi = code >>> 8;
    if (hi) {
      h ^= hi;
      h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0;
    }
  }
  return h.toString(16).padStart(8, '0');
}

/** Mirror of `etchPreview` in the JXA preamble. */
export function preview(value: unknown, max: number): string {
  if (value === null || value === undefined) return '';
  const s = String(value).replace(/\s+/g, ' ').trim();
  return s.length > max ? s.slice(0, max) : s;
}

/**
 * How far either side of the recorded index we look for a matching fingerprint
 * before giving up. Chosen so that "the user inserted or deleted a couple of
 * slides" heals, while "the document was restructured" does not silently write
 * somewhere unexpected.
 */
export const HEAL_RADIUS = 3;

export type HealOutcome =
  | { status: 'exact'; index: number }
  | { status: 'healed'; index: number }
  /** Nothing in the window looks like what was located. */
  | { status: 'gone' }
  /** Several elements in the window are indistinguishable — refuse to guess. */
  | { status: 'ambiguous'; matches: number[] };

/**
 * Given the fingerprints currently observed for a window of candidate indices,
 * decide which index the caller meant.
 *
 * `candidates` maps a 1-based index to its current fingerprint.
 *
 * The ambiguity case matters more than it looks. A deck of freshly inserted
 * blank slides has many slides with identical content, so identical
 * fingerprints. Healing to "the nearest one that looks the same" would be a
 * coin flip dressed up as precision, so we refuse and make the caller
 * re-locate.
 */
export function healIndex(
  recordedIndex: number,
  expected: string | undefined,
  candidates: ReadonlyMap<number, string>,
): HealOutcome {
  // No fingerprint recorded, or the element has an inherently stable address
  // (a Numbers A1 cell): trust the index if it exists at all.
  if (!expected) {
    return candidates.has(recordedIndex) ? { status: 'exact', index: recordedIndex } : { status: 'gone' };
  }

  if (candidates.get(recordedIndex) === expected) {
    return { status: 'exact', index: recordedIndex };
  }

  const matches: number[] = [];
  for (let distance = 1; distance <= HEAL_RADIUS; distance++) {
    for (const index of [recordedIndex - distance, recordedIndex + distance]) {
      if (candidates.get(index) === expected) matches.push(index);
    }
  }

  if (matches.length === 0) return { status: 'gone' };
  if (matches.length > 1) return { status: 'ambiguous', matches };
  return { status: 'healed', index: matches[0] as number };
}
