// Comparing a copy with upstream (docs/features/compare.md): the Obsidian side of compare.ts. Opens
// a fork or a mirror with the Upstream view beside it, and reads what the view shows. What its
// actions do is the fork's (src/fork/update-run.ts) or the mirror's (src/mirror/update-run.ts).

import { App, Notice, type TFile, type WorkspaceLeaf } from 'obsidian';
import type PublicTxtPlugin from '../main.ts';
import { isFrom } from '../copy/copy.ts';
import { isEdited, type NoteParts } from '../copy/edited.ts';
import { noteParts as parts } from '../copy/run.ts';
import type { DiffStat, Head } from '../remote/host.ts';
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
 * Shows the note of `c` where it is open, or in the current pane, and the Upstream view in a group
 * to its right: side by side, never two tabs of one group. One Upstream pane is reused.
 */
export async function openCompare(app: App, c: Compare): Promise<void> {
	const { workspace } = app;
	const file = app.vault.getFileByPath(c.note);
	if (!file) {
		new Notice(`${c.note} is gone.`);
		return;
	}
	let left = leafShowing(app, c.note);
	if (!left) {
		left = workspace.getLeaf(false);
		await left.openFile(file);
	}
	let right = workspace.getLeavesOfType(VIEW_TYPE_UPSTREAM)[0] ?? null;
	// Never two tabs of one group: an Upstream pane beside the note's tabs moves to its right.
	if (right?.parent === left.parent) {
		right.detach();
		right = null;
	}
	right ??= workspace.createLeafBySplit(left, 'vertical');
	await right.setViewState({ type: VIEW_TYPE_UPSTREAM, active: true, state: { ...c } });
	await workspace.revealLeaf(right);
}

/**
 * Compares an upstream file that changed, as a check at `head` found it, with its copy `note`
 * (a fork's latest, or its mirror). Nothing when it is gone upstream or has no copy.
 */
export async function compareChange(app: App, url: string, head: Head, change: { path: string; blob: string | null }, note: string | undefined): Promise<void> {
	if (!note || change.blob === null) return;
	await openCompare(app, { source: url, path: change.path, blob: change.blob, branch: head.branch, commit: head.commit, note });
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
	/** Its text, to show what changed upstream since. */
	forkedText: string | null;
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
	let forkedText: string | null = null;
	try {
		forkedText = await host.blob(c.source, meta.blob);
	} catch {
		// Gone upstream (history rewritten): the view says it can't tell.
	}
	const forked = forkedText === null ? null : parts(forkedText);
	return { follow, text, stat, forked, forkedText, current: meta.blob === c.blob, mirror: mirror ? meta : null };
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
