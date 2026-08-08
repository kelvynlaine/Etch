/**
 * Which documents Etch has already written to.
 *
 * This exists to make the unsaved-changes warning useful instead of merely
 * annoying.
 *
 * The risk worth flagging is narrow: a document is open with unsaved manual
 * edits of the user's own, and an automated change is about to be committed to
 * disk alongside them, because iWork autosaves in place and there is no dry
 * run. Saying so once is helpful.
 *
 * Saying so every time is not. After Etch's own first edit the document is
 * *always* modified, so a naive check blocks every subsequent call and forces
 * `force: true` into all of them — which trains the caller to pass it blindly
 * and destroys the signal entirely.
 *
 * Hence: at most once per document, and never for a document with no file on
 * disk (there is nothing to entangle with). The record is persisted because the
 * CLI is a fresh process on every call, and a warning that reappears on every
 * `etch run` would be exactly the friction we are trying to avoid. Document ids
 * are session-scoped — Keynote mints a new one on reopen — so entries go stale
 * on their own; the TTL just stops the file growing forever.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { ETCH_HOME } from './config.ts';

const STATE_PATH = join(ETCH_HOME, 'touched.json');
const TTL_MS = 24 * 60 * 60 * 1000;

type TouchedMap = Record<string, number>;

let cache: TouchedMap | null = null;

function load(): TouchedMap {
  if (cache) return cache;
  if (!existsSync(STATE_PATH)) {
    cache = {};
    return cache;
  }
  try {
    const parsed = JSON.parse(readFileSync(STATE_PATH, 'utf8')) as TouchedMap;
    const cutoff = Date.now() - TTL_MS;
    cache = Object.fromEntries(Object.entries(parsed).filter(([, at]) => typeof at === 'number' && at > cutoff));
  } catch {
    cache = {};
  }
  return cache;
}

function persist(map: TouchedMap): void {
  try {
    mkdirSync(ETCH_HOME, { recursive: true, mode: 0o700 });
    writeFileSync(STATE_PATH, JSON.stringify(map), { mode: 0o600 });
  } catch {
    // Losing this record only means one extra warning. Never fail an operation for it.
  }
}

export function hasTouchedDocument(docId: string): boolean {
  return Object.hasOwn(load(), docId);
}

export function markDocumentTouched(docId: string): void {
  const map = load();
  if (Object.hasOwn(map, docId)) return;
  map[docId] = Date.now();
  persist(map);
}

export function forgetDocument(docId: string): void {
  const map = load();
  if (!Object.hasOwn(map, docId)) return;
  delete map[docId];
  persist(map);
}

/** Test seam. */
export function _resetSession(): void {
  cache = {};
  persist({});
}
