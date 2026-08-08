/**
 * Renders the per-app capability reference that the Claude Code skills link to.
 *
 * This is generated rather than hand-written on purpose. A hand-maintained
 * reference.md describes tools that no longer exist within about a week, and a
 * skill that lies about its own capabilities is worse than no skill.
 */

import { APPS, describeOperation, type AnyOperation, type AppId, type JsonSchema } from '@etch/core';

const APP_TITLES: Record<AppId, string> = {
  keynote: 'Keynote',
  pages: 'Pages',
  numbers: 'Numbers',
};

/** Flatten a JSON Schema object into one row per top-level field. */
function fields(schema: JsonSchema): Array<{ name: string; type: string; required: boolean; doc: string }> {
  const properties = (schema.properties ?? {}) as Record<string, JsonSchema>;
  const required = new Set((schema.required ?? []) as string[]);

  return Object.entries(properties).map(([name, value]) => ({
    name,
    type: typeName(value),
    required: required.has(name),
    doc: String(value.description ?? '').replace(/\s+/g, ' ').trim(),
  }));
}

function typeName(schema: JsonSchema): string {
  if (Array.isArray(schema.enum)) {
    const values = schema.enum as unknown[];
    const shown = values.slice(0, 6).map((v) => `\`${String(v)}\``);
    return shown.join(' | ') + (values.length > 6 ? ' | …' : '');
  }
  if (schema.anyOf || schema.oneOf) {
    const branches = (schema.anyOf ?? schema.oneOf) as JsonSchema[];
    return branches.map(typeName).join(' | ');
  }
  if (schema.type === 'array') {
    return `${typeName((schema.items ?? {}) as JsonSchema)}[]`;
  }
  if (typeof schema.type === 'string') return schema.type;
  return 'any';
}

function escapeCell(text: string): string {
  return text.replace(/\|/g, '\\|');
}

function renderOperation(op: AnyOperation): string {
  const descriptor = describeOperation(op);
  const lines: string[] = [];

  lines.push(`### \`${op.id}\``);
  lines.push('');
  lines.push(`${op.description}`);
  lines.push('');
  lines.push(
    `*${op.family === 'locate' ? 'Locate' : 'Mutate'} · ${op.effect === 'read' ? 'read-only' : op.effect === 'fs' ? 'writes a file' : op.effect === 'ui' ? 'changes app state' : 'modifies the document'} · timeout ${Math.round(op.deadlineMs / 1000)}s*`,
  );
  lines.push('');

  const inputFields = fields(descriptor.input);
  if (inputFields.length > 0) {
    lines.push('| Parameter | Type | Required | Description |');
    lines.push('| --- | --- | --- | --- |');
    for (const field of inputFields) {
      lines.push(
        `| \`${field.name}\` | ${escapeCell(field.type)} | ${field.required ? 'yes' : 'no'} | ${escapeCell(field.doc)} |`,
      );
    }
  } else {
    lines.push('Takes no parameters.');
  }
  lines.push('');

  const outputFields = fields(descriptor.output);
  if (outputFields.length > 0) {
    lines.push('Returns: ' + outputFields.map((f) => `\`${f.name}\``).join(', ') + '.');
    lines.push('');
  }

  return lines.join('\n');
}

export function renderReference(ops: AnyOperation[], app?: AppId): string {
  const title = app ? `${APP_TITLES[app]} capability reference` : 'Etch capability reference';
  const shared = ops.filter((op) => op.app === 'shared');
  const specific = ops.filter((op) => op.app !== 'shared');

  const out: string[] = [];
  out.push(`# ${title}`);
  out.push('');
  out.push(
    '<!-- GENERATED FILE — do not edit by hand. Regenerate with `npm run gen:docs`. -->',
  );
  out.push('');

  if (app) {
    out.push(
      `Every operation is invoked the same way:\n\n\`\`\`bash\netch run <operation> --json '{"...": "..."}'\n\`\`\`\n`,
    );
    out.push(
      `stdout is a JSON envelope \`{ ok, op, durationMs, result }\`. On failure the process exits non-zero and stderr carries \`{ ok: false, error, message, hint }\`. Exit code 3 means the condition is transient (app busy or behind a modal dialog) and retrying may work.`,
    );
    out.push('');
  }

  out.push('## Contents');
  out.push('');
  if (specific.length > 0) {
    out.push(`- [${app ? APP_TITLES[app] : 'App'} operations](#${app ?? 'app'}-operations)`);
    for (const op of specific) out.push(`  - [\`${op.id}\`](#${op.id.replace(/_/g, '')})`);
  }
  if (shared.length > 0) {
    out.push('- [Document operations](#document-operations)');
    for (const op of shared) out.push(`  - [\`${op.id}\`](#${op.id.replace(/_/g, '')})`);
  }
  out.push('');

  if (specific.length > 0) {
    out.push(`## ${app ? APP_TITLES[app] : 'App'} operations`);
    out.push('');
    const locate = specific.filter((op) => op.family === 'locate');
    const mutate = specific.filter((op) => op.family === 'mutate');
    if (locate.length > 0) {
      out.push('Locate first — these return exact addresses without dumping document content.');
      out.push('');
      for (const op of locate) out.push(renderOperation(op));
    }
    if (mutate.length > 0) {
      out.push('Then mutate — each of these acts only on a ref a locate tool produced.');
      out.push('');
      for (const op of mutate) out.push(renderOperation(op));
    }
  }

  if (shared.length > 0) {
    out.push('## Document operations');
    out.push('');
    out.push('These take an `app` parameter or a ref, and work the same across all three apps.');
    out.push('');
    for (const op of shared) out.push(renderOperation(op));
  }

  return `${out.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd()}\n`;
}
