// Updating a fork from upstream (docs/features/fork-update.md): the names, provenance and
// sentences its actions need. Pure.

import type { Head } from '../remote/host.ts';
import type { ForkMeta } from '../sources/fork-meta.ts';
import { localIso } from '../util/time.ts';

/**
 * Where upstream is written beside the note at `notePath`: its name with any ` (up-nn)` ending
 * dropped, then ` (up-01)`, ` (up-02)`, … the first that is free. So `a (up-01).md` gives
 * `a (up-02).md`, not `a (up-01) (up-01).md`.
 */
export function alongsidePath(notePath: string, taken: (p: string) => boolean): string {
	const stem = notePath.replace(/\.md$/i, '').replace(/ \(up-\d+\)$/, '');
	for (let n = 1; ; n++) {
		const p = `${stem} (up-${String(n).padStart(2, '0')}).md`;
		if (!taken(p)) return p;
	}
}

/** A fork's provenance after its text is replaced by `blob` at `head`: where it came from stays, nothing is left to see. */
export function updatedMeta(old: ForkMeta, head: Pick<Head, 'branch' | 'commit'>, blob: string, now: Date): ForkMeta {
	return { remote: old.remote, repo: old.repo, path: old.path, branch: head.branch, commit: head.commit, blob, date: localIso(now), seen: null };
}

/** What updating the selected forks came to: each note's vault path, under what happened to it. */
export interface ForksUpdated {
	/** Overwritten with upstream's version. */
	updated: string[];
	/** Left: edited since forked. */
	edited: string[];
	/** Left: can't tell whether it was edited (the forked version can't be read). */
	unknown: string[];
	/** Left: it went wrong. One line each, with the reason. */
	failed: string[];
}

export function noForksUpdated(): ForksUpdated {
	return { updated: [], edited: [], unknown: [], failed: [] };
}

/** Whether a file's copies are all dealt with after an update: nothing left, nothing failed. */
export function forksSettled(r: ForksUpdated): boolean {
	return !r.edited.length && !r.unknown.length && !r.failed.length;
}

/** How updating the selected forks from the source `from` went, as a notice: its first line, then what is left. */
export function forksUpdatedText(from: string, r: ForksUpdated): { text: string; left: boolean } {
	const n = r.updated.length;
	const lines = [`Updated ${n} ${n === 1 ? 'fork' : 'forks'} from ${from}.`];
	if (r.edited.length) lines.push('Edited since forked, so left as they are:', ...r.edited);
	if (r.unknown.length) lines.push('Can\'t tell whether edited, so left as they are:', ...r.unknown);
	if (r.edited.length || r.unknown.length) lines.push('Compare one to choose what to do with it.');
	if (r.failed.length) lines.push('Not updated:', ...r.failed);
	return { text: lines.join('\n'), left: lines.length > 1 };
}
