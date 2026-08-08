/**
 * The operation registry — the single source of truth every surface reads.
 *
 * An operation is one capability. The MCP server, the HTTP server and the CLI
 * are each a ~60-line loop over `registry.list()`; none of them knows anything
 * about Keynote, Pages or Numbers.
 */

import type { z } from 'zod';

import type { AppId } from '../schema/common.ts';
import type { OsaLang } from '../osa/runner.ts';

/**
 * `family` encodes the design rule the whole project is built on: locate tools
 * find an exact address without dumping content; mutate tools act only on an
 * address that was located. Nothing is allowed to do both.
 */
export type OpFamily = 'locate' | 'mutate';

/**
 * `effect` is what the operation touches. MCP annotations are derived from it
 * rather than hand-written per operation, because thirty hand-written hint sets
 * drift and a derivation function can be tested.
 */
export type OpEffect =
  /** Reads app state. Changes nothing. */
  | 'read'
  /** Modifies a document in place. */
  | 'write'
  /** Writes to the filesystem (export, save-as). */
  | 'fs'
  /** Changes app or window state (open, close, activate). */
  | 'ui';

export interface OpContext {
  /** Cancellation from the calling surface (MCP request, HTTP disconnect, SIGINT). */
  signal: AbortSignal;
  /** Wall-clock budget remaining for this call. */
  deadlineMs: number;
  /** Diagnostic line. MCP → notifications/message, HTTP → server log, CLI → stderr. */
  log: (message: string) => void;
  /** Which operation is running, for lock bookkeeping and logs. */
  opId: string;
}

export interface OpRequirements {
  /** Fail fast with a diagnosis if the app is not answering Apple Events. Default true. */
  appResponsive?: boolean;
}

export interface Operation<Input extends z.ZodType = z.ZodType, Output extends z.ZodType = z.ZodType> {
  /** Stable tool name. Snake case; app-prefixed unless genuinely cross-app. */
  id: string;
  /** The app this drives, or 'shared' when the app is a parameter. */
  app: AppId | 'shared';
  family: OpFamily;
  effect: OpEffect;
  /** Short human title, shown in MCP clients. */
  title: string;
  /** What it does and when to reach for it. Keep under ~200 chars; detail goes in field descriptions. */
  description: string;
  input: Input;
  output: Output;
  /** Which runner this operation's script uses. */
  lang: OsaLang;
  /** Wall-clock budget. Exceeding it kills the osascript process. */
  deadlineMs: number;
  requires?: OpRequirements;
  /**
   * Which app to lock. `'input'` means "read it from the validated input", used
   * by the shared operations that take an `app` or a ref.
   */
  lock: AppId | 'input' | 'none';
  run: (input: z.infer<Input>, ctx: OpContext) => Promise<z.infer<Output>>;
}

/** Loosely typed view used by the adapters, which iterate heterogeneous operations. */
export type AnyOperation = Operation<z.ZodType, z.ZodType>;

/**
 * Standard deadlines. Long exports get a wildly generous budget because a
 * Keynote movie render genuinely takes minutes, and reporting failure while the
 * app quietly finishes the job is the worst possible outcome.
 */
export const DEADLINES = {
  locate: 8_000,
  read: 10_000,
  mutate: 15_000,
  open: 45_000,
  exportDocument: 180_000,
  exportMovie: 1_800_000,
} as const;
