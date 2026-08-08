---
name: etch_pages
description: "Drive Apple Pages on this Mac — edit paragraphs, fill template placeholders, edit text boxes and shapes, read and write table cells, and export to PDF, Word, EPUB or plain text. Use for any request about a .pages file, a Pages document, a letter, report or CV on macOS. Edits are targeted: it locates the exact paragraph or object first and changes only that. Not for Word .docx authoring from scratch, and not for Keynote or Numbers — use etch_keynote or etch_numbers for those."
argument-hint: "[what to do with the document]"
allowed-tools: Bash(node ${CLAUDE_PROJECT_DIR}/packages/cli/dist/etch.js:*)
---

# Pages on macOS

You drive Pages through the `etch` CLI, which talks to the app over Apple Events.

```bash
node ${CLAUDE_PROJECT_DIR}/packages/cli/dist/etch.js run <operation> --json '<input>'
```

stdout is `{ ok, op, durationMs, result }`. On failure the exit code is non-zero and
stderr carries `{ ok: false, error, message, hint }` — read the `hint`, it names the fix.
**Exit code 3 means transient** (app busy, or a dialog is blocking it): worth one retry
after the user clears it. Any other non-zero code means retrying unchanged will fail again.

## The one rule: locate, then modify

Never rewrite a document to change part of it. Every edit is two steps:

1. **Locate** — `pages_find_text`, `pages_read_paragraphs`, `pages_list_items` or
   `pages_list_placeholders` return a `ref` for the exact paragraph or object.
2. **Modify** — pass that `ref` to a mutate operation. Only that element changes.

A ref looks like `pages://<docId>/paragraph/17?v=91b0de44`. The `?v=` is a fingerprint of
the paragraph taken when you located it. Before writing, Etch re-checks it:

- unchanged → writes there;
- the paragraph moved (text was inserted above it) → Etch finds it nearby, writes to the
  right one, and returns `refHealed: true` with the new index. **Believe the returned
  index, not the one you asked for.**
- gone, or several neighbours now look identical → `STALE_REF` and **nothing is written**.
  Re-run the locate operation. Do not guess an index.

## Start here

```bash
# What kind of document is this? Everything else depends on the answer.
etch run pages_document_map --json '{"docRef":"pages://<id>"}'
```

`kind` is either:

- **`word-processing`** — flowing body text. `pages_read_paragraphs`,
  `pages_find_text`, `pages_set_paragraph`, `pages_insert_paragraphs` all apply.
- **`page-layout`** — **no body text at all**, no paragraphs. Every word lives inside a
  shape or text box. Use `pages_list_items` and `pages_set_item_text` only.

If the document came from a template, check `placeholderCount` first: filling
placeholders with `pages_fill_placeholders` is the intended way to complete a template,
and it is far more reliable than hunting for the paragraph that happens to hold the title.

## Things that will bite you if you assume otherwise

**Pages cannot create anything.** No text boxes, no tables, no shapes — the scripting
interface has no working `make` for any of them, in either language. These tools edit
what already exists. If a user wants a new table, they add it in Pages; then you can
fill it. Say that plainly rather than working around it.

**Paragraphs are the only thing you can add**, and only by splitting an existing one.
`pages_insert_paragraphs` does exactly that on a single anchor paragraph. Two
consequences, both unavoidable:

- Every paragraph ref after the insertion point shifts — re-locate before the next edit.
- **The new paragraphs inherit the anchor's style**, because they are literally pieces
  of it. Inserting body text before a title paragraph produces more title-styled text,
  not body text. Choose an anchor that already has the style you want, and tell the user
  that automation cannot restyle it afterwards beyond font name, size and colour.

**A newline in `pages_set_paragraph` is refused.** It would split the paragraph and
shift every later index. That is what `pages_insert_paragraphs` is for.

**Rewriting a paragraph flattens its inline formatting.** Pages exposes font name, size
and colour and nothing else — no bold, no italic, no runs. A paragraph with a bold word
in the middle loses it when rewritten, and automation cannot put it back. Warn first.

**Placeholder tags are usually just the placeholder's own text**, and templates reuse
them: the report template has two placeholders tagged `Titre du rapport`. When a match is
ambiguous, `pages_fill_placeholders` refuses that fill, lists the candidates, and still
applies the others — pass one of the listed indices.

**Template names are localised.** On a French system: `Vierge`, `Rapport`, `Facture`,
`Curriculum Vitae`. Call `etch_list_themes` with `{"app":"pages"}` and copy a name
verbatim rather than guessing an English one.

**Refs die when the document closes.** Pages mints a new document id on every open.

**Editing writes to disk immediately.** iWork autosaves in place: no dry run, no undo
through automation. Cmd-Z inside Pages is the user's real undo, and only while the
document stays open. Every mutation returns the value it overwrote and is logged to
`~/.etch/logs/`.

**Tables here are not Numbers tables.** They address cells by A1 and read fine, but
Pages has no working range object, so styling is applied cell by cell and the table
cannot be resized. Anything beyond filling cells belongs in Numbers.

## Full operation reference

Every operation, its parameters and its return shape: [reference.md](reference.md).
Read it when you need an operation you have not used yet, or the exact spelling of a
parameter. You do not need it for the common flow above.

## If the app will not respond

`etch doctor` reports each app's state in under two seconds. The usual cause of a
timeout is a modal dialog in Pages — an open/save panel, a password prompt, an alert —
which freezes every Apple Event until it is dismissed. Etch detects this and says so;
tell the user to dismiss it rather than retrying in a loop.
