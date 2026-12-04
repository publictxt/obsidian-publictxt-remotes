// Comparing a fork with upstream (docs/features/compare.md): from the check view, and the
// "Compare this fork with upstream" command.

import { App, Notice } from 'obsidian';
import type { ForkChange } from '../check/check.ts';
import { isFrom } from '../copy/copy.ts';
import type { Head } from '../remote/host.ts';
import { errorText, vaultHost } from '../remote/vault-host.ts';
import { readForkMeta } from '../sources/fork-meta.ts';
import { scanFollows } from '../sources/follows.ts';
import type { PublicTxtData } from '../sources/schema.ts';
import { openCompare } from '../compare/run.ts';

/** Compares a changed upstream file, as a check at `head` found it, with its latest copy. */
export async function compareChange(app: App, url: string, head: Head, change: ForkChange): Promise<void> {
	const [latest] = change.copies;
	if (!latest || change.blob === null) return;
	await openCompare(app, { source: url, path: change.path, blob: change.blob, branch: head.branch, commit: head.commit, note: latest.path });
}

/**
 * The "Compare this fork with upstream" command: reads the head of the active note's source and
 * compares, unless the note's text already is that version. A version it has only seen is still
 * compared: the user asked.
 */
export async function compareActiveFork(app: App, data: PublicTxtData): Promise<void> {
	const file = app.workspace.getActiveFile();
	const meta = file ? readForkMeta(app.metadataCache.getFileCache(file)?.frontmatter) : null;
	if (!file || !meta) {
		new Notice('This note is not a fork.');
		return;
	}
	const follow = scanFollows(app).follows.find((f) => isFrom(meta, f));
	if (!follow) {
		new Notice('The source this note was forked from is not followed.');
		return;
	}
	const fetching = new Notice(`Fetching ${follow.name}…`, 0);
	try {
		const host = vaultHost(app, data);
		const head = await host.head(follow.url, follow.branch);
		const blob = (await host.tree(follow.url, head.tree)).files.get(meta.path);
		fetching.hide();
		if (!blob) new Notice(`${meta.path} is gone upstream.`);
		else if (blob === meta.blob) new Notice('Nothing new upstream.');
		else await openCompare(app, { source: follow.url, path: meta.path, blob, branch: head.branch, commit: head.commit, note: file.path });
	} catch (e) {
		fetching.hide();
		new Notice(errorText(e));
	}
}
