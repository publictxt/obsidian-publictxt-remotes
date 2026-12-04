# Copy safety

Every page is checked for what isn't safe before it is written into the vault, by mirror, fork
or update, and the user is asked first. The preview defuses a page for rendering ([preview.md](preview.md#safety));
this is for what is written, which nobody may have seen.

## Why ask first

- A single fork opens its note as soon as it is written, so a `dataviewjs` block runs at once.
- Templater, set to process new files, runs `<% %>` commands as a note is created, front matter
  included. A notice afterwards is too late.
- An update overwrites a page already trusted: a later upstream version can add code to it, unseen.

## What is asked about

What runs once it is a note (`runs()`, `src/copy/risk.ts`): code blocks a plugin runs, inline
JavaScript, Templater commands, HTML that runs or embeds, event handlers. That is the preview's
`Found` less `web`. A page longer than `SCAN_LIMIT` asks too: the rest wasn't looked through.
Web images and embeds alone ask nothing; the notice afterwards names the pages that have them.

Written as is, never converted: a mirror is upstream's copy, and update and compare tell edits by
matching the version it came from. `defused()` is for rendering only.

## When

- **Mirror** (check view, command): every page to mirror is read first (`host.blobs()`, one
  fetch), checked, and asked about once, then written. Already mirrored or taken: not read.
- **Fork**: after the fork modal's choice, before writing; not before the modal, which would open
  slower for every fork. The question opens over the modal. A mirror forked isn't checked: it is
  in the vault already, and moving a file isn't creating one.
- **Updates**: **Update** and **Update mirrors**, **Update selected** forks. The new version is
  checked like a new copy, whatever the old one held: simple, at the cost of a question at every
  update of a source of Dataview pages. A file left out isn't updated and stays listed. No
  **Preview** link: the page is copied already.
- **Not asked**: **Mirror** and **Fork** in the Preview view, **Overwrite** and **Write
  alongside** in the Upstream view. Its alert was on screen; asking
  again would loop preview → question → preview.

## The question

One per batch (`askToCopy()`, `src/ui/copy-question.ts`), naming each page and what it holds, a
sentence each (`runsText()`).

- One page: **Preview**, **Cancel**, **Mirror anyway** / **Fork anyway** / **Update anyway**.
- Several: each page with a **Preview** link, then **Cancel**, **Mirror the others** (and so on:
  when some pages ask nothing), **Mirror all anyway**.

**Preview** writes nothing: the batch is cancelled, so nothing is half done, and the page opens
in the Preview view, where it can be copied. Cancelling the fork question leaves the fork modal
open, saying nothing was forked. Pages left out are named in the notice.

## Cost

About 1 ms a page (`defuse()`: 0.3 ms for 5,000 characters, 8 ms for 500,000). No extra network:
the pages were read anyway, now all before the first is written.

## Code

Pure: `src/copy/risk.ts` on `src/copy/safe.ts`. Vault: `src/copy/risk-run.ts`
(`checkBeforeCopy()`), called from `mirrorFiles()` (`src/mirror/run.ts`) and `startFork()`
(`src/fork/run.ts`), each with a `checked` option the Preview view sets; `updateMirror()`,
`updateMirrors()` (`src/mirror/update-run.ts`); `updateForks()` (`src/fork/update-run.ts`). UI:
`src/ui/copy-question.ts`.
