// A compare (docs/features/compare.md): an upstream file at a head beside a fork or a mirror of
// it. What it is of, and the header's sentences. Pure.

import type { DiffStat } from '../remote/host.ts';
import { PROVENANCE_KEYS } from '../sources/fork-meta.ts';
import { isRecord, isSha, repoPath, str } from '../util/validate.ts';

/** What a compare shows: an upstream file as it is at a head, beside one note copied from it: a fork or a mirror. */
export interface Compare {
	/** The source's key (`Source.url`). */
	source: string;
	/** The upstream file (`fork_path`). */
	path: string;
	/** Its blob at the head. */
	blob: string;
	/** The head it was read at: what an overwrite or an alongside note records. */
	branch: string;
	commit: string;
	/** The vault path of the copy it is compared with. */
	note: string;
}

/** A compare from a saved view state, or `null` if it isn't one. */
export function readCompare(state: unknown): Compare | null {
	if (!isRecord(state)) return null;
	const [source, path, branch, note] = [str(state.source), repoPath(state.path), str(state.branch), str(state.note)];
	const { blob, commit } = state;
	if (!source || !path || !branch || !note || !isSha(blob) || !isSha(commit)) return null;
	return { source, path, blob, branch, commit, note };
}

/** How far upstream has moved since the fork (or, `mirrored`, the mirror), as a sentence. `null`: the version copied can't be read. */
export function changedText(stat: DiffStat | null, mirrored = false): string {
	const verb = mirrored ? 'mirrored' : 'forked';
	if (!stat) return `Can't tell what changed: the version you ${verb} is gone upstream.`;
	if (stat.added === 0 && stat.removed === 0) return `No lines changed since you ${verb}.`;
	const lines = (n: number) => `${n} ${n === 1 ? 'line' : 'lines'}`;
	return `${lines(stat.added)} added, ${stat.removed} removed since you ${verb}.`;
}

/** Whether the copy (or, `mirrored`, the mirror) was edited, as a sentence. `null`: can't tell. */
export function editedText(edited: boolean | null, mirrored = false): string {
	const copy = mirrored ? 'mirror' : 'copy';
	if (edited === null) return `Can't tell whether your ${copy} is edited.`;
	return edited ? `Your ${copy} is edited.` : `Your ${copy} is as you ${mirrored ? 'mirrored' : 'forked'} it.`;
}

/**
 * A copy's text without the keys the plugin wrote into its front matter (`fork_*`, `mirror_*`), so
 * a diff with upstream shows only the note's own changes. Front matter left empty goes too.
 */
export function withoutProvenance(text: string): string {
	const m = /^---\r?\n([\s\S]*?\r?\n)?---[^\S\r\n]*(\r?\n|$)/.exec(text);
	if (!m) return text;
	const kept: string[] = [];
	let dropping = false;
	for (const line of (m[1] ?? '').split(/(?<=\n)/)) {
		const key = /^([^\s:#-][^:]*):/.exec(line)?.[1]?.trim();
		// A key's own lines: indented, or list items under it.
		if (key === undefined && dropping && /^(\s|- |-$)/.test(line)) continue;
		dropping = key !== undefined && PROVENANCE_KEYS.includes(key);
		if (!dropping) kept.push(line);
	}
	const rest = text.slice(m[0].length);
	return kept.some((l) => l.trim() !== '') ? `---\n${kept.join('')}---\n${rest}` : rest;
}
