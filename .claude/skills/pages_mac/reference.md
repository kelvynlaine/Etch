# Pages capability reference

<!-- GENERATED FILE — do not edit by hand. Regenerate with `npm run gen:docs`. -->

Every operation is invoked the same way:

```bash
etch run <operation> --json '{"...": "..."}'
```

stdout is a JSON envelope `{ ok, op, durationMs, result }`. On failure the process exits non-zero and stderr carries `{ ok: false, error, message, hint }`. Exit code 3 means the condition is transient (app busy or behind a modal dialog) and retrying may work.

## Contents

- [Pages operations](#pages-operations)
  - [`pages_document_map`](#pagesdocumentmap)
  - [`pages_fill_placeholders`](#pagesfillplaceholders)
  - [`pages_find_text`](#pagesfindtext)
  - [`pages_insert_paragraphs`](#pagesinsertparagraphs)
  - [`pages_list_items`](#pageslistitems)
  - [`pages_list_placeholders`](#pageslistplaceholders)
  - [`pages_read_paragraphs`](#pagesreadparagraphs)
  - [`pages_read_table`](#pagesreadtable)
  - [`pages_set_item_text`](#pagessetitemtext)
  - [`pages_set_paragraph`](#pagessetparagraph)
  - [`pages_write_table_cells`](#pageswritetablecells)
- [Document operations](#document-operations)
  - [`etch_close_document`](#etchclosedocument)
  - [`etch_export_document`](#etchexportdocument)
  - [`etch_list_documents`](#etchlistdocuments)
  - [`etch_list_themes`](#etchlistthemes)
  - [`etch_new_document`](#etchnewdocument)
  - [`etch_open_document`](#etchopendocument)
  - [`etch_save_document`](#etchsavedocument)

## Pages operations

Locate first — these return exact addresses without dumping document content.

### `pages_document_map`

Report the shape of a document without its text: word-processing or page-layout, page and section count, paragraph and word count, how many shapes/tables/images it holds, and how many template placeholders remain. Start here — the answer decides which other Pages tools apply.

*Locate · read-only · timeout 8s*

| Parameter | Type | Required | Description |
| --- | --- | --- | --- |
| `docRef` | string | yes | Document ref from etch_list_documents, etch_open_document or etch_new_document. |

Returns: `docRef`, `name`, `path`, `modified`, `kind`, `note`, `facingPages`, `pageCount`, `sectionCount`, `paragraphCount`, `wordCount`, `placeholderCount`, `itemCounts`.

### `pages_find_text`

Search body paragraphs, shapes and text boxes for a string or regex. Returns a ref and a one-line snippet per match — never the surrounding text. This is how you locate the paragraph to edit without reading the document.

*Locate · read-only · timeout 8s*

| Parameter | Type | Required | Description |
| --- | --- | --- | --- |
| `docRef` | string | yes | Document ref from etch_list_documents, etch_open_document or etch_new_document. |
| `query` | string | yes | Text to look for, or a JavaScript regular expression when regex is true. |
| `regex` | boolean | no |  |
| `caseSensitive` | boolean | no |  |
| `includeItems` | boolean | no | Also search shapes, text boxes and other objects. |
| `limit` | integer | no |  |

Returns: `docRef`, `kind`, `matchCount`, `truncated`, `matches`.

### `pages_list_items`

List the objects in a document, or on one page of it, each with a ref, position, size and text preview. This is the main addressing path for page-layout documents, and the only way to reach a table.

*Locate · read-only · timeout 8s*

| Parameter | Type | Required | Description |
| --- | --- | --- | --- |
| `docRef` | string | yes | Document ref from etch_list_documents, etch_open_document or etch_new_document. |
| `pageIndex` | integer | no | Restrict to one page. Omit for the whole document. |
| `offset` | integer | no |  |
| `limit` | integer | no |  |
| `previewChars` | integer | no |  |

Returns: `docRef`, `scope`, `pageIndex`, `pageCount`, `kind`, `itemCount`, `offset`, `hasMore`, `note`, `items`.

### `pages_list_placeholders`

List the placeholder text a template left behind, with each one's tag and current content. This is the intended way to fill a Pages template — the CV template ships 90 of them. Fill them with pages_fill_placeholders.

*Locate · read-only · timeout 8s*

| Parameter | Type | Required | Description |
| --- | --- | --- | --- |
| `docRef` | string | yes | Document ref from etch_list_documents, etch_open_document or etch_new_document. |
| `previewChars` | integer | no |  |

Returns: `docRef`, `placeholderCount`, `note`, `placeholders`.

### `pages_read_paragraphs`

Read an explicit, bounded window of body paragraphs with their refs. Capped on both paragraph count and total characters. Prefer pages_find_text when you are looking for something; use this only when you genuinely need to read a known section.

*Locate · read-only · timeout 10s*

| Parameter | Type | Required | Description |
| --- | --- | --- | --- |
| `docRef` | string | yes | Document ref from etch_list_documents, etch_open_document or etch_new_document. |
| `offset` | integer | no | 0-based index of the first paragraph. |
| `limit` | integer | no |  |
| `maxChars` | integer | no | Total characters across the whole response. Text is cut off once this is reached. |

Returns: `docRef`, `paragraphCount`, `offset`, `returned`, `hasMore`, `charactersReturned`, `clipped`, `paragraphs`.

### `pages_read_table`

Read one cell or an A1 range from a table in a Pages document, with each cell's value, displayed text and formula. Addresses outside the table are refused with the table's real bounds rather than a generic Apple Events failure.

*Locate · read-only · timeout 10s*

| Parameter | Type | Required | Description |
| --- | --- | --- | --- |
| `docRef` | string | yes | Document ref, or a table ref from pages_list_items. |
| `tableIndex` | integer | no | 1-based index among the document's tables. Ignored when docRef is already a table ref. |
| `tableName` | string | no | Table name. When given, it wins over the index if the table moved. |
| `address` | string | yes | An A1 cell ("B4") or range ("A1:C3"). Case-insensitive. |
| `includeStyle` | boolean | no | Also return the range's font, colours and format. |
| `maxCells` | integer | no | Refuse the read rather than return more cells than this. |

Returns: `tableRef`, `docRef`, `tableIndex`, `tableName`, `refHealed`, `address`, `rowCount`, `columnCount`, `cells`, `style`.

Then mutate — each of these acts only on a ref a locate tool produced.

### `pages_fill_placeholders`

Fill one or more template placeholders, matching each by tag, by its current text, or by index from pages_list_placeholders. Fills are independent: one that matches nothing is reported in notFound and the rest still go through. A filled placeholder stops being a placeholder, so indices shift as you go — this handles that internally.

*Mutate · modifies the document · timeout 15s*

| Parameter | Type | Required | Description |
| --- | --- | --- | --- |
| `docRef` | string | yes | Document ref from etch_list_documents, etch_open_document or etch_new_document. |
| `fills` | object[] | yes |  |
| `force` | boolean | no | Proceed even though the document has unsaved changes of its own. Only ever needed once per document — Etch stops asking after its first edit. |

Returns: `docRef`, `placeholderCount`, `filledCount`, `remaining`, `filled`, `notFound`, `note`.

### `pages_insert_paragraphs`

Insert one or more new paragraphs before or after an existing one. Only the anchor paragraph is rewritten — the rest of the body is never read or replaced. Every paragraph ref after the insertion point shifts by the number of paragraphs added, so re-locate before your next edit.

*Mutate · modifies the document · timeout 15s*

| Parameter | Type | Required | Description |
| --- | --- | --- | --- |
| `docRef` | string | yes | Document ref, or a paragraph ref to use as the anchor. |
| `paragraphRef` | string | no | Anchor paragraph. Omit to append at the end of the document. |
| `paragraphs` | string[] | yes | The new paragraphs, one string each. Do not put newlines inside them. |
| `placement` | `before` \| `after` | no |  |
| `force` | boolean | no | Proceed even though the document has unsaved changes of its own. Only ever needed once per document — Etch stops asking after its first edit. |

Returns: `docRef`, `insertedAt`, `insertedCount`, `firstRef`, `lastRef`, `refHealed`, `previousIndex`, `paragraphCountBefore`, `paragraphCountAfter`, `note`.

### `pages_set_item_text`

Set the text, font, position or size of one shape, text box or other object. This is the only way to write into a page-layout document. Pages cannot create objects through automation, so the target must already exist — find it with pages_list_items.

*Mutate · modifies the document · timeout 15s*

| Parameter | Type | Required | Description |
| --- | --- | --- | --- |
| `itemRef` | string | yes | Item ref from pages_list_items or pages_find_text, e.g. pages://<id>/textItem/2?v=1f0c9b44. |
| `text` | string | no | Replacement text for the object. |
| `style` | object | no |  |
| `position` | object | no | Top-left corner in points, from the top-left of the page. |
| `width` | number | no |  |
| `height` | number | no |  |
| `force` | boolean | no | Proceed even though the document has unsaved changes of its own. Only ever needed once per document — Etch stops asking after its first edit. |

Returns: `itemRef`, `kind`, `itemIndex`, `refHealed`, `previousIndex`, `applied`, `previous`, `current`.

### `pages_set_paragraph`

Replace, append to or prepend to the text of exactly one body paragraph, optionally restyling it. Nothing else in the document is touched. Newlines are refused: they would split the paragraph and shift every later ref — use pages_insert_paragraphs. Rewriting flattens mixed inline formatting inside the paragraph.

*Mutate · modifies the document · timeout 15s*

| Parameter | Type | Required | Description |
| --- | --- | --- | --- |
| `paragraphRef` | string | yes | Paragraph ref from pages_read_paragraphs or pages_find_text, e.g. pages://<id>/paragraph/17?v=91b0de44. |
| `text` | string | yes | The new text. No newlines. |
| `mode` | `replace` \| `append` \| `prepend` | no | replace swaps the paragraph out; append/prepend keep the existing text. |
| `style` | object | no | Font, size and colour to apply to the whole paragraph. |
| `force` | boolean | no | Proceed even though the document has unsaved changes of its own. Only ever needed once per document — Etch stops asking after its first edit. |

Returns: `paragraphRef`, `paragraphIndex`, `refHealed`, `previousIndex`, `applied`, `previous`, `current`, `paragraphCount`.

### `pages_write_table_cells`

Write a grid of values into a table starting at an A1 address, and/or restyle that range. Only the addressed cells change. A null in the grid skips its cell. Formulas go in as text ("=SUM(B1:B4)") and read back in the system language. Pages cannot create or resize tables through automation — the cells must already exist.

*Mutate · modifies the document · timeout 15s*

| Parameter | Type | Required | Description |
| --- | --- | --- | --- |
| `docRef` | string | yes | Document ref, or a table ref from pages_list_items. |
| `tableIndex` | integer | no |  |
| `tableName` | string | no | Table name. When given, it wins over the index if the table moved. |
| `address` | string | yes | Where the grid starts, or the range to style: "B4" or "A1:C3". |
| `values` | string \| number \| boolean \| null[][] | no | Row-major grid laid down from the address. null skips a cell. Omit to only apply styling. |
| `style` | object | no | Formatting for the addressed range. |
| `force` | boolean | no | Proceed even though the document has unsaved changes of its own. Only ever needed once per document — Etch stops asking after its first edit. |

Returns: `tableRef`, `docRef`, `tableIndex`, `tableName`, `refHealed`, `address`, `rowCount`, `columnCount`, `written`, `appliedStyle`, `previous`, `cells`.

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
