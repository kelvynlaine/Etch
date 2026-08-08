/**
 * Cross-app document operations.
 *
 * These are not "three tools each with the app baked in" — opening, saving,
 * closing and listing genuinely are one operation with the app as a parameter,
 * so modelling them that way keeps the tool count honest without weakening the
 * signal a model gets from a tool name.
 */

import { z } from 'zod';

import { EtchError } from '../../../errors.ts';
import { runJxa } from '../../../osa/runner.ts';
import { documentRef, parseRef } from '../../../ref/ref.ts';
import { defineOperation } from '../../../registry/registry.ts';
import { DEADLINES } from '../../../registry/types.ts';
import { ALL_APPS, APPS, AppIdSchema, PosixPathSchema, type AppId } from '../../../schema/common.ts';
import { enabledApps } from '../../../config.ts';

const DocumentSchema = z.object({
  ref: z.string().describe('Session ref for this document. Pass it to other tools.'),
  docId: z.string(),
  app: AppIdSchema,
  name: z.string().nullable(),
  path: z.string().nullable().describe('Absolute path, or null if the document has never been saved.'),
  modified: z.boolean().nullable().describe('True when there are unsaved changes.'),
});

/** Resolve `app` from either an explicit field or a ref. */
export function appFromInput(input: { app?: AppId; ref?: string; docRef?: string }): AppId {
  if (input.app) return input.app;
  const raw = input.docRef ?? input.ref;
  if (raw) return parseRef(raw).app;
  throw new EtchError('BAD_ARG', 'Pass either `app` or a document ref.');
}

export function docIdFromRef(raw: string): { app: AppId; docId: string } {
  const ref = parseRef(raw);
  return { app: ref.app, docId: ref.docId };
}

interface RawDoc {
  id: string;
  name: string | null;
  path: string | null;
  modified: boolean | null;
}

/* ------------------------------------------------- etch_list_documents ---- */

defineOperation({
  id: 'etch_list_documents',
  app: 'shared',
  family: 'locate',
  effect: 'read',
  title: 'List open documents',
  description:
    'List the documents currently open in Keynote, Pages and/or Numbers, with their session refs. Returns metadata only, never content. Start here when the user refers to a document you have no ref for.',
  lang: 'jxa',
  deadlineMs: DEADLINES.locate,
  lock: 'none',
  input: z.object({
    app: AppIdSchema.optional().describe('Restrict to one app. Omit to list all enabled apps.'),
  }),
  output: z.object({
    documents: z.array(DocumentSchema),
    notRunning: z.array(AppIdSchema).describe('Apps that are not running, hence have nothing open.'),
  }),
  async run(input, ctx) {
    const targets: AppId[] = input.app ? [input.app] : [...enabledApps()];
    const documents: z.infer<typeof DocumentSchema>[] = [];
    const notRunning: AppId[] = [];

    // Different apps are separate processes, so this is safe to parallelise.
    const results = await Promise.all(
      targets.map(async (app) => {
        try {
          const result = await runJxa<{ running: boolean; documents: RawDoc[] }>({
            scriptId: 'shared/list-documents',
            args: { bundleId: APPS[app].bundleId },
            deadlineMs: DEADLINES.locate,
            signal: ctx.signal,
            app: APPS[app].displayName,
          });
          return { app, ...result.value };
        } catch {
          // An unreachable app must not fail the whole listing.
          return { app, running: false, documents: [] as RawDoc[] };
        }
      }),
    );

    for (const result of results) {
      if (!result.running) {
        notRunning.push(result.app);
        continue;
      }
      for (const doc of result.documents) {
        documents.push({
          ref: documentRef(result.app, doc.id),
          docId: doc.id,
          app: result.app,
          name: doc.name,
          path: doc.path,
          modified: doc.modified,
        });
      }
    }

    return { documents, notRunning };
  },
});

/* ---------------------------------------------------- etch_list_themes ---- */

defineOperation({
  id: 'etch_list_themes',
  app: 'shared',
  family: 'locate',
  effect: 'read',
  title: 'List themes and templates',
  description:
    'List available Keynote themes or Pages/Numbers templates by index and exact name. Names are localised to the system language, so call this before creating a document rather than guessing an English name.',
  lang: 'jxa',
  deadlineMs: DEADLINES.locate,
  lock: 'input',
  input: z.object({
    app: AppIdSchema.describe('Which app to list for. Keynote has themes; Pages and Numbers have templates.'),
    filter: z.string().optional().describe('Case-insensitive substring filter on the name.'),
  }),
  output: z.object({
    app: AppIdSchema,
    kind: z.enum(['theme', 'template']),
    count: z.number(),
    items: z.array(z.object({ index: z.number(), name: z.string() })),
  }),
  async run(input, ctx) {
    const kind = input.app === 'keynote' ? ('theme' as const) : ('template' as const);
    const result = await runJxa<{ kind: string; count: number; items: Array<{ index: number; name: string }> }>({
      scriptId: 'shared/list-templates',
      args: { bundleId: APPS[input.app].bundleId, kind },
      deadlineMs: DEADLINES.locate,
      signal: ctx.signal,
      app: APPS[input.app].displayName,
    });

    const filter = input.filter?.toLowerCase();
    const items = filter
      ? result.value.items.filter((item) => item.name.toLowerCase().includes(filter))
      : result.value.items;

    return { app: input.app, kind, count: items.length, items };
  },
});

/* -------------------------------------------------- etch_open_document ---- */

defineOperation({
  id: 'etch_open_document',
  app: 'shared',
  family: 'mutate',
  effect: 'ui',
  title: 'Open a document',
  description:
    'Open an existing .key, .pages or .numbers file and return a session ref. Launches the app if needed. If the file is already open, returns the existing ref instead of opening a second copy.',
  lang: 'jxa',
  deadlineMs: DEADLINES.open,
  // The app may not be running yet; that is the point of this tool.
  requires: { appResponsive: false },
  lock: 'input',
  input: z.object({
    app: AppIdSchema.describe('Which app should open the file.'),
    path: PosixPathSchema.describe('Absolute path to the document. ~ is expanded.'),
  }),
  output: z.object({
    ref: z.string(),
    docId: z.string(),
    name: z.string().nullable(),
    path: z.string().nullable(),
    alreadyOpen: z.boolean(),
  }),
  async run(input, ctx) {
    await assertReadableDocument(input.path);

    const result = await runJxa<{ docId: string; name: string | null; path: string | null; alreadyOpen: boolean }>({
      scriptId: 'shared/open-document',
      args: { bundleId: APPS[input.app].bundleId, path: input.path },
      deadlineMs: DEADLINES.open,
      signal: ctx.signal,
      app: APPS[input.app].displayName,
    });

    return { ref: documentRef(input.app, result.value.docId), ...result.value };
  },
});

/* --------------------------------------------------- etch_new_document ---- */

defineOperation({
  id: 'etch_new_document',
  app: 'shared',
  family: 'mutate',
  effect: 'ui',
  title: 'Create a document',
  description:
    'Create a new presentation, document or spreadsheet from a theme/template and return a session ref. The document is untitled and unsaved — call etch_save_document with a path to put it on disk.',
  lang: 'jxa',
  deadlineMs: DEADLINES.open,
  requires: { appResponsive: false },
  lock: 'input',
  input: z.object({
    app: AppIdSchema,
    theme: z
      .string()
      .optional()
      .describe('Exact theme/template name from etch_list_themes. Localised — copy it verbatim.'),
    themeIndex: z.number().int().min(1).optional().describe('1-based index from etch_list_themes. Use when unsure of the name.'),
    width: z.number().int().min(1).optional().describe('Keynote only. Slide width in points: 1024 standard, 1920 wide.'),
    height: z.number().int().min(1).optional().describe('Keynote only. Slide height in points: 768 standard, 1080 wide.'),
  }),
  output: z.object({
    ref: z.string(),
    docId: z.string(),
    name: z.string().nullable(),
    path: z.string().nullable(),
    basedOn: z.string().nullable().describe('The theme or template actually applied.'),
  }),
  async run(input, ctx) {
    if (input.app !== 'keynote' && (input.width || input.height)) {
      throw new EtchError('UNSUPPORTED', 'width and height apply to Keynote only.', {
        hint: 'Pages and Numbers take their page size from the template, which AppleScript cannot change.',
      });
    }

    const result = await runJxa<{
      docId: string;
      name: string | null;
      path: string | null;
      basedOn: string | null;
    }>({
      scriptId: 'shared/new-document',
      args: {
        bundleId: APPS[input.app].bundleId,
        kind: input.app === 'keynote' ? 'theme' : 'template',
        templateName: input.theme,
        templateIndex: input.themeIndex,
        width: input.width,
        height: input.height,
      },
      deadlineMs: DEADLINES.open,
      signal: ctx.signal,
      app: APPS[input.app].displayName,
    });

    return { ref: documentRef(input.app, result.value.docId), ...result.value };
  },
});

/* -------------------------------------------------- etch_save_document ---- */

defineOperation({
  id: 'etch_save_document',
  app: 'shared',
  family: 'mutate',
  effect: 'fs',
  title: 'Save a document',
  description:
    'Save a document to disk. Pass `path` to name an untitled document — the only way to do it, since iWork has no "save as". On a document that already has a file, `path` writes a COPY and the open document keeps its original location; the result says which happened.',
  lang: 'jxa',
  deadlineMs: DEADLINES.open,
  lock: 'input',
  input: z.object({
    docRef: z.string().describe('Document ref from etch_list_documents, etch_open_document or etch_new_document.'),
    path: PosixPathSchema.optional().describe(
      'Absolute destination, required the first time an untitled document is saved. Include the extension (.key, .pages, .numbers).',
    ),
  }),
  output: z.object({
    ref: z.string(),
    docId: z.string(),
    name: z.string(),
    path: z.string().nullable().describe('Where the open document lives now.'),
    writtenTo: z.string().nullable().describe('Where bytes were actually written.'),
    outcome: z
      .enum(['saved', 'named', 'moved', 'copied'])
      .describe(
        '"named": an untitled document now lives at path. "saved": written in place. "copied": a copy was written to path but the open document still points at its original file — iWork will not relocate an already-saved document. "moved": it did relocate.',
      ),
    note: z.string().nullable(),
    previous: z.object({ path: z.string().nullable() }),
    modified: z.boolean(),
  }),
  async run(input, ctx) {
    const { app, docId } = docIdFromRef(input.docRef);
    if (input.path) await assertWritableParent(input.path);

    const result = await runJxa<{
      docId: string;
      name: string;
      path: string | null;
      writtenTo: string | null;
      outcome: 'saved' | 'named' | 'moved' | 'copied';
      previous: { path: string | null };
      modified: boolean;
    }>({
      scriptId: 'shared/save-document',
      args: { bundleId: APPS[app].bundleId, docId, path: input.path },
      deadlineMs: DEADLINES.open,
      signal: ctx.signal,
      app: APPS[app].displayName,
    });

    const v = result.value;
    const note =
      v.outcome === 'copied'
        ? `A copy was written to ${v.writtenTo}, but the open document still points at ${v.path}. iWork only relocates a document that has never been saved — and it autosaves untitled documents into iCloud after a short while, which is usually why this happens. Keep editing this ref and re-save, or close it and open the copy.`
        : null;

    return { ref: documentRef(app, v.docId), note, ...v };
  },
});

/* ------------------------------------------------- etch_close_document ---- */

defineOperation({
  id: 'etch_close_document',
  app: 'shared',
  family: 'mutate',
  effect: 'ui',
  title: 'Close a document',
  description:
    'Close a document, saving or discarding changes. You must choose — there is no "ask", because a save dialog would freeze every subsequent Apple Event. Closing invalidates every ref for that document.',
  lang: 'jxa',
  deadlineMs: DEADLINES.open,
  lock: 'input',
  input: z.object({
    docRef: z.string(),
    saving: z
      .enum(['yes', 'no'])
      .describe('"yes" saves before closing (fails if the document has no path yet); "no" discards unsaved changes.'),
  }),
  output: z.object({
    closed: z.boolean(),
    saved: z.boolean(),
    previous: z.object({
      docId: z.string(),
      name: z.string(),
      path: z.string().nullable(),
      wasModified: z.boolean(),
    }),
  }),
  async run(input, ctx) {
    const { app, docId } = docIdFromRef(input.docRef);
    const result = await runJxa<{
      closed: boolean;
      saved: boolean;
      previous: { docId: string; name: string; path: string | null; wasModified: boolean };
    }>({
      scriptId: 'shared/close-document',
      args: { bundleId: APPS[app].bundleId, docId, saving: input.saving },
      deadlineMs: DEADLINES.open,
      signal: ctx.signal,
      app: APPS[app].displayName,
    });
    return result.value;
  },
});

/* ------------------------------------------------------------ helpers ---- */

/**
 * iWork apps are sandboxed and Node is not, so we do the filesystem checks
 * here, where the errors are legible.
 */
async function assertReadableDocument(path: string): Promise<void> {
  const { stat } = await import('node:fs/promises');
  const { basename, dirname, join } = await import('node:path');

  try {
    await stat(path);
    return;
  } catch {
    /* fall through to the diagnosis below */
  }

  // An iCloud file that has not been downloaded exists only as a placeholder.
  const placeholder = join(dirname(path), `.${basename(path)}.icloud`);
  try {
    await stat(placeholder);
    throw new EtchError('FS_ERROR', `${path} is in iCloud Drive but has not been downloaded to this Mac.`, {
      hint: 'Open the file once in Finder to download it, then retry.',
      details: { placeholder },
    });
  } catch (error) {
    if (error instanceof EtchError) throw error;
  }

  throw new EtchError('FS_ERROR', `No such file: ${path}`, {
    hint: 'Pass an absolute path. Check the extension matches the app (.key, .pages, .numbers).',
  });
}

async function assertWritableParent(path: string): Promise<void> {
  const { mkdir } = await import('node:fs/promises');
  const { dirname } = await import('node:path');
  try {
    await mkdir(dirname(path), { recursive: true });
  } catch (cause) {
    throw new EtchError('FS_ERROR', `Cannot create the destination directory for ${path}.`, { cause });
  }
}

export { assertWritableParent, assertReadableDocument };
export const SHARED_APPS = ALL_APPS;
