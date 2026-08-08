/**
 * Etch references.
 *
 * A ref is a URL-shaped string that a locate tool produces and a mutate tool
 * consumes. It is the only address Etch understands — there is deliberately no
 * "operate on the front document" mode, because with three surfaces in flight
 * "the front document" is a race condition rather than an address.
 *
 *   keynote://<docId>/slide/3?v=a7f3c210
 *   keynote://<docId>/slide/3/title
 *   keynote://<docId>/slide/3/item/2?v=1f0c9b44
 *   numbers://<docId>/sheet/2:Feuille%201/table/1:Tableau%201/cell/B4
 *   pages://<docId>/body/paragraph/17?v=91b0de44
 *
 * Segment values may carry a localised display name after a colon
 * (`2:Feuille%201`). The name is advisory — it is used to heal a shifted index
 * and to write readable errors — while the number is what addresses the element.
 * Names are URL-encoded because iWork names routinely contain spaces and, on a
 * French system, accents.
 */

import { EtchError } from '../errors.ts';
import { ALL_APPS, type AppId } from '../schema/common.ts';

export interface RefSegment {
  /** The element kind: `slide`, `sheet`, `table`, `cell`, `paragraph`, `item`, … */
  kind: string;
  /** 1-based index, when the segment addresses by position. */
  index?: number;
  /** Localised display name, when known. */
  name?: string;
  /** Literal address, for kinds that address by string (`cell/B4`, `range/A1:C3`). */
  address?: string;
}

export interface EtchRef {
  app: AppId;
  docId: string;
  segments: RefSegment[];
  /** Content fingerprint captured at locate time. */
  fingerprint?: string;
  /** The exact string this was parsed from, for round-tripping in errors. */
  readonly raw: string;
}

/** Kinds addressed by a literal string rather than an index. */
const ADDRESS_KINDS = new Set(['cell', 'range']);

/** Kinds that are leaf properties rather than addressable elements. */
const PROPERTY_KINDS = new Set(['title', 'body', 'notes', 'text']);

function badRef(raw: string, why: string): never {
  throw new EtchError('BAD_REF', `Malformed ref ${JSON.stringify(raw)}: ${why}`, {
    hint: 'Refs come from locate tools (keynote_outline, keynote_find_slides, …). Do not hand-write them.',
  });
}

export function parseRef(raw: string): EtchRef {
  if (typeof raw !== 'string' || raw.length === 0) badRef(String(raw), 'empty');

  const schemeEnd = raw.indexOf('://');
  if (schemeEnd < 0) badRef(raw, 'missing "<app>://" scheme');

  const app = raw.slice(0, schemeEnd) as AppId;
  if (!(ALL_APPS as readonly string[]).includes(app)) {
    badRef(raw, `unknown app "${app}" (expected one of ${ALL_APPS.join(', ')})`);
  }

  let rest = raw.slice(schemeEnd + 3);
  let fingerprint: string | undefined;

  const queryStart = rest.indexOf('?');
  if (queryStart >= 0) {
    const query = new URLSearchParams(rest.slice(queryStart + 1));
    const v = query.get('v');
    if (v) fingerprint = v;
    rest = rest.slice(0, queryStart);
  }

  const parts = rest.split('/').filter((p) => p.length > 0);
  const docIdRaw = parts.shift();
  if (!docIdRaw) badRef(raw, 'missing document id');
  const docId = decodeURIComponent(docIdRaw);

  const segments: RefSegment[] = [];
  while (parts.length > 0) {
    const kind = decodeURIComponent(parts.shift() as string);

    if (PROPERTY_KINDS.has(kind) && parts.length === 0) {
      segments.push({ kind });
      continue;
    }

    const valueRaw = parts.shift();
    if (valueRaw === undefined) badRef(raw, `segment "${kind}" has no value`);

    if (ADDRESS_KINDS.has(kind)) {
      segments.push({ kind, address: decodeURIComponent(valueRaw).toUpperCase() });
      continue;
    }

    const colon = valueRaw.indexOf(':');
    const indexPart = colon >= 0 ? valueRaw.slice(0, colon) : valueRaw;
    const namePart = colon >= 0 ? decodeURIComponent(valueRaw.slice(colon + 1)) : undefined;

    const index = Number.parseInt(indexPart, 10);
    if (!Number.isInteger(index) || index < 1) {
      badRef(raw, `segment "${kind}" has a non-positive index ${JSON.stringify(indexPart)}`);
    }

    segments.push({ kind, index, ...(namePart ? { name: namePart } : {}) });
  }

  if (segments.length === 0 && parts.length === 0) {
    // A bare document ref (`keynote://<id>`) is legal and common.
  }

  return { app, docId, segments, ...(fingerprint ? { fingerprint } : {}), raw };
}

export function formatRef(ref: Omit<EtchRef, 'raw'>): string {
  const path = ref.segments
    .map((segment) => {
      if (segment.address !== undefined) {
        return `${encodeURIComponent(segment.kind)}/${encodeURIComponent(segment.address)}`;
      }
      if (segment.index === undefined) return encodeURIComponent(segment.kind);
      const value =
        segment.name !== undefined
          ? `${segment.index}:${encodeURIComponent(segment.name)}`
          : String(segment.index);
      return `${encodeURIComponent(segment.kind)}/${value}`;
    })
    .join('/');

  const base = `${ref.app}://${encodeURIComponent(ref.docId)}${path ? `/${path}` : ''}`;
  return ref.fingerprint ? `${base}?v=${ref.fingerprint}` : base;
}

/** A document-only ref, for tools that act on a whole document. */
export function documentRef(app: AppId, docId: string): string {
  return formatRef({ app, docId, segments: [] });
}

/** Find the first segment of a given kind. */
export function segment(ref: EtchRef, kind: string): RefSegment | undefined {
  return ref.segments.find((s) => s.kind === kind);
}

/**
 * Read a required 1-based index off a ref, with an error that tells the caller
 * which locate tool to re-run.
 */
export function requireIndex(ref: EtchRef, kind: string, locateTool: string): number {
  const found = segment(ref, kind);
  if (!found || found.index === undefined) {
    throw new EtchError('BAD_REF', `Ref ${ref.raw} does not address a ${kind}.`, {
      hint: `Use ${locateTool} to obtain a ${kind} ref.`,
    });
  }
  return found.index;
}

/** Assert the ref belongs to the expected app before we send it anywhere. */
export function requireApp(ref: EtchRef, app: AppId): EtchRef {
  if (ref.app !== app) {
    throw new EtchError('BAD_REF', `Expected a ${app} ref but got ${ref.app}: ${ref.raw}`);
  }
  return ref;
}
