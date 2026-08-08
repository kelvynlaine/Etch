/**
 * The one pipeline.
 *
 *   validate input
 *     -> capability guard (installed? enabled?)
 *     -> liveness probe (memoised)          [APP_UNRESPONSIVE + modal diagnosis]
 *     -> app lock (in-process + cross-process)  [BUSY]
 *     -> run the operation                  [OSA_TIMEOUT | AE errors | STALE_REF]
 *     -> log (including the overwritten value)
 *     -> release
 *
 * Every surface calls exactly this. There is no second path.
 */

import { z } from 'zod';

import { enabledApps, isDevMode } from '../config.ts';
import { EtchError, toEtchError } from '../errors.ts';
import { withAppLock } from '../lock/appLock.ts';
import { logOperation } from '../log.ts';
import { requireResponsive } from '../liveness/probe.ts';
import { parseRef } from '../ref/ref.ts';
import { ALL_APPS, type AppId } from '../schema/common.ts';
import { hasTouchedDocument, markDocumentTouched } from '../session.ts';
import { getOperation } from './registry.ts';
import type { AnyOperation, OpContext } from './types.ts';

export interface ExecuteOptions {
  signal?: AbortSignal | undefined;
  /** Diagnostic sink. Defaults to dropping messages. */
  log?: ((message: string) => void) | undefined;
}

export interface ExecuteResult {
  opId: string;
  value: unknown;
  durationMs: number;
}

/**
 * Work out which app an operation will drive.
 * Shared operations carry it in their input, either as `app` or inside a ref.
 */
function resolveLockApp(op: AnyOperation, input: unknown): AppId | null {
  if (op.lock === 'none') return null;
  if (op.lock !== 'input') return op.lock;

  const record = (input ?? {}) as Record<string, unknown>;

  if (typeof record.app === 'string' && (ALL_APPS as readonly string[]).includes(record.app)) {
    return record.app as AppId;
  }

  const ref = firstRef(record);
  if (ref) return parseRef(ref).app;

  throw new EtchError('BAD_ARG', `Could not determine the target app for ${op.id}.`, {
    hint: 'Pass either an `app` field or a ref produced by a locate tool.',
  });
}

/**
 * Find the ref an operation is addressing.
 *
 * Structural, not a hard-coded field list: every ref-bearing input is named
 * `*Ref` by convention, and a list would silently miss the next one somebody
 * adds — which costs a real behaviour (the once-per-document unsaved-changes
 * warning fires forever) with no error to point at.
 */
function firstRef(input: Record<string, unknown>): string | null {
  const keys = Object.keys(input).filter((k) => k === 'ref' || k.endsWith('Ref'));
  // docRef first: an op that takes both a document and an element addresses the
  // same document either way, but docRef is the one that is always present.
  keys.sort((a, b) => Number(b === 'docRef') - Number(a === 'docRef'));

  for (const key of keys) {
    const value = input[key];
    if (typeof value === 'string' && value.includes('://')) return value;
  }
  return null;
}

function resolveDocId(input: Record<string, unknown>): string | null {
  const ref = firstRef(input);
  if (!ref) return null;
  try {
    return parseRef(ref).docId;
  } catch {
    return null;
  }
}

function formatValidationError(op: AnyOperation, error: z.ZodError): EtchError {
  const issues = error.issues.slice(0, 6).map((issue) => {
    const path = issue.path.length > 0 ? issue.path.join('.') : '(root)';
    return `${path}: ${issue.message}`;
  });
  return new EtchError('BAD_ARG', `Invalid input for ${op.id}.`, {
    details: { issues },
    hint: 'Check the parameter schema for this tool.',
  });
}

/**
 * Refuse a parameter the operation does not have.
 *
 * Zod strips unknown keys by default, so `{"position": 2}` on an operation that
 * takes `placement` + `anchorRef` would be dropped in silence and the call
 * would succeed while doing something else — a slide appended at the end
 * instead of inserted in the middle, and a result that looks like success.
 * That is precisely the silent-wrong-behaviour this design exists to prevent,
 * and a caller inventing a plausible parameter name is a normal failure mode
 * for both a model and a person.
 */
function rejectUnknownKeys(op: AnyOperation, rawInput: unknown): void {
  if (rawInput === null || typeof rawInput !== 'object' || Array.isArray(rawInput)) return;

  const known = Object.keys((op.input as unknown as { shape?: Record<string, unknown> }).shape ?? {});
  if (known.length === 0) return;

  const unknown = Object.keys(rawInput as Record<string, unknown>).filter((key) => !known.includes(key));
  if (unknown.length === 0) return;

  throw new EtchError(
    'BAD_ARG',
    `${op.id} has no parameter named ${unknown.map((k) => `"${k}"`).join(', ')}. Nothing was done.`,
    {
      details: { unknown, accepted: known },
      hint: `Accepted parameters: ${known.join(', ')}.`,
    },
  );
}

export async function executeOperation(
  opId: string,
  rawInput: unknown,
  options: ExecuteOptions = {},
): Promise<ExecuteResult> {
  const startedAt = Date.now();
  const op = getOperation(opId);

  rejectUnknownKeys(op, rawInput);

  const parsed = op.input.safeParse(rawInput ?? {});
  if (!parsed.success) throw formatValidationError(op, parsed.error);
  const input = parsed.data as Record<string, unknown>;

  const lockApp = resolveLockApp(op, input);
  if (lockApp && !enabledApps().includes(lockApp)) {
    throw new EtchError('APP_DISABLED', `${lockApp} is excluded by ETCH_APPS.`, {
      hint: `Current ETCH_APPS: ${enabledApps().join(', ')}`,
    });
  }

  // The unsaved-changes guard is a once-per-document warning, not a permanent
  // obstacle: after Etch's own first edit the document is always modified, so
  // asking again on every call would just train the caller to pass force
  // blindly. See session.ts.
  const docId = resolveDocId(input);
  if (op.family === 'mutate' && docId && input.force === false && hasTouchedDocument(docId)) {
    input.force = true;
  }

  const signal = options.signal ?? new AbortController().signal;
  const ctx: OpContext = {
    signal,
    deadlineMs: op.deadlineMs,
    log: options.log ?? (() => {}),
    opId: op.id,
  };

  const invoke = async (): Promise<unknown> => {
    if (lockApp && op.requires?.appResponsive !== false) {
      await requireResponsive(lockApp);
    }
    const value = await op.run(input, ctx);
    // Validating our own output on the hot path costs latency and catches
    // nothing in production — but it catches plenty while developing.
    if (isDevMode()) {
      const check = op.output.safeParse(value);
      if (!check.success) {
        throw new EtchError('INTERNAL', `Operation ${op.id} returned a value that violates its output schema.`, {
          details: { issues: check.error.issues.slice(0, 6) },
        });
      }
    }
    return value;
  };

  try {
    const value = lockApp ? await withAppLock(lockApp, op.id, invoke, signal) : await invoke();
    const durationMs = Date.now() - startedAt;

    const record = (value ?? {}) as Record<string, unknown>;

    if (op.family === 'mutate') {
      // Remember every document this process has written to, including one it
      // just created (whose id only exists in the result).
      const written = docId ?? (typeof record.docId === 'string' ? record.docId : null);
      if (written) markDocumentTouched(written);
      else if (typeof record.ref === 'string' && record.ref.includes('://')) {
        try {
          markDocumentTouched(parseRef(record.ref).docId);
        } catch {
          /* not a ref we can read; nothing to remember */
        }
      }
    }

    logOperation({
      opId: op.id,
      family: op.family,
      effect: op.effect,
      app: lockApp ?? op.app,
      durationMs,
      ok: true,
      ...(typeof record.ref === 'string' ? { ref: record.ref } : {}),
      ...(typeof record.refHealed === 'boolean' ? { refHealed: record.refHealed } : {}),
      ...(op.family === 'mutate' && record.previous !== undefined ? { previous: record.previous } : {}),
    });

    return { opId: op.id, value, durationMs };
  } catch (error) {
    const etchError = toEtchError(error);
    logOperation({
      opId: op.id,
      family: op.family,
      effect: op.effect,
      app: lockApp ?? op.app,
      durationMs: Date.now() - startedAt,
      ok: false,
      error: { code: etchError.code, message: etchError.message },
    });
    throw etchError;
  }
}
