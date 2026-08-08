# Numbers capability reference

<!-- GENERATED FILE — do not edit by hand. Regenerate with `npm run gen:docs`. -->

Every operation is invoked the same way:

```bash
etch run <operation> --json '{"...": "..."}'
```

stdout is a JSON envelope `{ ok, op, durationMs, result }`. On failure the process exits non-zero and stderr carries `{ ok: false, error, message, hint }`. Exit code 3 means the condition is transient (app busy or behind a modal dialog) and retrying may work.

## Contents

- [Numbers operations](#numbers-operations)
  - [`numbers_find_cells`](#numbersfindcells)
  - [`numbers_format_range`](#numbersformatrange)
  - [`numbers_range_ops`](#numbersrangeops)
  - [`numbers_read_range`](#numbersreadrange)
  - [`numbers_table_structure`](#numberstablestructure)
  - [`numbers_workbook_map`](#numbersworkbookmap)
  - [`numbers_write_cells`](#numberswritecells)
- [Document operations](#document-operations)
  - [`etch_close_document`](#etchclosedocument)
  - [`etch_export_document`](#etchexportdocument)
  - [`etch_list_documents`](#etchlistdocuments)
  - [`etch_list_themes`](#etchlistthemes)
  - [`etch_new_document`](#etchnewdocument)
  - [`etch_open_document`](#etchopendocument)
  - [`etch_save_document`](#etchsavedocument)

## Numbers operations

Locate first — these return exact addresses without dumping document content.

### `numbers_find_cells`

Search a workbook for cells whose value, displayed text or formula matches a string or regex, and return their addresses. Note that formulas are stored in the system language, so on a French system search for SOMME rather than SUM.

*Locate · read-only · timeout 8s*

| Parameter | Type | Required | Description |
| --- | --- | --- | --- |
| `docRef` | string | yes | Document ref from etch_list_documents, etch_open_document or etch_new_document. |
| `query` | string | yes |  |
| `regex` | boolean | no |  |
| `exact` | boolean | no | Require the whole cell to equal the query rather than contain it. |
| `caseSensitive` | boolean | no |  |
| `searchFormulas` | boolean | no | Also match against each cell's formula. |
| `sheetIndex` | integer | no | Restrict to one sheet. |
| `tableName` | string | no | Restrict to tables with this exact name. |
| `limit` | integer | no |  |

Returns: `docRef`, `sheetCount`, `scannedTables`, `scannedCells`, `matchCount`, `truncated`, `matches`.

### `numbers_read_range`

Read one cell or an A1 range from a table: raw value, displayed text and formula for each. Refuses ranges larger than maxCells rather than dumping a table, and refuses addresses outside the table with its real bounds.

*Locate · read-only · timeout 10s*

| Parameter | Type | Required | Description |
| --- | --- | --- | --- |
| `tableRef` | string | yes | Table ref from numbers_workbook_map. A bare document ref means the first table of the first sheet. |
| `address` | string | yes | An A1 cell ("B4") or range ("A1:C3"). Case-insensitive. |
| `includeStyle` | boolean | no | Also return the range's font, colours and format. |
| `maxCells` | integer | no | Refuse the read rather than return more cells than this. |

Returns: `tableRef`, `rangeRef`, `sheetIndex`, `sheetName`, `tableIndex`, `tableName`, `refHealed`, `address`, `rowCount`, `columnCount`, `cellCount`, `cells`, `style`.

### `numbers_workbook_map`

List the sheets and tables of a document with their refs, dimensions and header/footer bands — no cell values. Start here: every other Numbers tool addresses a table this returns.

*Locate · read-only · timeout 8s*

| Parameter | Type | Required | Description |
| --- | --- | --- | --- |
| `docRef` | string | yes | Document ref from etch_list_documents, etch_open_document or etch_new_document. |
| `offset` | integer | no | 0-based index of the first sheet. |
| `limit` | integer | no | How many sheets to return. |

Returns: `docRef`, `name`, `path`, `modified`, `sheetCount`, `offset`, `returned`, `hasMore`, `sheets`.

Then mutate — each of these acts only on a ref a locate tool produced.

### `numbers_format_range`

Set font, size, text and background colour, alignment, wrapping or cell format on one cell or an A1 range, without touching any value. Numbers wants a PostScript font name ("HelveticaNeue-Bold"); a display name with spaces is refused with an error that says so.

*Mutate · modifies the document · timeout 15s*

| Parameter | Type | Required | Description |
| --- | --- | --- | --- |
| `tableRef` | string | yes | Table ref from numbers_workbook_map or numbers_find_cells, e.g. numbers://<id>/sheet/1:Feuille%201/table/1:Tableau%201. |
| `address` | string | yes | An A1 cell or range. |
| `style` | object | yes |  |
| `force` | boolean | no | Proceed even though the document has unsaved changes of its own. Only ever needed once per document — Etch stops asking after its first edit. |

Returns: `tableRef`, `rangeRef`, `sheetIndex`, `sheetName`, `tableIndex`, `tableName`, `refHealed`, `address`, `cellCount`, `applied`, `previous`, `current`.

### `numbers_range_ops`

Commands that act on a whole table or range: sort rows by a column, clear a range, merge or unmerge cells, transpose a table. Numbers sorts by exactly one column — it has no multi-key sort. Sorting and transposing move data, so every address you were holding becomes stale; the result says so.

*Mutate · modifies the document · timeout 15s*

| Parameter | Type | Required | Description |
| --- | --- | --- | --- |
| `tableRef` | string | yes | Table ref from numbers_workbook_map or numbers_find_cells, e.g. numbers://<id>/sheet/1:Feuille%201/table/1:Tableau%201. |
| `action` | `sort` \| `clear` \| `merge` \| `unmerge` \| `transpose` | yes |  |
| `address` | string | no | The range for clear, merge and unmerge. Not used by sort or transpose. |
| `column` | string | no | Sort key as a column letter, e.g. "C". |
| `columnIndex` | integer | no | Sort key as a 1-based column number, as an alternative. |
| `direction` | `ascending` \| `descending` | no |  |
| `inRows` | string | no | Limit a sort to these rows, as a range like A2:D20. Omit to sort the whole table. |
| `force` | boolean | no | Proceed even though the document has unsaved changes of its own. Only ever needed once per document — Etch stops asking after its first edit. |

Returns: `tableRef`, `action`, `sheetIndex`, `sheetName`, `tableIndex`, `tableName`, `refHealed`, `address`, `rowCount`, `columnCount`, `sortedBy`, `previous`, `cells`, `note`.

### `numbers_table_structure`

Structural changes: create a sheet or table, add or remove rows and columns at a position, resize a table, rename it, or set its header and footer bands. Removals report what they contained. New sheets and tables are appended at the END of their collection.

*Mutate · modifies the document · timeout 15s*

| Parameter | Type | Required | Description |
| --- | --- | --- | --- |
| `tableRef` | string | yes | Table ref. For addSheet only the document matters; for addTable, the sheet. |
| `action` | `addSheet` \| `addTable` \| `addRows` \| `addColumns` \| `removeRows` \| `removeColumns` \| … | yes | What to do. |
| `name` | string | no | Name for addSheet, addTable or rename. |
| `count` | integer | no | How many rows or columns to add or remove. |
| `at` | integer | no | 1-based row or column to act on. For adds, omit to append at the end. |
| `placement` | `above` \| `below` \| `before` \| `after` | no | Where new rows (above/below) or columns (before/after) go relative to `at`. |
| `rowCount` | integer | no | Target size for resize, or for addTable. |
| `columnCount` | integer | no |  |
| `headerRowCount` | integer | no | For the bands action. |
| `headerColumnCount` | integer | no |  |
| `footerRowCount` | integer | no |  |
| `force` | boolean | no | Proceed even though the document has unsaved changes of its own. Only ever needed once per document — Etch stops asking after its first edit. |

Returns: `docRef`, `ref`, `action`, `sheetIndex`, `sheetName`, `tableIndex`, `tableName`, `refHealed`, `applied`, `rowCount`, `columnCount`, `rowCountBefore`, `columnCountBefore`, `created`, `removed`, `note`.

### `numbers_write_cells`

Write a row-major grid of values into a table starting at an A1 address. Only the addressed cells change; a null skips its cell. Formulas go in as text with English function names ("=SUM(B2:B9)") and read back in the system language. A grid that would run off the edge is refused with nothing written unless grow is true.

*Mutate · modifies the document · timeout 15s*

| Parameter | Type | Required | Description |
| --- | --- | --- | --- |
| `tableRef` | string | yes | Table ref from numbers_workbook_map or numbers_find_cells, e.g. numbers://<id>/sheet/1:Feuille%201/table/1:Tableau%201. |
| `address` | string | yes | Top-left cell of the grid, e.g. "B2". |
| `values` | string \| number \| boolean \| null[][] | yes | Rows of values, laid down from the address. null leaves a cell alone. |
| `grow` | boolean | no | Extend the table when the grid runs past its edge, instead of refusing. |
| `style` | object | no | Formatting for the block just written. |
| `force` | boolean | no | Proceed even though the document has unsaved changes of its own. Only ever needed once per document — Etch stops asking after its first edit. |

Returns: `tableRef`, `rangeRef`, `sheetIndex`, `sheetName`, `tableIndex`, `tableName`, `refHealed`, `address`, `written`, `skipped`, `appliedStyle`, `rowCount`, `columnCount`, `previous`, `cells`.

## Document operations

These take an `app` parameter or a ref, and work the same across all three apps.

### `etch_close_document`

Close a document, saving or discarding changes. You must choose — there is no "ask", because a save dialog would freeze every subsequent Apple Event. Closing invalidates every ref for that document.

*Mutate · changes app state · timeout 45s*

| Parameter | Type | Required | Description |
| --- | --- | --- | --- |
| `docRef` | string | yes |  |
| `saving` | `yes` \| `no` | yes | "yes" saves before closing (fails if the document has no path yet); "no" discards unsaved changes. |

Returns: `closed`, `saved`, `previous`.

### `etch_export_document`

Export a document to PDF, Office format, EPUB, CSV, RTF, a movie or slide images. This is the only way to convert an iWork document — "save as" does not exist. The source document is not modified.

*Mutate · writes a file · timeout 1800s*

| Parameter | Type | Required | Description |
| --- | --- | --- | --- |
| `docRef` | string | yes | Document ref from etch_list_documents or etch_open_document. |
| `to` | string | yes | Absolute destination path. Parent directories are created for you. For "slide images" and "HTML" this is a folder. |
| `format` | `PDF` \| `Microsoft PowerPoint` \| `QuickTime movie` \| `slide images` \| `HTML` \| `Keynote 09` \| … | yes | Target format. Which values are valid depends on the source app. |
| `options` | object | no | Format-specific options. Ignored keys are harmless. |
| `overwrite` | boolean | no | Allow replacing an existing file at the destination. Default false. |

Returns: `ok`, `path`, `format`, `bytes`, `durationMs`.

### `etch_list_documents`

List the documents currently open in Keynote, Pages and/or Numbers, with their session refs. Returns metadata only, never content. Start here when the user refers to a document you have no ref for.

*Locate · read-only · timeout 8s*

| Parameter | Type | Required | Description |
| --- | --- | --- | --- |
| `app` | `keynote` \| `pages` \| `numbers` | no | Restrict to one app. Omit to list all enabled apps. |

Returns: `documents`, `notRunning`.

### `etch_list_themes`

List available Keynote themes or Pages/Numbers templates by index and exact name. Names are localised to the system language, so call this before creating a document rather than guessing an English name.

*Locate · read-only · timeout 8s*

| Parameter | Type | Required | Description |
| --- | --- | --- | --- |
| `app` | `keynote` \| `pages` \| `numbers` | yes | Which app to list for. Keynote has themes; Pages and Numbers have templates. |
| `filter` | string | no | Case-insensitive substring filter on the name. |

Returns: `app`, `kind`, `count`, `items`.

### `etch_new_document`

Create a new presentation, document or spreadsheet from a theme/template and return a session ref. The document is untitled and unsaved — call etch_save_document with a path to put it on disk.

*Mutate · changes app state · timeout 45s*

| Parameter | Type | Required | Description |
| --- | --- | --- | --- |
| `app` | `keynote` \| `pages` \| `numbers` | yes |  |
| `theme` | string | no | Exact theme/template name from etch_list_themes. Localised — copy it verbatim. |
| `themeIndex` | integer | no | 1-based index from etch_list_themes. Use when unsure of the name. |
| `width` | integer | no | Keynote only. Slide width in points: 1024 standard, 1920 wide. |
| `height` | integer | no | Keynote only. Slide height in points: 768 standard, 1080 wide. |

Returns: `ref`, `docId`, `name`, `path`, `basedOn`.

### `etch_open_document`

Open an existing .key, .pages or .numbers file and return a session ref. Launches the app if needed. If the file is already open, returns the existing ref instead of opening a second copy.

*Mutate · changes app state · timeout 45s*

| Parameter | Type | Required | Description |
| --- | --- | --- | --- |
| `app` | `keynote` \| `pages` \| `numbers` | yes | Which app should open the file. |
| `path` | string | yes | Absolute path to the document. ~ is expanded. |

Returns: `ref`, `docId`, `name`, `path`, `alreadyOpen`.

### `etch_save_document`

Save a document to disk. Pass `path` to name an untitled document — the only way to do it, since iWork has no "save as". On a document that already has a file, `path` writes a COPY and the open document keeps its original location; the result says which happened.

*Mutate · writes a file · timeout 45s*

| Parameter | Type | Required | Description |
| --- | --- | --- | --- |
| `docRef` | string | yes | Document ref from etch_list_documents, etch_open_document or etch_new_document. |
| `path` | string | no | Absolute destination, required the first time an untitled document is saved. Include the extension (.key, .pages, .numbers). |

Returns: `ref`, `docId`, `name`, `path`, `writtenTo`, `outcome`, `note`, `previous`, `modified`.
