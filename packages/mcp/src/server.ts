#!/usr/bin/env node
/**
 * Etch MCP server (stdio) — for Claude Desktop.
 *
 * A thin adapter: it loops over the operation registry and registers each entry
 * as an MCP tool. It contains no knowledge of Keynote, Pages or Numbers, and no
 * business logic of any kind. Adding an operation to the registry makes it
 * appear here automatically.
 *
 * SDK note: this is v1 of @modelcontextprotocol/sdk, whose registerTool takes a
 * RAW SHAPE for inputSchema rather than a ZodObject. Operations are defined
 * with `z.object({...})` (the v2 form) and we pass `.shape` here — so migrating
 * to v2 later means deleting one `.shape`, not rewriting the operations.
 */

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import type { ZodObject, ZodRawShape } from 'zod';

import {
  annotationsFor,
  enabledApps,
  executeOperation,
  listOperations,
  setLogSurface,
  toEtchError,
} from '@etch/core';

const VERSION = '0.1.0';

/**
 * stdout is the JSON-RPC channel — the host parses every line of it as a
 * protocol message. Anything we want to say goes to stderr, which Claude
 * Desktop captures in ~/Library/Logs/Claude/mcp-server-etch.log.
 */
function log(message: string): void {
  process.stderr.write(`[etch] ${message}\n`);
}

function main(): void {
  setLogSurface('mcp');

  const server = new McpServer({ name: 'etch', version: VERSION });
  const operations = listOperations();

  for (const op of operations) {
    server.registerTool(
      op.id,
      {
        title: op.title,
        description: op.description,
        inputSchema: (op.input as ZodObject<ZodRawShape>).shape,
        annotations: annotationsFor(op),
      },
      async (args: unknown, extra: { signal?: AbortSignal }) => {
        try {
          const result = await executeOperation(op.id, args, {
            signal: extra?.signal,
            log: (message) => log(`${op.id}: ${message}`),
          });
          return {
            content: [{ type: 'text' as const, text: JSON.stringify(result.value, null, 2) }],
          };
        } catch (error) {
          // A tool-execution error, not a protocol error: the model should see
          // it and be able to recover, so the hint matters more than the code.
          const etchError = toEtchError(error);
          return {
            isError: true,
            content: [{ type: 'text' as const, text: JSON.stringify(etchError.toJSON(), null, 2) }],
          };
        }
      },
    );
  }

  log(`registered ${operations.length} tools for: ${enabledApps().join(', ')}`);

  const transport = new StdioServerTransport();
  server.connect(transport).catch((error: unknown) => {
    log(`failed to start: ${String(error)}`);
    process.exit(1);
  });
}

try {
  main();
} catch (error) {
  // Startup failures land in the Claude Desktop log, where a stack trace helps
  // nobody: the only realistic cause is a bad ETCH_APPS, which comes from a
  // text field in the extension's settings pane. Say what is wrong and how to
  // fix it, on one line, and keep the stack behind ETCH_DEBUG.
  const etchError = toEtchError(error);
  log(`failed to start: ${etchError.message}`);
  if (etchError.hint) log(etchError.hint);
  if (process.env.ETCH_DEBUG === '1' && error instanceof Error) log(error.stack ?? '');
  process.exit(1);
}
