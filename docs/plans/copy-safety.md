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
- **Fork as safe**, forks only: a visible conversion, the user's own note honestly edited.
  Mirrors get **Mirror anyway** or **Skip**, nothing else.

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
    anyway**, **Cancel** (plus **Fork as safe**, stage 4).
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

### 4. Fork as safe

A second conversion in `src/copy/safe.ts`, beside `defuse()`: visible, and for writing, not
rendering. Same patterns, different replacements:

| Found | Written as |
|---|---|
| ```` ```dataviewjs ```` (any language in `RUNS_CODE`) | ```` ```js ```` |
| `` `$= …` `` | `` `$ = …` ``? To settle: visible, and no longer the prefix |
| `<% … %>` | `&lt;% … %>` |
| `<script>`, `<iframe>`, other active tags, event handlers | `&lt;script>`, …: shown as text |
| Web images and embeds | left: they load only when opened, and the user forked it |

Its tests in `tests/safe.test.ts`: each row, nothing else in the text changed, and its result
found clean of what runs (`defuse()` on it finds no scripts, inline scripts, Templater commands
or active HTML).

The fork keeps its `fork_blob`: it records where the text came from, not that it is unchanged.
Compare will show it as edited, which it is.

## Costs

- **Speed**: about 1 ms a page (`defuse()` measured at 0.3 ms for 5,000 characters, 8 ms for
  500,000). No extra network.
- **Code**: about 300 to 400 lines with tests: the modal, the reorder in four write paths, the
  checked parameter, the visible conversion.
- **For the user**: a dialog on a risky page; at every update of a source of Dataview pages.

## Later

Not in this plan; worth it if the questions nag:

- Ask about an update only when it adds something the old version didn't have (`defuse()` both,
  compare `Found`). Update and compare read the old version already.
- Remember a page accepted, per upstream path and blob.
- Attachments (`.svg`, `.html`): not checked. Obsidian shows an SVG as an image, where its
  scripts don't run.
- Dataview's inline prefixes can be changed in its settings; only the defaults (`=`, `$=`) are
  known. Other plugins' code block languages: `RUNS_CODE` lists those known.
