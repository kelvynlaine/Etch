/**
 * @etch/core — the single source of truth.
 *
 * The MCP server, the HTTP server and the CLI are thin adapters over this
 * module. None of them contains business logic; all three iterate the same
 * operation registry and call the same execute pipeline.
 */

// Importing the operation modules is what populates the registry.
import './apps/index.ts';

export { EtchError, isEtchError, toEtchError, parseAeCode, classifyOsaFailure } from './errors.ts';
export type { EtchErrorCode } from './errors.ts';

export {
  CONFIG_PATH,
  ETCH_HOME,
  LOCKS_DIR,
  LOGS_DIR,
  ensureConfig,
  enabledApps,
  generateApiKey,
  isDevMode,
  readConfig,
  resolveApiKey,
  rotateApiKey,
} from './config.ts';
export type { EtchConfig } from './config.ts';

export { ALL_APPS, APPS, AppIdSchema, ColorSchema, PosixPathSchema, rgb16ToHex } from './schema/common.ts';
export type { AppId, AppInfo, Rgb16 } from './schema/common.ts';

export { describeOperation, toJsonSchema } from './schema/jsonschema.ts';
export type { JsonSchema, OperationDescriptor } from './schema/jsonschema.ts';

export { defineOperation, getOperation, listOperations } from './registry/registry.ts';
export { executeOperation } from './registry/execute.ts';
export type { ExecuteOptions, ExecuteResult } from './registry/execute.ts';
export { annotationsFor, effectLabel } from './registry/annotations.ts';
export type { McpToolAnnotations } from './registry/annotations.ts';
export { DEADLINES } from './registry/types.ts';
export type { AnyOperation, Operation, OpContext, OpEffect, OpFamily } from './registry/types.ts';

export { probeAll, probeApp, requireResponsive, clearProbeCache } from './liveness/probe.ts';
export type { AppStatus } from './liveness/probe.ts';

export { forceUnlock, inspectLock, withAppLock } from './lock/appLock.ts';

export { documentRef, formatRef, parseRef, requireApp, requireIndex, segment } from './ref/ref.ts';
export type { EtchRef, RefSegment } from './ref/ref.ts';
export { HEAL_RADIUS, etchHash, healIndex, preview } from './ref/fingerprint.ts';

export { runAppleScript, runJxa, runOsa } from './osa/runner.ts';
export type { OsaLang, OsaResult, RunOsaOptions } from './osa/runner.ts';

export { forgetDocument, hasTouchedDocument, markDocumentTouched } from './session.ts';

export { debug, logOperation, setLogSurface } from './log.ts';
export type { LogSurface } from './log.ts';
