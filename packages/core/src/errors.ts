/**
 * Error taxonomy for Etch.
 *
 * Apple Event error messages are LOCALISED (this machine returns
 * "Il est impossible d'obtenir l'objet." for -1728). Never match on message
 * text — the only stable signal is the trailing numeric code.
 */

export type EtchErrorCode =
  /** The referenced element no longer matches its fingerprint, or the specifier resolved to nothing. */
  | 'STALE_REF'
  /** The referenced document is not open any more. */
  | 'STALE_DOC'
  /** A ref string could not be parsed. */
  | 'BAD_REF'
  /** Input failed schema validation, or an argument was coerced wrongly by osascript. */
  | 'BAD_ARG'
  /** The osascript process exceeded its wall-clock deadline and was killed. */
  | 'OSA_TIMEOUT'
  /** The target app is not running. */
  | 'APP_NOT_RUNNING'
  /** The app is running but not answering Apple Events (usually a modal panel). */
  | 'APP_UNRESPONSIVE'
  /** The app is not installed on this machine. */
  | 'APP_NOT_INSTALLED'
  /** The app is installed but excluded via ETCH_APPS. */
  | 'APP_DISABLED'
  /** macOS automation permission (TCC) has not been granted. */
  | 'TCC_DENIED'
  /** Another Etch operation holds the lock for this app. */
  | 'BUSY'
  /** The script itself threw. */
  | 'SCRIPT_ERROR'
  /** The user cancelled a dialog. */
  | 'USER_CANCELLED'
  /** A filesystem precondition failed (missing parent, iCloud placeholder, sandbox denial). */
  | 'FS_ERROR'
  /** The operation refused to run because the document has unsaved changes. */
  | 'UNSAVED_CHANGES'
  /** The operation is not supported by this app's AppleScript dictionary. */
  | 'UNSUPPORTED'
  /** Anything we could not classify. */
  | 'INTERNAL';

export interface EtchErrorOptions {
  /** Machine-readable extra context, surfaced to the caller. */
  details?: Record<string, unknown>;
  /** A concrete next step for the caller (human or model). */
  hint?: string;
  /** The raw Apple Event code, when there was one. */
  aeCode?: number;
  cause?: unknown;
}

export class EtchError extends Error {
  readonly code: EtchErrorCode;
  readonly details: Record<string, unknown>;
  readonly hint: string | undefined;
  readonly aeCode: number | undefined;

  constructor(code: EtchErrorCode, message: string, options: EtchErrorOptions = {}) {
    super(message, options.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = 'EtchError';
    this.code = code;
    this.details = options.details ?? {};
    this.hint = options.hint;
    this.aeCode = options.aeCode;
  }

  toJSON(): Record<string, unknown> {
    return {
      error: this.code,
      message: this.message,
      ...(this.hint ? { hint: this.hint } : {}),
      ...(this.aeCode !== undefined ? { aeCode: this.aeCode } : {}),
      ...(Object.keys(this.details).length > 0 ? { details: this.details } : {}),
    };
  }
}

/**
 * Apple Event / osascript result codes we can classify.
 * Sourced from <MacErrors.h> and observed osascript behaviour on macOS 26.
 */
const AE_CODE_MAP: Record<number, { code: EtchErrorCode; hint: string }> = {
  [-1728]: {
    code: 'STALE_REF',
    hint: 'The element no longer exists at that address. Re-run the matching locate tool.',
  },
  [-1719]: {
    code: 'STALE_REF',
    hint: 'Index out of range. Re-run the matching locate tool to get current indices.',
  },
  [-1712]: {
    code: 'OSA_TIMEOUT',
    hint: 'The Apple Event timed out after 120s. Long operations must run through the AppleScript runner.',
  },
  [-600]: {
    code: 'APP_NOT_RUNNING',
    hint: 'Launch the app, or use etch_open_document / etch_new_document which launch it for you.',
  },
  [-609]: { code: 'APP_NOT_RUNNING', hint: 'The connection to the app was invalid. Relaunch it.' },
  [-1743]: {
    code: 'TCC_DENIED',
    hint: 'Grant automation access: System Settings > Privacy & Security > Automation. See docs/permissions-macos.md.',
  },
  [-10004]: {
    code: 'TCC_DENIED',
    hint: 'Apple Event privilege violation — usually a missing Automation permission, or the app is presenting a slideshow.',
  },
  [-1700]: {
    code: 'BAD_ARG',
    hint: 'Type coercion failed. File parameters need Path("/absolute/path") in JXA, not a bare string.',
  },
  [-1701]: { code: 'BAD_ARG', hint: 'A required parameter was missing from the Apple Event.' },
  [-1708]: {
    code: 'UNSUPPORTED',
    hint: 'The app does not handle that command. Check the capability table in the skill reference.',
  },
  [-2700]: { code: 'SCRIPT_ERROR', hint: 'The automation script raised an error.' },
  [-2753]: { code: 'SCRIPT_ERROR', hint: 'Undefined variable in the automation script.' },
  [-128]: { code: 'USER_CANCELLED', hint: 'A dialog was dismissed in the app.' },
  [-43]: { code: 'FS_ERROR', hint: 'File not found.' },
  [-54]: {
    code: 'FS_ERROR',
    hint: 'Permission denied writing that path. iWork apps are sandboxed — prefer ~/Documents or ~/Downloads.',
  },
};

/** Extract the trailing `(-NNNN)` Apple Event code from an osascript stderr line. */
export function parseAeCode(stderr: string): number | undefined {
  // osascript emits e.g. `execution error: Keynote a eu une erreur : ... (-1728)`
  const matches = [...stderr.matchAll(/\((-?\d{2,6})\)\s*$/gm)];
  const last = matches.at(-1);
  if (!last?.[1]) return undefined;
  const n = Number.parseInt(last[1], 10);
  return Number.isNaN(n) ? undefined : n;
}

/**
 * Turn an osascript failure into a classified EtchError.
 * Classification is based ONLY on the numeric code — never the message text,
 * which is localised.
 */
export function classifyOsaFailure(
  stderr: string,
  options: { scriptId: string; app?: string; exitCode?: number | null } = { scriptId: 'unknown' },
): EtchError {
  const aeCode = parseAeCode(stderr);
  const mapped = aeCode !== undefined ? AE_CODE_MAP[aeCode] : undefined;
  const trimmed = stderr.trim().split('\n').slice(-4).join('\n');

  return new EtchError(mapped?.code ?? 'SCRIPT_ERROR', trimmed || 'osascript failed with no output', {
    ...(mapped?.hint ? { hint: mapped.hint } : {}),
    ...(aeCode !== undefined ? { aeCode } : {}),
    details: {
      scriptId: options.scriptId,
      ...(options.app ? { app: options.app } : {}),
      ...(options.exitCode != null ? { exitCode: options.exitCode } : {}),
    },
  });
}

export function isEtchError(value: unknown): value is EtchError {
  return value instanceof EtchError;
}

/** Normalise anything thrown into an EtchError so adapters have one shape to render. */
export function toEtchError(value: unknown): EtchError {
  if (isEtchError(value)) return value;
  if (value instanceof Error) {
    return new EtchError('INTERNAL', value.message, { cause: value });
  }
  return new EtchError('INTERNAL', String(value));
}
