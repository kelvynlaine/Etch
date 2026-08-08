/**
 * Authentication and browser-origin defence for the local HTTP API.
 *
 * Binding to 127.0.0.1 keeps other machines out. It does NOT keep the browser
 * out: any web page the user visits can `fetch('http://127.0.0.1:7777/…')`.
 * Since Etch edits the user's documents, that matters. Four layers:
 *
 *   1. A bearer key. Requiring an `Authorization` header means a cross-origin
 *      request must be preflighted.
 *   2. No CORS headers, ever, and OPTIONS is rejected — so that preflight never
 *      succeeds. This is the primary defence.
 *   3. Any request carrying `Origin`, or `Sec-Fetch-Site: cross-site`, is
 *      refused. Legitimate CLI and agent clients send neither.
 *   4. The Host header must name loopback, which defeats DNS rebinding.
 */

import { createHash, timingSafeEqual } from 'node:crypto';

import type { Context, MiddlewareHandler } from 'hono';

/**
 * Compare via fixed-length digests.
 *
 * `timingSafeEqual` throws when the two buffers differ in length, which would
 * turn a wrong-length key into a 500 — both a crash and a length oracle.
 * Hashing first makes every comparison 32 bytes.
 */
export function secretsMatch(provided: string, expected: string): boolean {
  const a = createHash('sha256').update(provided, 'utf8').digest();
  const b = createHash('sha256').update(expected, 'utf8').digest();
  return timingSafeEqual(a, b);
}

function deny(c: Context, status: 401 | 403, code: string, message: string, hint?: string): Response {
  return c.json({ ok: false, error: code, message, ...(hint ? { hint } : {}) }, status);
}

export interface GuardOptions {
  apiKey: string;
  /** Host:port values considered legitimate. */
  allowedHosts: readonly string[];
}

/** Layers 2-4: reject anything that smells like it came from a web page. */
export function browserGuard(options: GuardOptions): MiddlewareHandler {
  return async (c, next) => {
    if (c.req.method === 'OPTIONS') {
      return deny(
        c,
        403,
        'CORS_DISABLED',
        'This API does not serve cross-origin requests.',
        'Call it from a local process (curl, a script, an agent runtime), not from a web page.',
      );
    }

    if (c.req.header('origin')) {
      return deny(c, 403, 'CORS_DISABLED', 'Requests carrying an Origin header are refused.');
    }

    const fetchSite = c.req.header('sec-fetch-site');
    if (fetchSite && fetchSite !== 'none' && fetchSite !== 'same-origin') {
      return deny(c, 403, 'CORS_DISABLED', `Refused a ${fetchSite} request.`);
    }

    const host = (c.req.header('host') ?? '').toLowerCase();
    if (!options.allowedHosts.includes(host)) {
      return deny(
        c,
        403,
        'BAD_HOST',
        `Unexpected Host header ${JSON.stringify(host)}.`,
        `Address the server as one of: ${options.allowedHosts.join(', ')}.`,
      );
    }

    await next();
  };
}

/** Layer 1: the bearer key. */
export function requireApiKey(options: GuardOptions): MiddlewareHandler {
  return async (c, next) => {
    const header = c.req.header('authorization') ?? '';
    const match = /^Bearer\s+(.+)$/i.exec(header.trim());

    if (!match?.[1]) {
      return deny(
        c,
        401,
        'UNAUTHORIZED',
        'Missing bearer token.',
        'Send `Authorization: Bearer $ETCH_API_KEY`. Find the key with `etch doctor --show-key`.',
      );
    }

    if (!secretsMatch(match[1], options.apiKey)) {
      return deny(c, 401, 'UNAUTHORIZED', 'Invalid API key.');
    }

    await next();
  };
}
