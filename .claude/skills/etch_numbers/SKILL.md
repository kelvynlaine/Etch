---
name: etch_numbers
description: "Drive Apple Numbers on this Mac — read and write cells and formulas, format ranges, add or remove sheets, tables, rows and columns, sort, merge, transpose, and export to PDF, Excel or CSV. Use for any request about a .numbers file, a Numbers spreadsheet, a workbook or a sheet on macOS. Edits are targeted: it locates the exact table and range first and changes only those cells. Not for Excel .xlsx authoring from scratch, and not for Pages or Keynote — use etch_pages or etch_keynote for those."
argument-hint: "[what to do with the spreadsheet]"
allowed-tools: Bash(node ${CLAUDE_PROJECT_DIR}/packages/cli/dist/etch.js:*)
---

# Numbers on macOS

You drive Numbers through the `etch` CLI, which talks to the app over Apple Events.

```bash
node ${CLAUDE_PROJECT_DIR}/packages/cli/dist/etch.js run <operation> --json '<input>'
```

stdout is `{ ok, op, durationMs, result }`. On failure the exit code is non-zero and
stderr carries `{ ok: false, error, message, hint }` — read the `hint`, it names the fix.
**Exit code 3 means transient** (app busy, or a dialog is blocking it): worth one retry
after the user clears it. Any other non-zero code means retrying unchanged will fail again.

## The one rule: locate, then modify

Never read a workbook to find something. Every edit is two steps:

1. **Locate** — `numbers_workbook_map` gives you every sheet and table with its ref and
   dimensions and no cell values; `numbers_find_cells` gives you the address of a value.
2. **Modify** — pass the table ref plus an A1 address to a mutate operation. Only the
   addressed cells change.

A ref looks like `numbers://<id>/sheet/1:Feuille%201/table/1:Tableau%201`. Sheets and
tables carry their **name** next to the index, and that is what makes it robust: if the
index no longer holds that name, Etch relocates by name and returns `refHealed: true`.
If the name is gone entirely → `STALE_REF`, nothing is written, and the error lists what
does exist. A bare document ref means the first table of the first sheet.

## Start here

```bash
etch run numbers_workbook_map --json '{"docRef":"numbers://<id>"}'
etch run numbers_read_range --json '{"tableRef":"<table ref>","address":"A1:D10"}'
```

Read the map before anything else — table names and dimensions are the addresses
everything else uses. Reads are capped at 400 cells; raise `maxCells` deliberately
rather than reading a whole table by reflex.

## Things that will bite you if you assume otherwise

**Formulas go in as text, in English, and come back localised.** Write
`"=SUM(B2:B9)"` into `values`; on a French system it reads back as `=SOMME(B2:B9)`.
The `formula` property is read-only — writing to `value` is how you set one. This also
means `numbers_find_cells` with `searchFormulas` must search for `SOMME`, not `SUM`.

**`fontName` wants a PostScript name.** `HelveticaNeue-Bold` works, `Helvetica Neue
Bold` is rejected. Keynote accepts display names; Numbers does not.

**Numbers sorts by exactly one column.** There is no multi-key sort in the scripting
interface. Sorting moves rows, so every address you were holding is stale afterwards.
Same for `transpose`, which invalidates every address in the table.

**Merging cannot cross a header band.** A range that straddles the boundary between
header columns (or rows) and the body is refused, with the header count in the error.
Merge inside the header or inside the body.

**New sheets and tables are appended at the END** of their collection — the opposite of
Keynote, where new items land at the front. The result tells you the index it got.

**Writing past the edge of a table is refused** with nothing written, unless you pass
`grow: true`, which extends the table first.

**Removing rows or columns reports what they held.** That report is the only record
Etch keeps. Cmd-Z inside Numbers is the user's real undo, and only while the document
stays open — iWork autosaves in place, so there is no dry run.

**Sheet and table names are localised.** `Feuille 1`, `Tableau 1` on a French system.
Never hard-code an English name; read it from `numbers_workbook_map`.

**Refs die when the document closes.** Numbers mints a new document id on every open.

## Full operation reference

Every operation, its parameters and its return shape: [reference.md](reference.md).
Read it when you need an operation you have not used yet, or the exact spelling of a
parameter. You do not need it for the common flow above.

## If the app will not respond

`etch doctor` reports each app's state in under two seconds. The usual cause of a
timeout is a modal dialog in Numbers — an open/save panel, a password prompt, an alert —
which freezes every Apple Event until it is dismissed. Etch detects this and says so;
tell the user to dismiss it rather than retrying in a loop.
