# Preview

Read an upstream page before copying it: rendered, read-only, nothing written to the vault.

## Open

- In the check view, a Markdown file's name, in **What's new** or **All files**, previews it at
  the head the check saw. Only rows that can be mirrored or forked have one.
- **Preview a file from a source**: pick source (skipped if one), fetch head, pick file, as
  **Mirror a file from a source** does.

One Preview tab, in the main area, is reused. Its state (`Preview`: source, path, blob, branch,
commit, tree) is saved with the workspace, so it comes back after a restart.

## Cost

Clones are partial (`--filter=blob:none`): a preview fetches that one page's blob, a round trip
the size of the page, or nothing when the clone has it. Finding the blob is a local `ls-tree`.
Mirroring or forking it afterwards reads it from the clone. Attachments aren't fetched: embeds
that aren't in the vault don't show.

## View

Header: remote name · branch · path, and whether it is mirrored already ("Mirrored at …") or
forked ("Forked n times"), from the metadata cache. Then:

- **Mirror**: as **Mirror** in the check view ([mirror.md](mirror.md)), at the preview's head.
- **Fork**: the fork modal ([fork.md](fork.md)). A mirrored file's mirror moves, as in the check
  view.
- **Show source** / **Show rendered**: the text as it is, front matter included.

Rendered, front matter is left out and links resolve from the path its mirror has or would have,
so links to mirrored pages work. The tab closes once **Mirror** has run (its notice says how it
went) or a fork is written; cancelling the fork modal leaves it open.

## Code

Pure: `src/preview/preview.ts`. Vault: `src/preview/run.ts`. UI: `src/ui/preview-view.ts` on `src/ui/file-view.ts` (shared with the Upstream view), the
row link in `src/ui/file-rows.ts`. Command: `src/fork/command.ts`.
