// Which words changed inside a block of changed lines (docs/features/compare.md#changes): the
// block's old and new text diffed word by word, so a paragraph, one line in Markdown, shows the
// words that changed, not only that it did. Pure.

import { myers } from './myers.ts';

/** A run of a line's text: changed, or as on the other side. */
export interface Segment {
	text: string;
	changed: boolean;
}

/** Past this many words a side, the block is only shown as changed lines: diffing words would be slow. */
const WORD_LIMIT = 8000;
/** Under this share of text in common, words aren't marked: the lines were rewritten, and marks everywhere would be noise. */
const MIN_COMMON = 0.35;

/** Words, runs of spaces, line breaks, and any other character alone. */
const TOKEN = /[\p{L}\p{N}_]+|[^\S\n]+|\n|[^\p{L}\p{N}_\s]/gu;

/**
 * The segments of each line of `oldLines` and `newLines`, two blocks that replace one another,
 * with the words that changed marked. `null`: not worth marking (too long, or too different).
 */
export function changedWords(oldLines: string[], newLines: string[]): { old: Segment[][]; new: Segment[][] } | null {
	const a = oldLines.join('\n').match(TOKEN) ?? [];
	const b = newLines.join('\n').match(TOKEN) ?? [];
	if (a.length > WORD_LIMIT || b.length > WORD_LIMIT) return null;
	const ids = new Map<string, number>();
	const id = (t: string) => ids.get(t) ?? (ids.set(t, ids.size), ids.size - 1);
	const edits = myers(a.map(id), b.map(id), 2000);

	const aChanged = new Array<boolean>(a.length).fill(false);
	const bChanged = new Array<boolean>(b.length).fill(false);
	for (const e of edits) {
		aChanged.fill(true, e.aStart, e.aEnd);
		bChanged.fill(true, e.bStart, e.bEnd);
	}
	const common = commonLength(a, aChanged);
	const total = (lengthOf(a) + lengthOf(b)) / 2;
	if (total > 0 && common / total < MIN_COMMON) return null;
	absorbSmallGaps(a, aChanged);
	absorbSmallGaps(b, bChanged);
	return { old: toLines(a, aChanged), new: toLines(b, bChanged) };
}

function lengthOf(tokens: string[]): number {
	return tokens.reduce((n, t) => n + t.length, 0);
}

/** Characters left unchanged, spaces and line breaks aside: they match too easily to count. */
function commonLength(tokens: string[], changed: boolean[]): number {
	let n = 0;
	tokens.forEach((t, i) => {
		if (!changed[i] && t.trim() !== '') n += t.length;
	});
	return n;
}

/**
 * A short unchanged run between two changes, only spaces or one punctuation mark, marked as
 * changed with them: "the red car" → "a blue bike" reads as one change, not three.
 */
function absorbSmallGaps(tokens: string[], changed: boolean[]): void {
	let i = 0;
	while (i < tokens.length) {
		if (changed[i] || i === 0 || !changed[i - 1]) {
			i++;
			continue;
		}
		let j = i;
		while (j < tokens.length && !changed[j]) j++;
		const run = tokens.slice(i, j).join('');
		if (j < tokens.length && !run.includes('\n') && (run.trim() === '' || (run.length === 1 && !/[\p{L}\p{N}]/u.test(run)))) {
			changed.fill(true, i, j);
		}
		i = j;
	}
}

/** Tokens back into lines of segments, a line break between lines. */
function toLines(tokens: string[], changed: boolean[]): Segment[][] {
	const lines: Segment[][] = [[]];
	tokens.forEach((t, i) => {
		if (t === '\n') {
			lines.push([]);
			return;
		}
		const line = lines[lines.length - 1]!;
		const last = line[line.length - 1];
		const c = changed[i] ?? false;
		if (last && last.changed === c) last.text += t;
		else line.push({ text: t, changed: c });
	});
	return lines;
}
