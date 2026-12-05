// Draws a diff (src/compare/diff.ts) as a git client shows one: removed lines red and added green,
// the words that changed in them stronger, unchanged stretches folded until asked for
// (docs/features/compare.md#changes). Inline: one column, line numbers old and new and a sign.
// Side by side: old on the left, new on the right, each with its numbers. Text only: nothing in it
// is rendered, so nothing in it runs or loads.

import { setIcon } from 'obsidian';
import { sideBySide, type DiffLine, type TextDiff } from '../compare/diff.ts';
import type { DiffLayout } from '../sources/schema.ts';

/** Draws `diff` into `parent`, laid out as `layout`. */
export function drawDiff(parent: HTMLElement, diff: TextDiff, layout: DiffLayout): void {
	if (diff.added === 0 && diff.removed === 0) {
		parent.createEl('p', { cls: 'publictxt-quiet', text: 'No differences.' });
		return;
	}
	const grid = parent.createDiv({ cls: `publictxt-diff is-${layout}` });
	const draw = (into: Node, lines: DiffLine[]) => (layout === 'split' ? drawPairs(into, lines) : lines.forEach((l) => drawLine(into, l)));
	for (const row of diff.rows) {
		if (row.kind === 'lines') draw(grid, row.lines);
		else drawFold(grid, row.lines, draw);
	}
}

const SIGN = { same: ' ', removed: '−', added: '+' } as const;

/** One line, inline: its old and new numbers, a sign, its text. */
function drawLine(parent: Node, line: DiffLine): void {
	const row = parent.createDiv({ cls: `publictxt-diff-line is-${line.kind}` });
	row.createSpan({ cls: 'publictxt-diff-num', text: line.old?.toString() ?? '' });
	row.createSpan({ cls: 'publictxt-diff-num', text: line.new?.toString() ?? '' });
	row.createSpan({ cls: 'publictxt-diff-sign', text: SIGN[line.kind] });
	drawText(row, line);
}

/** Lines side by side: each row the old line, then the new, a blank where a side has none. */
function drawPairs(parent: Node, lines: DiffLine[]): void {
	for (const pair of sideBySide(lines)) {
		const row = parent.createDiv({ cls: 'publictxt-diff-line' });
		half(row, pair.old, 'old');
		half(row, pair.new, 'new');
	}
}

/** One side of a side-by-side row: its number, sign and text, colored by what the line is. */
function half(row: HTMLElement, line: DiffLine | null, side: 'old' | 'new'): void {
	const kind = line ? `is-${line.kind}` : 'is-blank';
	row.createSpan({ cls: `publictxt-diff-num ${kind} is-${side}`, text: line?.[side]?.toString() ?? '' });
	row.createSpan({ cls: `publictxt-diff-sign ${kind}`, text: line ? SIGN[line.kind] : '' });
	if (line) drawText(row, line).addClass(kind);
	else row.createSpan({ cls: `publictxt-diff-text ${kind}` });
}

/** A line's text, the words that changed marked. */
function drawText(row: HTMLElement, line: DiffLine): HTMLElement {
	const text = row.createSpan({ cls: 'publictxt-diff-text' });
	for (const s of line.segments) {
		if (s.changed) text.createSpan({ cls: 'publictxt-diff-word', text: s.text });
		else text.appendText(s.text);
	}
	return text;
}

/** Unchanged lines folded away: selected, they are shown in its place. */
function drawFold(parent: HTMLElement, lines: DiffLine[], draw: (into: Node, lines: DiffLine[]) => void): void {
	const fold = parent.createEl('button', { cls: 'publictxt-diff-fold', attr: { 'aria-label': 'Show the unchanged lines' } });
	setIcon(fold.createSpan({ cls: 'publictxt-diff-fold-icon' }), 'unfold-vertical');
	fold.createSpan({ text: `${lines.length} unchanged lines` });
	fold.addEventListener('click', () => {
		const shown = createFragment();
		draw(shown, lines);
		fold.replaceWith(shown);
	});
}
