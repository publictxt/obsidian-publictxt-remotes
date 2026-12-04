// Fixing the links of every fork or mirror (docs/features/links.md#every-fork-or-mirror): what came of each, and the
// report of it all. Pure: the vault side is all-run.ts.

/** What came of fixing one note's links. */
export interface NoteLinks {
	path: string;
	/** Links rewritten, matched ones included. */
	changed: number;
	/** Of those, the broken ones pointed at a note of their name. */
	matched: number;
	/** The broken links no note has the name of, as written. */
	left: string[];
	/** Why it couldn't be done; `null` when it was. */
	error: string | null;
}

/** The report of fixing many notes' links. */
export interface LinkReport {
	/** One line saying what came of it all. */
	summary: string;
	/** The notes with something to say, by path: an error, links changed, or broken links left. */
	notes: NoteLinks[];
}

function plural(n: number, word: string): string {
	return n === 1 ? word : `${word}s`;
}

/** What the notes are: `fork` or `mirror`. */
export type CopyKind = 'fork' | 'mirror';

/** The report of `results`, one per note of `kind`. */
export function linkReport(results: readonly NoteLinks[], kind: CopyKind): LinkReport {
	const done = results.filter((r) => r.error === null);
	const sum = (f: (r: NoteLinks) => number) => done.reduce((n, r) => n + f(r), 0);
	const changed = sum((r) => r.changed);
	const matched = sum((r) => r.matched);
	const left = sum((r) => r.left.length);
	const touched = done.filter((r) => r.changed > 0).length;
	const failed = results.length - done.length;

	const parts: string[] = [];
	if (changed === 0) parts.push(`No links to fix in ${results.length} ${plural(results.length, kind)}.`);
	else parts.push(`Fixed ${changed} ${plural(changed, 'link')} in ${touched} of ${results.length} ${plural(results.length, kind)}${matched ? `, ${matched} by matching` : ''}.`);
	if (left) parts.push(`${left} broken ${plural(left, 'link')} ${left === 1 ? 'has no note of its name' : 'have no note of their name'}.`);
	if (failed) parts.push(`${failed} ${plural(failed, kind)} left as ${failed === 1 ? 'it was' : 'they were'}.`);

	const notes = results.filter((r) => r.error !== null || r.changed > 0 || r.left.length > 0);
	notes.sort((a, b) => a.path.localeCompare(b.path));
	return { summary: parts.join(' '), notes };
}

/** What came of one note, as a line under its path. */
export function noteLine(r: NoteLinks): string {
	if (r.error !== null) return `Left: ${r.error}`;
	const parts: string[] = [];
	if (r.changed) parts.push(`Fixed ${r.changed} ${plural(r.changed, 'link')}${r.matched ? `, ${r.matched} by matching` : ''}.`);
	if (r.left.length) parts.push(`No note of its name: ${r.left.join(', ')}`);
	return parts.join(' ');
}
