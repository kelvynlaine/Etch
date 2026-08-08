/**
 * Operation storage and lookup.
 */

import { EtchError } from '../errors.ts';
import { enabledApps } from '../config.ts';
import type { AppId } from '../schema/common.ts';
import type { AnyOperation, Operation } from './types.ts';
import type { z } from 'zod';

const operations = new Map<string, AnyOperation>();

export function defineOperation<I extends z.ZodType, O extends z.ZodType>(op: Operation<I, O>): Operation<I, O> {
  if (operations.has(op.id)) {
    throw new Error(`Duplicate operation id: ${op.id}`);
  }
  if (!/^[a-z][a-z0-9_]{2,63}$/.test(op.id)) {
    throw new Error(`Invalid operation id ${JSON.stringify(op.id)}: expected snake_case, 3-64 chars.`);
  }
  operations.set(op.id, op as unknown as AnyOperation);
  return op;
}

/**
 * Every registered operation, filtered by ETCH_APPS.
 * Shared operations are always present — they take the app as a parameter and
 * validate it against the allowlist at call time.
 */
export function listOperations(): AnyOperation[] {
  const allowed = new Set<AppId>(enabledApps());
  return [...operations.values()]
    .filter((op) => op.app === 'shared' || allowed.has(op.app))
    .sort((a, b) => a.id.localeCompare(b.id));
}

export function getOperation(id: string): AnyOperation {
  const op = operations.get(id);
  if (!op) {
    const known = [...operations.keys()].sort();
    throw new EtchError('BAD_ARG', `Unknown operation: ${id}`, {
      hint: `Known operations: ${known.join(', ')}`,
    });
  }

  if (op.app !== 'shared' && !enabledApps().includes(op.app)) {
    throw new EtchError('APP_DISABLED', `Operation ${id} is disabled because ETCH_APPS excludes ${op.app}.`, {
      hint: `Current ETCH_APPS: ${enabledApps().join(', ')}`,
    });
  }

  return op;
}

/** Test seam. */
export function _resetRegistry(): void {
  operations.clear();
}
