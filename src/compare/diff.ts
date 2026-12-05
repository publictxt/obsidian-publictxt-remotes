// A line diff of two texts, as a git client shows one (docs/features/compare.md#changes): changed
// lines with the words that changed marked, a few lines around them, and the long unchanged
// stretches between folded away. Pure.

import { myers, type Edit } from './myers.ts';
import { changedWords, type Segment } from './words.ts';

export type { Segment } from './words.ts';

/** A line of a diff: in both texts, only the old, or only the new. Line numbers count from 1. */
export interface DiffLine {
	kind: 'same' | 'removed' | 'added';
	old: number | null;
	new: number | null;
	segments: Segment[];
}

/** Lines shown, or unchanged lines folded away until asked for. */
export type DiffRow = { kind: 'lines'; lines: DiffLine[] } | { kind: 'folded'; lines: DiffLine[] };

export interface TextDiff {
	rows: DiffRow[];
	added: number;
	removed: number;
}

/** A row of a side-by-side diff: the old line on the left, the new on the right; `null`, a blank. */
export interface LinePair {
	old: DiffLine | null;
	new: DiffLine | null;
}

/**
 * `lines` side by side: an unchanged line beside itself, the lines removed beside the lines added
 * in their place, in order, the shorter side padded with blanks.
 */
export function sideBySide(lines: DiffLine[]): LinePair[] {
	const pairs: LinePair[] = [];
	let n = 0;
	while (n < lines.length) {
		const line = lines[n]!;
		if (line.kind === 'same') {
			pairs.push({ old: line, new: line });
			n++;
			continue;
		}
		const removed: DiffLine[] = [];
		const added: DiffLine[] = [];
		while (lines[n]?.kind === 'removed') removed.push(lines[n++]!);
		while (lines[n]?.kind === 'added') added.push(lines[n++]!);
		for (let k = 0; k < Math.max(removed.length, added.length); k++) pairs.push({ old: removed[k] ?? null, new: added[k] ?? null });
	}
	return pairs;
}

/** Past this many characters together, two texts aren't diffed: it would freeze the app. */
export const DIFF_LIMIT = 2_000_000;
/** Unchanged lines shown on each side of a change. */
const CONTEXT = 3;

/** The lines of `text`, whatever its line endings. A last line break ends the last line, it doesn't start one. */
export function linesOf(text: string): string[] {
	if (text === '') return [];
	const lines = text.replace(/\r\n?/g, '\n').split('\n');
	if (lines[lines.length - 1] === '') lines.pop();
	return lines;
}

/** How `oldText` became `newText`, line by line. `null`: too long to diff (`DIFF_LIMIT`). */
export function diffTexts(oldText: string, newText: string, context = CONTEXT): TextDiff | null {
	if (oldText.length + newText.length > DIFF_LIMIT) return null;
	const a = linesOf(oldText);
	const b = linesOf(newText);
	const ids = new Map<string, number>();
	const id = (l: string) => ids.get(l) ?? (ids.set(l, ids.size), ids.size - 1);
	const edits = slid(myers(a.map(id), b.map(id)), a, b);

	const lines: DiffLine[] = [];
	let [i, j] = [0, 0];
	const same = (end: number) => {
		for (; i < end; i++, j++) lines.push({ kind: 'same', old: i + 1, new: j + 1, segments: [{ text: a[i]!, changed: false }] });
	};
	for (const e of edits) {
		same(e.aStart);
		const oldLines = a.slice(e.aStart, e.aEnd);
		const newLines = b.slice(e.bStart, e.bEnd);
		const words = oldLines.length > 0 && newLines.length > 0 ? changedWords(oldLines, newLines) : null;
		oldLines.forEach((text, n) => lines.push({ kind: 'removed', old: e.aStart + n + 1, new: null, segments: words?.old[n] ?? whole(text) }));
		newLines.forEach((text, n) => lines.push({ kind: 'added', old: null, new: e.bStart + n + 1, segments: words?.new[n] ?? whole(text) }));
		[i, j] = [e.aEnd, e.bEnd];
	}
	same(a.length);
	const added = edits.reduce((n, e) => n + e.bEnd - e.bStart, 0);
	const removed = edits.reduce((n, e) => n + e.aEnd - e.aStart, 0);
	return { rows: folded(lines, context), added, removed };
}

/** A line not marked word by word: all of it is the change, shown by the line's own color. */
function whole(text: string): Segment[] {
	return [{ text, changed: false }];
}

/**
 * Lines added or removed with nothing in their place can often sit higher or lower and say the
 * same: "B\n\n" added between "A\n\n" and "C" is also "\nB\n" added after "A". Each is moved to
 * where it reads best, as git does: ending on a blank line, after one, or else as low as it goes.
 */
function slid(edits: Edit[], a: string[], b: string[]): Edit[] {
	edits.forEach((e, n) => {
		const inserted = e.aStart === e.aEnd;
		if (!inserted && e.bStart !== e.bEnd) return;
		const lines = inserted ? b : a;
		let [start, end] = inserted ? [e.bStart, e.bEnd] : [e.aStart, e.aEnd];
		// Bounds: the edits on either side, on both texts.
		const prev = edits[n - 1];
		const next = edits[n + 1];
		const up = Math.min(inserted ? start - (prev?.bEnd ?? 0) : start - (prev?.aEnd ?? 0), inserted ? e.aStart - (prev?.aEnd ?? 0) : e.bStart - (prev?.bEnd ?? 0));
		const down = Math.min(inserted ? (next?.bStart ?? b.length) - end : (next?.aStart ?? a.length) - end, inserted ? (next?.aStart ?? a.length) - e.aStart : (next?.bStart ?? b.length) - e.bStart);
		let shift = 0;
		while (shift > -up && lines[start + shift - 1] === lines[end + shift - 1]) shift--;
		const lowest = shift;
		let [best, bestScore] = [0, -1];
		for (shift = lowest; ; shift++) {
			const score = (lines[end + shift - 1]?.trim() === '' ? 2 : 0) + (start + shift === 0 || lines[start + shift - 1]?.trim() === '' ? 1 : 0);
			if (score >= bestScore) [best, bestScore] = [shift, score];
			if (shift >= down || lines[start + shift] !== lines[end + shift]) break;
		}
		start += best;
		end += best;
		if (inserted) Object.assign(e, { bStart: start, bEnd: end, aStart: e.aStart + best, aEnd: e.aEnd + best });
		else Object.assign(e, { aStart: start, aEnd: end, bStart: e.bStart + best, bEnd: e.bEnd + best });
	});
	return edits;
}

/** Changed lines with `context` lines around them shown; longer unchanged stretches folded. */
function folded(lines: DiffLine[], context: number): DiffRow[] {
	const shown = lines.map((l) => l.kind !== 'same');
	lines.forEach((l, n) => {
		if (l.kind === 'same') return;
		for (let k = Math.max(0, n - context); k <= Math.min(lines.length - 1, n + context); k++) shown[k] = true;
	});
	const rows: DiffRow[] = [];
	let n = 0;
	while (n < lines.length) {
		const kind = shown[n] ? 'lines' : 'folded';
		let end = n;
		while (end < lines.length && (shown[end] ? 'lines' : 'folded') === kind) end++;
		const run = lines.slice(n, end);
		const last = rows[rows.length - 1];
		// Folding a line or two saves nothing: they are shown.
		if (kind === 'folded' && run.length <= 2) {
			if (last?.kind === 'lines') last.lines.push(...run);
			else rows.push({ kind: 'lines', lines: run });
		} else if (last?.kind === kind) last.lines.push(...run);
		else rows.push({ kind, lines: run });
		n = end;
	}
	return rows;
}
