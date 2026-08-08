---
name: etch_keynote
description: "Drive Apple Keynote on this Mac — create presentations, add and reorder slides, set titles, body text and presenter notes, edit text boxes and shapes, set layouts and transitions, add charts, and export to PDF, PowerPoint, movie or images. Use for any request about a .key file, a Keynote deck, a slideshow or a presentation on macOS. Edits are targeted: it locates the exact slide or object first and changes only that. Not for PowerPoint .pptx authoring from scratch, and not for Pages or Numbers — use etch_pages or etch_numbers for those."
argument-hint: "[what to do with the presentation]"
allowed-tools: Bash(node ${CLAUDE_PROJECT_DIR}/packages/cli/dist/etch.js:*)
---

# Keynote on macOS

You drive Keynote through the `etch` CLI, which talks to the app over Apple Events.

```bash
node ${CLAUDE_PROJECT_DIR}/packages/cli/dist/etch.js run <operation> --json '<input>'
```

stdout is `{ ok, op, durationMs, result }`. On failure the exit code is non-zero and
stderr carries `{ ok: false, error, message, hint }` — read the `hint`, it names the fix.
**Exit code 3 means transient** (app busy, or a dialog is blocking it): worth one retry
after the user clears it. Any other non-zero code means retrying unchanged will fail again.

## The one rule: locate, then modify

Never rewrite a deck to change part of it. Every edit is two steps:

1. **Locate** — `keynote_outline`, `keynote_find_slides` or `keynote_slide_items` return a
   `ref` for the exact slide or object, without dumping the deck's content.
2. **Modify** — pass that `ref` to a mutate operation. Only that element changes.

A ref looks like `keynote://<docId>/slide/3?v=a7f3c210`. The `?v=` is a fingerprint of
the slide's content taken when you located it. Before writing, Etch re-checks it:

- unchanged → writes there;
- the slide moved (someone inserted one above it) → Etch finds it nearby, writes to the
  right slide, and returns `refHealed: true` with the new index. **Believe the returned
  index, not the one you asked for.**
- gone, or several neighbours now look identical → `STALE_REF` and **nothing is written**.
  Re-run the locate operation and try again. Do not attempt to guess an index.

Mutate operations return a fresh `slideRef`. Prefer it over the one you passed in.

## Start here

```bash
# What is open right now?
etch run etch_list_documents --json '{"app":"keynote"}'

# Map a deck before touching it
etch run keynote_outline --json '{"docRef":"keynote://<id>","limit":20}'
```

If nothing is open, `etch_open_document` takes an absolute path, and
`etch_new_document` creates one from a theme.

## Things that will bite you if you assume otherwise

**Theme and layout names are localised.** On a French system the themes are
`Blanc basique`, `Couleur dynamique`; the layouts are `Titre`, `Titre et puces`,
`Vierge`. Never guess an English name — call `etch_list_themes` and copy a name
verbatim, or pass an index.

**Refs die when the document closes.** Keynote mints a new document id every time a
file is opened, so a ref is good for as long as the document stays open, and no longer.
After a close and reopen, list documents again.

**There is no "save as".** `etch_save_document` writes the .key file;
`etch_export_document` produces PDF / PowerPoint / movie / images. Passing a `path` to
save a document that already has one writes a *copy* — the open document keeps its
original location, and the result says so in `outcome`.

**Editing writes to disk immediately.** iWork autosaves in place, so there is no dry
run and no undo through automation. Cmd-Z inside Keynote is the user's real undo, and
it only works while the document stays open. Say so before anything destructive.
Every mutation returns the value it overwrote, and is recorded in `~/.etch/logs/`.

**Formatting is nearly unscriptable.** Text exposes font name, point size and colour —
that is all. No bold, no italic, no alignment, no bullet levels, no styles. If a user
asks for those, say they are not reachable through automation rather than silently
doing something else.

**Charts are write-once.** `keynote_add_chart` is the only way to create one anywhere
in iWork, and a chart's data and type cannot be read back or edited afterwards. To
change one, delete it and make a new one.

## Full operation reference

Every operation, its parameters and its return shape: [reference.md](reference.md).
Read it when you need an operation you have not used yet, or the exact spelling of a
parameter. You do not need it for the common flow above.

## If the app will not respond

`etch doctor` reports each app's state in under two seconds. The usual cause of a
timeout is a modal dialog in Keynote — an open/save panel, a password prompt, an alert —
which freezes every Apple Event until it is dismissed. Etch detects this and says so;
tell the user to dismiss it rather than retrying in a loop.
