// Comparing a copy with upstream (docs/features/compare.md): the Obsidian side of compare.ts. Opens
// a fork or a mirror with the Upstream view beside it, and reads what the view shows. What its
// actions do is the fork's (src/fork/update-run.ts) or the mirror's (src/mirror/update-run.ts).

import { App, Notice, type TFile, type WorkspaceLeaf } from 'obsidian';
import type PublicTxtPlugin from '../main.ts';
import { isFrom } from '../copy/copy.ts';
import { isEdited, type NoteParts } from '../copy/edited.ts';
import { noteParts as parts } from '../copy/run.ts';
import type { DiffStat } from '../remote/host.ts';
import { vaultHost } from '../remote/vault-host.ts';
import { readForkMeta, readMirrorMeta, type ForkMeta, type MirrorMeta } from '../sources/fork-meta.ts';
import type { Follow } from '../sources/follow-note.ts';
import { scanFollows } from '../sources/follows.ts';
import type { Compare } from './compare.ts';

export const VIEW_TYPE_UPSTREAM = 'publictxt-upstream';

/** The pane showing the note at `path`, if one does. By its state, so a tab not yet drawn counts. */
export function leafShowing(app: App, path: string): WorkspaceLeaf | null {
	return app.workspace.getLeavesOfType('markdown').find((l) => l.getViewState().state?.file === path) ?? null;
}

/**
 * Shows the note of `c` and, in a pane to its right, the upstream file: side by side, never two
 * tabs of one group. One Upstream pane is reused. `from`: the pane already showing that upstream
 * file (a preview); it becomes the Upstream pane, so the page stays where it was.
 */
export async function openCompare(app: App, c: Compare, from?: WorkspaceLeaf): Promise<void> {
	const { workspace } = app;
	const file = app.vault.getFileByPath(c.note);
	if (!file) {
		new Notice(`${c.note} is gone.`);
		return;
	}
	if (from) {
		// One Upstream pane: the preview's takes over from any other.
		for (const other of workspace.getLeavesOfType(VIEW_TYPE_UPSTREAM)) if (other !== from) other.detach();
		const open = leafShowing(app, c.note);
		// Open in another group already: it stays there. Else it opens in a new pane to the left,
		// and a tab of it beside the preview's goes: it moved.
		if (!open || open.parent === from.parent) {
			await workspace.createLeafBySplit(from, 'vertical', true).openFile(file);
			open?.detach();
		}
		await showUpstream(app, from, c);
		return;
	}
	let left = leafShowing(app, c.note);
	if (!left) {
		left = workspace.getLeaf(false);
		await left.openFile(file);
	}
	let right = workspace.getLeavesOfType(VIEW_TYPE_UPSTREAM)[0] ?? null;
	// A tab beside the note's would hide one of them: the pane moves to the note's right.
	if (right && right.parent === left.parent) {
		right.detach();
		right = null;
	}
	await showUpstream(app, right ?? workspace.createLeafBySplit(left, 'vertical'), c);
}

async function showUpstream(app: App, leaf: WorkspaceLeaf, c: Compare): Promise<void> {
	await leaf.setViewState({ type: VIEW_TYPE_UPSTREAM, active: true, state: { ...c } });
	await app.workspace.revealLeaf(leaf);
}

/** What the Upstream view shows for a compare. */
export interface CompareInfo {
	follow: Follow;
	/** The upstream file's text. */
	text: string;
	/** Lines changed since the copy was made; `null`: the version it came from can't be read. */
	stat: DiffStat | null;
	/** The version the copy came from, to tell whether it was edited; `null`: can't be read. */
	forked: NoteParts | null;
	/** The copy's text already came from this version: nothing to do. */
	current: boolean;
	/** The copy is a mirror, not a fork: its provenance. Its one action is **Update**. */
	mirror: MirrorMeta | null;
}

/** The copy of `c`, a fork or a mirror, and its text. Throws if it is gone or no longer a copy of that file. */
export async function copyOf(app: App, c: Compare): Promise<{ file: TFile; text: string; meta: ForkMeta | MirrorMeta; mirror: boolean }> {
	const file = app.vault.getFileByPath(c.note);
	if (!file) throw new Error(`${c.note} is gone.`);
	// From the file, not the metadata cache: this also runs as Obsidian starts.
	const text = await app.vault.read(file);
	const { front } = parts(text);
	const fork = readForkMeta(front);
	const meta = fork ?? readMirrorMeta(front);
	if (!meta || meta.path !== c.path) throw new Error(`${c.note} is no longer a copy of ${c.path}.`);
	return { file, text, meta, mirror: fork === null };
}

/** Reads what a compare shows. Throws, in words for the user, when there is nothing to compare. */
export async function loadCompare(plugin: PublicTxtPlugin, c: Compare): Promise<CompareInfo> {
	const { app, data } = plugin;
	const { meta, mirror } = await copyOf(app, c);
	const follow = scanFollows(app).follows.find((f) => f.url === c.source);
	if (!follow || !isFrom(meta, follow)) throw new Error(`The source ${c.note} was ${mirror ? 'mirrored' : 'forked'} from is not followed.`);
	const host = vaultHost(app, data);
	const text = await host.blob(c.source, c.blob);
	const stat = await host.diffStat(c.source, meta.blob, c.blob);
	let forked: NoteParts | null = null;
	try {
		forked = parts(await host.blob(c.source, meta.blob));
	} catch {
		// Gone upstream (history rewritten): the view says it can't tell.
	}
	return { follow, text, stat, forked, current: meta.blob === c.blob, mirror: mirror ? meta : null };
}

/** Whether the copy is edited since it was made, as it is now; `null`: can't tell. */
export async function copyEdited(app: App, c: Compare, info: CompareInfo): Promise<boolean | null> {
	if (!info.forked) return null;
	try {
		return isEdited(parts((await copyOf(app, c)).text), info.forked);
	} catch {
		return null;
	}
}
