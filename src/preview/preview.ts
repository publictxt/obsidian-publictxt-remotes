// Previewing an upstream file before mirroring or forking it (docs/features/preview.md): what a
// preview is of. Pure.

import type { Head } from '../remote/host.ts';
import { isRecord, isSha, repoPath, str } from '../util/validate.ts';

/** What the Preview view shows: an upstream file as it is at a head. */
export interface Preview {
	/** The source's key (`Source.url`). */
	source: string;
	/** The upstream file. */
	path: string;
	/** Its blob at the head. */
	blob: string;
	/** The head it was read at: what a mirror or fork made from the preview records. */
	branch: string;
	commit: string;
	tree: string;
}

/** A preview from a saved view state, or `null` if it isn't one. */
export function readPreview(state: unknown): Preview | null {
	if (!isRecord(state)) return null;
	const [source, path, branch] = [str(state.source), repoPath(state.path), str(state.branch)];
	const { blob, commit, tree } = state;
	if (!source || !path || !branch || !isSha(blob) || !isSha(commit) || !isSha(tree)) return null;
	return { source, path, blob, branch, commit, tree };
}

/** The head a preview was read at. */
export function headOf(p: Preview): Head {
	return { branch: p.branch, commit: p.commit, tree: p.tree };
}
