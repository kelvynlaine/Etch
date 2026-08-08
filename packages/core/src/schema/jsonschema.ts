/**
 * Zod → JSON Schema, used by the HTTP OpenAPI document and the generated skill
 * reference. Both read the same schemas the operations validate against, so the
 * docs cannot drift from the implementation.
 */

import { z } from 'zod';

import type { AnyOperation } from '../registry/types.ts';

export type JsonSchema = Record<string, unknown>;

/**
 * `io: 'input'` makes zod emit the schema of what callers must send (before
 * transforms and defaults), which is what a tool caller needs.
 */
export function toJsonSchema(schema: z.ZodType, io: 'input' | 'output' = 'input'): JsonSchema {
  try {
    return z.toJSONSchema(schema, { io, unrepresentable: 'any', cycles: 'ref' }) as JsonSchema;
  } catch {
    // A schema with an unrepresentable transform still needs to render something.
    return { type: 'object', additionalProperties: true };
  }
}

export interface OperationDescriptor {
  id: string;
  app: string;
  family: string;
  effect: string;
  title: string;
  description: string;
  deadlineMs: number;
  input: JsonSchema;
  output: JsonSchema;
}

export function describeOperation(op: AnyOperation): OperationDescriptor {
  return {
    id: op.id,
    app: op.app,
    family: op.family,
    effect: op.effect,
    title: op.title,
    description: op.description,
    deadlineMs: op.deadlineMs,
    input: toJsonSchema(op.input, 'input'),
    output: toJsonSchema(op.output, 'output'),
  };
}
