// A compare (docs/features/compare.md): an upstream file at a head beside a fork or a mirror of
// it. What it is of, and the header's sentences. Pure.

import type { DiffStat } from '../remote/host.ts';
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
