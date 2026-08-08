/**
 * etch_export_document — the only path to another file format.
 *
 * `save as` is dead in iWork: each app's saveable-file-format enumeration has
 * exactly one value (its own). Everything else — PDF, Word, Excel, PowerPoint,
 * EPUB, CSV, RTF, movies, slide images — goes through `export`.
 *
 * Runs on the AppleScript runner so it can sit inside `with timeout of N
 * seconds`. A 1080p Keynote movie takes minutes; under JXA it would hit the
 * 120s Apple Event ceiling and report failure while the app finished the export
 * anyway.
 */

import { statSync } from 'node:fs';

import { z } from 'zod';

import { EtchError } from '../../../errors.ts';
import { runAppleScript } from '../../../osa/runner.ts';
import { defineOperation } from '../../../registry/registry.ts';
import { DEADLINES } from '../../../registry/types.ts';
import { APPS, PosixPathSchema, type AppId } from '../../../schema/common.ts';
import { assertWritableParent, docIdFromRef } from './documents.ts';

/** Export formats per app, exactly as the sdef spells them. */
const FORMATS = {
  keynote: ['PDF', 'Microsoft PowerPoint', 'QuickTime movie', 'slide images', 'HTML', 'Keynote 09'],
  pages: ['PDF', 'Microsoft Word', 'EPUB', 'unformatted text', 'formatted text', 'Pages 09'],
  numbers: ['PDF', 'Microsoft Excel', 'CSV', 'Numbers 09'],
} as const satisfies Record<AppId, readonly string[]>;

const ALL_FORMATS = [...new Set(Object.values(FORMATS).flat())] as [string, ...string[]];

/** Conventional extension per format, used to sanity-check the destination. */
const EXTENSIONS: Record<string, string | null> = {
  PDF: '.pdf',
  'Microsoft PowerPoint': '.pptx',
  'Microsoft Word': '.docx',
  'Microsoft Excel': '.xlsx',
  CSV: '.csv',
  EPUB: '.epub',
  'unformatted text': '.txt',
  'formatted text': '.rtf',
  'Keynote 09': '.key',
  'Pages 09': '.pages',
  'Numbers 09': '.numbers',
  'QuickTime movie': '.m4v',
  // These two produce a folder, not a file.
  'slide images': null,
  HTML: null,
};

const OptionsSchema = z
  .object({
    imageQuality: z
      .enum(['Good', 'Better', 'Best'])
      .optional()
      .describe('PDF raster quality. Default Best.'),
    exportStyle: z
      .enum(['IndividualSlides', 'SlideWithNotes', 'Handouts'])
      .optional()
      .describe('Keynote PDF layout. Default IndividualSlides.'),
    skippedSlides: z.boolean().optional().describe('Keynote: include slides marked skipped. Default false.'),
    allStages: z.boolean().optional().describe('Keynote: render each build stage as its own page/frame.'),
    borders: z.boolean().optional().describe('Keynote PDF: draw a border around each slide.'),
    slideNumbers: z.boolean().optional().describe('Keynote PDF: print slide numbers.'),
    movieFormat: z
      .enum(['format360p', 'format540p', 'format720p', 'format1080p', 'format2160p', 'native size'])
      .optional()
      .describe('Keynote QuickTime movie resolution. Default format1080p.'),
    imageFormat: z.enum(['JPEG', 'PNG', 'TIFF']).optional().describe('Keynote slide images format. Default PNG.'),
    includeComments: z.boolean().optional().describe('Pages/Numbers: include comments in the PDF.'),
    includeAnnotations: z.boolean().optional().describe('Pages only: include smart annotations.'),
  })
  .default({});

/** Flatten options into the `k=v;k=v` string the AppleScript side parses. */
function encodeOptions(options: z.infer<typeof OptionsSchema>): string {
  return Object.entries(options)
    .filter(([, value]) => value !== undefined)
    .map(([key, value]) => `${key}=${String(value)}`)
    .join(';');
}

defineOperation({
  id: 'etch_export_document',
  app: 'shared',
  family: 'mutate',
  effect: 'fs',
  title: 'Export to another format',
  description:
    'Export a document to PDF, Office format, EPUB, CSV, RTF, a movie or slide images. This is the only way to convert an iWork document — "save as" does not exist. The source document is not modified.',
  lang: 'applescript',
  // Ceiling for the whole call; the per-format budget below is what actually applies.
  deadlineMs: DEADLINES.exportMovie,
  lock: 'input',
  input: z.object({
    docRef: z.string().describe('Document ref from etch_list_documents or etch_open_document.'),
    to: PosixPathSchema.describe(
      'Absolute destination path. Parent directories are created for you. For "slide images" and "HTML" this is a folder.',
    ),
    format: z.enum(ALL_FORMATS).describe('Target format. Which values are valid depends on the source app.'),
    options: OptionsSchema.describe('Format-specific options. Ignored keys are harmless.'),
    overwrite: z
      .boolean()
      .default(false)
      .describe('Allow replacing an existing file at the destination. Default false.'),
  }),
  output: z.object({
    ok: z.literal(true),
    path: z.string(),
    format: z.string(),
    bytes: z.number().nullable().describe('Size of the produced file, or null when the format produces a folder.'),
    durationMs: z.number(),
  }),
  async run(input, ctx) {
    const { app, docId } = docIdFromRef(input.docRef);

    const allowed = FORMATS[app] as readonly string[];
    if (!allowed.includes(input.format)) {
      throw new EtchError('UNSUPPORTED', `${APPS[app].displayName} cannot export as "${input.format}".`, {
        hint: `Supported formats for ${APPS[app].displayName}: ${allowed.join(', ')}.`,
      });
    }

    const expectedExt = EXTENSIONS[input.format];
    if (expectedExt && !input.to.toLowerCase().endsWith(expectedExt)) {
      throw new EtchError('BAD_ARG', `A ${input.format} export should be written to a ${expectedExt} path.`, {
        hint: `Change \`to\` to end in ${expectedExt}.`,
        details: { to: input.to },
      });
    }

    if (!input.overwrite && exists(input.to)) {
      throw new EtchError('FS_ERROR', `${input.to} already exists.`, {
        hint: 'Pass overwrite:true, or choose a different destination.',
      });
    }

    await assertWritableParent(input.to);

    // A movie render is in a different league from a PDF; budget accordingly.
    const deadlineMs = input.format === 'QuickTime movie' ? DEADLINES.exportMovie : DEADLINES.exportDocument;
    const timeoutSeconds = Math.max(60, Math.floor(deadlineMs / 1000) - 10);

    if (input.format === 'QuickTime movie') {
      ctx.log('Movie export started. This renders in real time and can take several minutes.');
    }

    const started = Date.now();
    await runAppleScript({
      scriptId: 'shared/export',
      positional: [
        APPS[app].displayName,
        docId,
        input.to,
        input.format,
        String(timeoutSeconds),
        encodeOptions(input.options),
      ],
      deadlineMs,
      signal: ctx.signal,
      app: APPS[app].displayName,
    });

    return {
      ok: true as const,
      path: input.to,
      format: input.format,
      bytes: sizeOf(input.to),
      durationMs: Date.now() - started,
    };
  },
});

function exists(path: string): boolean {
  try {
    statSync(path);
    return true;
  } catch {
    return false;
  }
}

function sizeOf(path: string): number | null {
  try {
    const stats = statSync(path);
    return stats.isFile() ? stats.size : null;
  } catch {
    return null;
  }
}
