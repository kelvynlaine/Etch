# Keynote capability reference

<!-- GENERATED FILE — do not edit by hand. Regenerate with `npm run gen:docs`. -->

Every operation is invoked the same way:

```bash
etch run <operation> --json '{"...": "..."}'
```

stdout is a JSON envelope `{ ok, op, durationMs, result }`. On failure the process exits non-zero and stderr carries `{ ok: false, error, message, hint }`. Exit code 3 means the condition is transient (app busy or behind a modal dialog) and retrying may work.

## Contents

- [Keynote operations](#keynote-operations)
  - [`keynote_add_chart`](#keynoteaddchart)
  - [`keynote_add_slide`](#keynoteaddslide)
  - [`keynote_arrange_slides`](#keynotearrangeslides)
  - [`keynote_find_slides`](#keynotefindslides)
  - [`keynote_outline`](#keynoteoutline)
  - [`keynote_set_item_text`](#keynotesetitemtext)
  - [`keynote_set_slide_text`](#keynotesetslidetext)
  - [`keynote_slide_items`](#keynoteslideitems)
  - [`keynote_slide_props`](#keynoteslideprops)
- [Document operations](#document-operations)
  - [`etch_close_document`](#etchclosedocument)
  - [`etch_export_document`](#etchexportdocument)
  - [`etch_list_documents`](#etchlistdocuments)
  - [`etch_list_themes`](#etchlistthemes)
  - [`etch_new_document`](#etchnewdocument)
  - [`etch_open_document`](#etchopendocument)
  - [`etch_save_document`](#etchsavedocument)

## Keynote operations

Locate first — these return exact addresses without dumping document content.

### `keynote_find_slides`

Search a deck for slides whose title, body, presenter notes or text boxes match a string or regex. Returns slide refs plus a one-line snippet, so you can jump straight to the right slide without reading the deck.

*Locate · read-only · timeout 8s*

| Parameter | Type | Required | Description |
| --- | --- | --- | --- |
| `docRef` | string | yes | Document ref from etch_list_documents / etch_open_document / etch_new_document. |
| `query` | string | yes | Text to look for, or a regular expression when regex is true. |
| `regex` | boolean | no | Treat query as a JavaScript regular expression. |
| `caseSensitive` | boolean | no |  |
| `fields` | `title` \| `body` \| `notes` \| `items`[] | no | Which parts of a slide to search. "items" covers text boxes and shapes. |
| `limit` | integer | no |  |

Returns: `docRef`, `slideCount`, `matchCount`, `truncated`, `matches`.

### `keynote_outline`

List a page of slides with their refs, layout, and truncated title/body/notes previews. This is the map of a deck — use it to find the slide you need, then act on its ref. Returns previews, never full slide content.

*Locate · read-only · timeout 8s*

| Parameter | Type | Required | Description |
| --- | --- | --- | --- |
| `docRef` | string | yes | Document ref from etch_list_documents / etch_open_document / etch_new_document. |
| `offset` | integer | no | 0-based index of the first slide to return. |
| `limit` | integer | no | How many slides to return. Hard cap 200. |
| `previewChars` | integer | no | Characters of title/body/notes preview per slide. Keep small; use keynote_slide_items for detail. |

Returns: `docRef`, `name`, `path`, `modified`, `slideCount`, `offset`, `returned`, `hasMore`, `width`, `height`, `slideNumbersShowing`, `slides`.

### `keynote_slide_items`

List the shapes, text boxes, images, tables, charts and other objects on one slide, each with a ref, its position and size, and a text preview. Use this before editing anything other than the slide title, body or notes.

*Locate · read-only · timeout 8s*

| Parameter | Type | Required | Description |
| --- | --- | --- | --- |
| `slideRef` | string | yes | Slide ref from keynote_outline or keynote_find_slides, e.g. keynote://<id>/slide/3?v=a7f3c210. |
| `previewChars` | integer | no |  |

Returns: `slideRef`, `slideIndex`, `refHealed`, `previousIndex`, `layout`, `titleShowing`, `bodyShowing`, `note`, `itemCount`, `items`.

Then mutate — each of these acts only on a ref a locate tool produced.

### `keynote_add_chart`

Create a chart on a slide from row names, column names and a numeric matrix. This is the only way to create a chart anywhere in iWork — and charts cannot be read or edited afterwards through automation, only deleted.

*Mutate · modifies the document · timeout 15s*

| Parameter | Type | Required | Description |
| --- | --- | --- | --- |
| `slideRef` | string | yes | Slide ref from keynote_outline or keynote_find_slides, e.g. keynote://<id>/slide/3?v=a7f3c210. |
| `rowNames` | string[] | yes | Series labels, one per row of data. |
| `columnNames` | string[] | yes | Category labels, one per column of data. |
| `data` | number[][] | yes | Numeric matrix: one array per row name, each with one value per column name. |
| `chartType` | `vertical_bar_2d` \| `stacked_vertical_bar_2d` \| `horizontal_bar_2d` \| `stacked_horizontal_bar_2d` \| `line_2d` \| `area_2d` \| … | no |  |
| `groupBy` | `row` \| `column` | no | Whether each row or each column becomes a series. |
| `force` | boolean | no | Proceed even though the document has unsaved changes of its own. Only ever needed once per document — Etch stops asking after its first edit. |

Returns: `slideIndex`, `chartCount`, `refHealed`, `note`.

### `keynote_add_slide`

Insert a slide at the start, the end, or before/after an existing slide, optionally with a layout, title, body and presenter notes. Returns a ref for the new slide. Inserting shifts the index of every slide after it.

*Mutate · modifies the document · timeout 15s*

| Parameter | Type | Required | Description |
| --- | --- | --- | --- |
| `docRef` | string | yes | Document ref. Required for placement "beginning" and "end". |
| `placement` | `beginning` \| `end` \| `before` \| `after` | no | Where to insert. "before"/"after" need anchorRef. |
| `anchorRef` | string | no | Existing slide to insert relative to, for placement before/after. |
| `layout` | string | no | Exact layout name from keynote_outline. Omit for the theme default. |
| `title` | string | no |  |
| `body` | string | no |  |
| `notes` | string | no |  |
| `force` | boolean | no | Proceed even though the document has unsaved changes of its own. Only ever needed once per document — Etch stops asking after its first edit. |

Returns: `slideRef`, `slideIndex`, `layout`, `slideCountBefore`, `slideCountAfter`, `anchorHealed`, `note`.

### `keynote_arrange_slides`

Reorder, copy or remove one slide. Deleting is destructive and cannot be undone through automation — only with Cmd-Z inside Keynote while the document stays open.

*Mutate · modifies the document · timeout 15s*

| Parameter | Type | Required | Description |
| --- | --- | --- | --- |
| `slideRef` | string | yes | The slide to move, duplicate or delete. |
| `action` | `move` \| `duplicate` \| `delete` | yes |  |
| `placement` | `beginning` \| `end` \| `before` \| `after` | no | For action "move": where to put it. "before"/"after" need anchorRef. |
| `anchorRef` | string | no | The slide to move relative to. |
| `force` | boolean | no | Proceed even though the document has unsaved changes of its own. Only ever needed once per document — Etch stops asking after its first edit. |

Returns: `action`, `slideIndex`, `resultRef`, `resultIndex`, `slideCountBefore`, `slideCountAfter`, `refHealed`.

### `keynote_set_item_text`

Set the text, font, size, colour, position or size of one shape or text box, addressed by a ref from keynote_slide_items. Only that object changes.

*Mutate · modifies the document · timeout 15s*

| Parameter | Type | Required | Description |
| --- | --- | --- | --- |
| `itemRef` | string | yes | Item ref from keynote_slide_items. |
| `text` | string | no | Replacement text for the object. |
| `style` | object | no | Font name, point size and colour. iWork exposes only these three — there is no bold/italic or alignment via automation. |
| `position` | object | no | Top-left position in points, from the top-left of the slide. |
| `width` | number | no |  |
| `height` | number | no |  |
| `force` | boolean | no | Proceed even though the document has unsaved changes of its own. Only ever needed once per document — Etch stops asking after its first edit. |

Returns: `slideIndex`, `itemIndex`, `kind`, `refHealed`, `previousSlideIndex`, `previousItemIndex`, `applied`, `previous`, `current`.

### `keynote_set_slide_text`

Set the title, body text and/or presenter notes of one slide. Writes only to that slide's placeholders and leaves everything else untouched. Returns the previous values.

*Mutate · modifies the document · timeout 15s*

| Parameter | Type | Required | Description |
| --- | --- | --- | --- |
| `slideRef` | string | yes | Slide ref from keynote_outline or keynote_find_slides, e.g. keynote://<id>/slide/3?v=a7f3c210. |
| `title` | string | no | New title text. Omit to leave the title alone. |
| `body` | string | no | New body text. Use \n between bullet lines. |
| `notes` | string | no | New presenter notes. |
| `titleStyle` | object | no | Font/size/colour for the title. |
| `bodyStyle` | object | no | Font/size/colour for the body. |
| `force` | boolean | no | Proceed even though the document has unsaved changes of its own. Only ever needed once per document — Etch stops asking after its first edit. |

Returns: `slideRef`, `slideIndex`, `refHealed`, `previousIndex`, `applied`, `previous`, `current`.

### `keynote_slide_props`

Change one slide's layout, whether it is skipped during playback, and its transition effect, duration and delay. Layout names are localised — get them from keynote_outline or pass layoutIndex.

*Mutate · modifies the document · timeout 15s*

| Parameter | Type | Required | Description |
| --- | --- | --- | --- |
| `slideRef` | string | yes | Slide ref from keynote_outline or keynote_find_slides, e.g. keynote://<id>/slide/3?v=a7f3c210. |
| `layout` | string | no | Exact layout name for this theme, e.g. "Titre et puces" on a French system. |
| `layoutIndex` | integer | no | 1-based layout index. Use when unsure of the name. |
| `skipped` | boolean | no | Skip this slide during playback and in exports by default. |
| `transition` | object | no |  |
| `force` | boolean | no | Proceed even though the document has unsaved changes of its own. Only ever needed once per document — Etch stops asking after its first edit. |

Returns: `slideRef`, `slideIndex`, `refHealed`, `previousIndex`, `applied`, `previous`, `current`.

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
