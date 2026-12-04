# Plan: copy safety

Check every page for what isn't safe before it is written into the vault, by mirror, fork or
update, and ask first. Not built. Agreed 2026-12-04; built in the stages below, a commit each.

## Why

The preview ([preview.md](../features/preview.md#safety)) defuses a page and alerts on what runs
or loads, but only when the user previews. Three paths write a page without anyone seeing it:

1. **Mirror or fork from the check view or a command**: nothing is checked. A single fork opens
   its note as soon as it is written (`src/fork/run.ts`), so a `dataviewjs` block runs at once.
2. **Templater**, set to process new files, runs `<% %>` commands in a note as it is created. A
   notice after writing is too late: the question has to come before.
3. **Updates**: **Update mirrors** overwrites every mirror of a source; updating forks overwrites
   copies. A later upstream version can add code to a page already trusted, unseen.

## Decisions

- **Warn, don't convert, what is written as is.** A mirror is upstream's copy: update and compare
  tell edits by matching the version it came from, so a converted mirror reads as edited and
  update fights it. `defused()` is for rendering only: its zero-width spaces are invisible, and in
  a note they would break Dataview queries and copied code with no sign why.
- **Check everything, not only what is new.** An update is checked like a new copy, whatever the
  old version held. Simple; the cost is that a source of Dataview pages asks at every update.
  Comparing old and new findings can come later (see [Later](#later)).
- **One question per batch**, not per file.
- **Asked about: what runs.** Code blocks a plugin runs, inline JavaScript, Templater commands,
  HTML that runs or embeds: `Found` less `web`. Web images and embeds alone ask nothing; the
  notice afterwards names them. A copy that wasn't checked to the end (`SCAN_LIMIT`) is asked
  about too.
- **No question from the preview.** Its **Mirror** and **Fork** pass that the page was checked:
  its alert was on screen. Without it, preview → question → preview loops.
- **Forking a mirror isn't checked**: it is in the vault already, and moving a file isn't
  creating one.
- **Fork for review**, forks only: the page wrapped whole in a fence, text exactly as upstream
  wrote it, so `fork_blob` stays true once unwrapped. Not a rewrite of each risky form: that misses
  forms nobody listed, and leaves a note that reads as edited. Mirrors get **Mirror anyway** or
  **Skip**, nothing else: a wrapped mirror would read as edited.
- **Templater: warn only.** It runs `<% %>` inside fences too, so wrapping doesn't stop it, and
  escaping `<%` would break "exactly as upstream wrote it". The question says so, wrapped or not.
  Reading Templater's settings (trigger on new files, its folders) comes later.

## Stages

### 1. Move `safe.ts`

`src/preview/safe.ts` → `src/copy/safe.ts`, with `tests/safe.test.ts` importing from there.
`copy/` is what mirrors and forks share ([naming.md](../naming.md#code-layout)); preview imports
it. No change in behaviour.

### 2. Check, then ask, then write: new copies

- `mirrorFiles()` (`src/mirror/run.ts`): reads each blob inside its write loop. Read them all
  first (`host.blobs()`, which batches), check each, ask once, then write. No more network than
  today: the blobs were read anyway.
- `startFork()` / its write (`src/fork/run.ts`): check after the fork modal's choice, before
  writing. Not before the modal: it would open slower, for every fork.
- **The question**, a new modal in `src/ui/`:
  - One page: what it holds (`foundText()`), then **Preview**, **Mirror anyway** / **Fork
    anyway**, **Cancel** (plus **Fork for review**, stage 4).
  - Several: the risky pages, each with what it holds and a **Preview** link, then **Copy all**,
    **Copy the others**, **Cancel**. **Preview** cancels the batch, so nothing is half done; the
    user copies from the preview.
- A parameter on `mirrorFiles()` and `startFork()` saying the page was checked: the Preview
  view's **Mirror** and **Fork** (`src/ui/preview-view.ts`) set it.
- The notice after names pages with web images or embeds.

### 3. Updates

The new version is read already; check it the same way, ask once per batch.

- `updateMirror()`, `updateMirrors()` (`src/mirror/update-run.ts`).
- `overwrite()`, `writeAlongside()`, `updateForks()` (`src/fork/update-run.ts`). The Upstream view
  shows its alert, so its own **Overwrite** and **Write alongside** pass that it was checked, as
  the preview's do.
- Skipped files stay listed in the check view, as unsettled.

### 4. Fork for review

`wrap()` and `unwrap()`, pure, in `src/copy/review.ts`. The front matter stays outside, as is: the
`fork_*` keys that make the note a fork are merged into it. After it, the body exactly as
upstream wrote it:

````text
---
…upstream's front matter, the fork_* keys, fork_review: true…
---
<!-- Forked as plain text to review: remove these fence lines to make it a note. -->
`````made-safe-txt
…the page, exactly as upstream wrote it…
`````
````

- **Fence length**: five backticks, or one more than the longest run of backticks at a line start
  (up to three spaces in), so nothing in the page closes it. Tildes can't close it. Always closed.
- **`fork_review: true`**: in the reserved `fork_*` namespace, added to `FORK_KEYS` so
  `writeForkMeta` keeps it. For the user and for search; the plugin tells a wrapped note by its
  text (the comment line, the opening fence, the matching closing fence last), so a key left
  after unwrapping by hand does no harm.
- **`unwrap()`**: the body back exactly, or the text unchanged if it isn't wrapped.
- **What runs inside**: code blocks, `$=`, HTML, embeds and links are text. Templater commands
  still run (see [Decisions](#decisions)): the question says so.

Where the wrapper counts:

- **Edited?** (`isEdited()`, `src/copy/edited.ts`): unwraps the note first, so a wrapped fork
  reads as forked, and compare, update and merge base work on upstream's text.
- **Overwrite** of a wrapped fork writes the new version wrapped; **Write alongside** too.
- **Make it a note**, a command on the active note: unwraps, removes `fork_review`. A change, not
  a creation, so Templater's new-file trigger doesn't fire.

Tests in `tests/review.test.ts`: `unwrap(wrap(x)) === x` for pages with front matter, without,
with fences of every length and indent, empty; a page holding the comment line itself; an
unwrapped note is unchanged by `unwrap()`.

### 5. Compare from the preview

When the page is copied already, the Preview view offers **Compare** beside **Mirror** and
**Fork**: `openCompare()` (`src/fork/compare-run.ts`) on the latest copy, at the preview's head,
as **Compare** in the check view. The tab stays open.

- Shown when a copy's blob (`fork_blob`, or `fork_seen`; `mirror_blob`) differs from the
  preview's. Otherwise the header says the copy is this version.
- A fork: as today. A mirror: the Upstream view takes a mirror note (what changed from
  `mirror_blob`, **Edited?**), with **Update** its only action. To settle when built: how much of
  the Upstream view assumes `fork_*`.

## Costs

- **Speed**: about 1 ms a page (`defuse()` measured at 0.3 ms for 5,000 characters, 8 ms for
  500,000). No extra network.
- **Code**: about 300 to 400 lines with tests: the modal, the reorder in four write paths, the
  checked parameter. Wrap and unwrap about 60 more, the compare button about 30, plus mirrors in
  the Upstream view.
- **For the user**: a dialog on a risky page; at every update of a source of Dataview pages.

## Later

Not in this plan; worth it if the questions nag:

- Read Templater's settings: ask about `<% %>` only when it would run (trigger on new files on,
  the note not in a folder it skips).
- Ask about an update only when it adds something the old version didn't have (`defuse()` both,
  compare `Found`). Update and compare read the old version already.
- Remember a page accepted, per upstream path and blob.
- Attachments (`.svg`, `.html`): not checked. Obsidian shows an SVG as an image, where its
  scripts don't run.
- Dataview's inline prefixes can be changed in its settings; only the defaults (`=`, `$=`) are
  known. Other plugins' code block languages: `RUNS_CODE` lists those known.
