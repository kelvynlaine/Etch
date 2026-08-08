/**
 * Shared value types and Zod schemas.
 *
 * Every quirk of the iWork Apple Event interface that an operation author should
 * never have to think about lives here: 16-bit colours, Path() coercion, absolute
 * POSIX paths, A1 ranges.
 */

import { z } from 'zod';

export const ALL_APPS = ['keynote', 'pages', 'numbers'] as const;
export type AppId = (typeof ALL_APPS)[number];

export const AppIdSchema = z.enum(ALL_APPS);

export interface AppInfo {
  readonly id: AppId;
  readonly bundleId: string;
  readonly displayName: string;
  readonly appPath: string;
  /** The document-shaped noun this app uses, for error messages. */
  readonly documentNoun: string;
}

export const APPS: Readonly<Record<AppId, AppInfo>> = {
  keynote: {
    id: 'keynote',
    bundleId: 'com.apple.iWork.Keynote',
    displayName: 'Keynote',
    appPath: '/Applications/Keynote.app',
    documentNoun: 'presentation',
  },
  pages: {
    id: 'pages',
    bundleId: 'com.apple.iWork.Pages',
    displayName: 'Pages',
    appPath: '/Applications/Pages.app',
    documentNoun: 'document',
  },
  numbers: {
    id: 'numbers',
    bundleId: 'com.apple.iWork.Numbers',
    displayName: 'Numbers',
    appPath: '/Applications/Numbers.app',
    documentNoun: 'spreadsheet',
  },
};

/* ------------------------------------------------------------------ paths */

/**
 * An absolute POSIX path. `~` is expanded.
 *
 * iWork apps are sandboxed, so relative paths and symlink-laden paths are a
 * reliable source of confusing denials. We normalise here, once.
 */
export const PosixPathSchema = z
  .string()
  .min(1)
  .transform((value, ctx) => {
    let path = value.trim();
    if (path.startsWith('~/') || path === '~') {
      const home = process.env.HOME ?? '';
      if (!home) {
        ctx.addIssue({ code: 'custom', message: 'Cannot expand ~ : HOME is not set.' });
        return z.NEVER;
      }
      path = path === '~' ? home : `${home}/${path.slice(2)}`;
    }
    if (!path.startsWith('/')) {
      ctx.addIssue({
        code: 'custom',
        message: `Path must be absolute (got ${JSON.stringify(value)}). iWork apps are sandboxed and cannot resolve relative paths.`,
      });
      return z.NEVER;
    }
    return path.replace(/\/{2,}/g, '/').replace(/\/$/, '') || '/';
  });

/* ----------------------------------------------------------------- colours */

/**
 * iWork colours are 16-bit RGB lists — `{0, 0, 65535}`, not hex.
 * We accept `#RGB`, `#RRGGBB` and `[r,g,b]` in 0-255, and always hand the app
 * a 16-bit triple.
 */
export type Rgb16 = [number, number, number];

export const ColorSchema = z
  .union([
    z.string().regex(/^#?([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/, 'Expected a hex colour like #1a73e8'),
    z.tuple([z.number().int().min(0).max(255), z.number().int().min(0).max(255), z.number().int().min(0).max(255)]),
  ])
  .transform((value): Rgb16 => {
    if (Array.isArray(value)) {
      return value.map((c) => Math.round((c / 255) * 65535)) as Rgb16;
    }
    let hex = value.replace(/^#/, '');
    if (hex.length === 3) {
      hex = hex
        .split('')
        .map((c) => c + c)
        .join('');
    }
    const n = Number.parseInt(hex, 16);
    // eslint-disable-next-line no-bitwise
    const rgb8: Rgb16 = [(n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff];
    return rgb8.map((c) => Math.round((c / 255) * 65535)) as Rgb16;
  })
  .describe('Colour as hex (#1a73e8) or [r,g,b] 0-255. Converted to iWork 16-bit RGB internally.');

/** Inverse of ColorSchema, for reporting colours back to the caller. */
export function rgb16ToHex(rgb: readonly number[]): string | null {
  if (rgb.length < 3) return null;
  const to8 = (c: number) => Math.round((Math.max(0, Math.min(65535, c)) / 65535) * 255);
  const [r, g, b] = [to8(rgb[0] ?? 0), to8(rgb[1] ?? 0), to8(rgb[2] ?? 0)];
  return `#${[r, g, b].map((c) => c.toString(16).padStart(2, '0')).join('')}`;
}

/* ------------------------------------------------------------------- text */

/** Shared inline text styling. iWork exposes ONLY these three attributes on rich text. */
export const TextStyleSchema = z.object({
  fontName: z.string().min(1).optional().describe('PostScript or display font name, e.g. "Helvetica Neue Bold".'),
  fontSize: z.number().positive().max(1000).optional().describe('Point size.'),
  color: ColorSchema.optional().describe('Text colour.'),
});
export type TextStyle = z.infer<typeof TextStyleSchema>;

/**
 * Cell styling, shared by Pages tables and Numbers.
 *
 * Applies identically to one cell and to a whole range — iWork exposes the same
 * properties on both. `fontName` wants a PostScript name in Numbers
 * ("HelveticaNeue-Bold"); a display name with spaces is rejected outright.
 */
export const CellStyleSchema = z.object({
  fontName: z.string().min(1).optional().describe('PostScript font name, e.g. "HelveticaNeue-Bold". Spaces are rejected by Numbers.'),
  fontSize: z.number().positive().max(1000).optional(),
  textColor: ColorSchema.optional(),
  backgroundColor: ColorSchema.optional(),
  alignment: z
    .enum(['left', 'center', 'right', 'justify', 'auto'])
    .optional()
    .describe('Horizontal alignment. "auto" lets iWork decide by content type.'),
  verticalAlignment: z.enum(['top', 'middle', 'bottom']).optional(),
  textWrap: z.boolean().optional(),
  format: z
    .enum([
      'automatic',
      'checkbox',
      'currency',
      'date and time',
      'fraction',
      'number',
      'percent',
      'popup menu',
      'scientific',
      'slider',
      'stepper',
      'text',
      'duration',
      'rating',
      'numeral system',
    ])
    .optional()
    .describe('Cell format. Names are the iWork English terms regardless of system language.'),
});
export type CellStyle = z.infer<typeof CellStyleSchema>;

/** Colours come back from Numbers as 0-1 floats; the preamble normalises to 16-bit. */
export const CellStyleOutSchema = z.object({
  fontName: z.string().optional(),
  fontSize: z.number().optional(),
  textColor: z.string().nullable().optional(),
  backgroundColor: z.string().nullable().optional(),
  alignment: z.string().optional(),
  verticalAlignment: z.string().optional(),
  textWrap: z.boolean().optional(),
  format: z.string().optional(),
});

export function cellStyleOut(raw: Record<string, unknown> | null | undefined): z.infer<typeof CellStyleOutSchema> {
  if (!raw) return {};
  const out: Record<string, unknown> = { ...raw };
  for (const key of ['textColor', 'backgroundColor'] as const) {
    const value = raw[key];
    out[key] = Array.isArray(value) ? rgb16ToHex(value as number[]) : null;
  }
  return out as z.infer<typeof CellStyleOutSchema>;
}

/* ----------------------------------------------------------------- ranges */

const A1_CELL = /^\$?[A-Za-z]{1,3}\$?\d{1,7}$/;

export const CellAddressSchema = z
  .string()
  .regex(A1_CELL, 'Expected an A1-style cell address like B4.')
  .transform((s) => s.replace(/\$/g, '').toUpperCase());

export const RangeAddressSchema = z
  .string()
  .regex(
    new RegExp(`^${A1_CELL.source.slice(1, -1)}:${A1_CELL.source.slice(1, -1)}$`),
    'Expected an A1-style range like A1:C3.',
  )
  .transform((s) => s.replace(/\$/g, '').toUpperCase());

/* ---------------------------------------------------------------- pagination */

/** Every locate tool is bounded. There is no "read the whole document" anywhere in Etch. */
export const PaginationSchema = z.object({
  offset: z.number().int().min(0).default(0).describe('0-based index of the first item to return.'),
  limit: z.number().int().min(1).max(200).default(20).describe('Maximum items to return. Hard cap 200.'),
});
