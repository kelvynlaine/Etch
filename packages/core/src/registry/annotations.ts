/**
 * MCP tool annotations, derived from `effect` rather than written per operation.
 *
 * The MCP defaults are the pessimistic ones — an unannotated tool is treated as
 * destructive and open-world — so every operation gets an explicit set.
 */

import type { AnyOperation, OpEffect } from './types.ts';

export interface McpToolAnnotations {
  title: string;
  readOnlyHint: boolean;
  destructiveHint: boolean;
  idempotentHint: boolean;
  openWorldHint: boolean;
}

/**
 * Operations that remove or overwrite content the user cannot trivially
 * reconstruct. Everything else that writes is additive or a property set, and
 * remains undoable with ⌘Z inside the app.
 */
const DESTRUCTIVE_OPS = new Set([
  'keynote_arrange_slides',
  'etch_close_document',
  'numbers_range_ops',
  'numbers_table_structure',
  'pages_set_paragraph',
]);

export function annotationsFor(op: AnyOperation): McpToolAnnotations {
  const readOnly = op.effect === 'read';
  return {
    title: op.title,
    readOnlyHint: readOnly,
    destructiveHint: readOnly ? false : DESTRUCTIVE_OPS.has(op.id),
    // Setting a property to a value is idempotent; inserting an element is not.
    idempotentHint: readOnly || isIdempotent(op),
    // Everything Etch does is local to this machine.
    openWorldHint: false,
  };
}

function isIdempotent(op: AnyOperation): boolean {
  if (op.effect === 'read') return true;
  // Anything whose name implies insertion or arrangement changes the document
  // differently each time it runs.
  return !/^(.*_)?(add|new|open|arrange|duplicate)_/.test(op.id) && !/_add_/.test(op.id);
}

/** Used by the HTTP layer and the generated skill reference. */
export function effectLabel(effect: OpEffect): string {
  switch (effect) {
    case 'read':
      return 'read-only';
    case 'write':
      return 'modifies the document';
    case 'fs':
      return 'writes a file';
    case 'ui':
      return 'changes app state';
  }
}
