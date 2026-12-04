// Draws a diff (src/compare/diff.ts) as a git client shows one: line numbers old and new, a sign,
// removed lines red and added green, the words that changed in them stronger, and unchanged
// stretches folded until asked for (docs/features/compare.md#changes). Text only: nothing in it
// is rendered, so nothing in it runs or loads.

import { setIcon } from 'obsidian';
import type { DiffLine, TextDiff } from '../compare/diff.ts';

/** Draws `diff` into `parent`. */
export function drawDiff(parent: HTMLElement, diff: TextDiff): void {
	if (diff.added === 0 && diff.removed === 0) {
		parent.createEl('p', { cls: 'publictxt-quiet', text: 'No differences.' });
		return;
	}
	const grid = parent.createDiv({ cls: 'publictxt-diff' });
	for (const row of diff.rows) {
		if (row.kind === 'lines') for (const line of row.lines) drawLine(grid, line);
		else drawFold(grid, row.lines);
	}
}

const SIGN = { same: ' ', removed: '−', added: '+' } as const;

function drawLine(parent: Node, line: DiffLine): void {
	const row = parent.createDiv({ cls: `publictxt-diff-line is-${line.kind}` });
	row.createSpan({ cls: 'publictxt-diff-num', text: line.old?.toString() ?? '' });
	row.createSpan({ cls: 'publictxt-diff-num', text: line.new?.toString() ?? '' });
	row.createSpan({ cls: 'publictxt-diff-sign', text: SIGN[line.kind] });
	const text = row.createSpan({ cls: 'publictxt-diff-text' });
	for (const s of line.segments) {
		if (s.changed) text.createSpan({ cls: 'publictxt-diff-word', text: s.text });
		else text.appendText(s.text);
	}
}

/** Unchanged lines folded away: selected, they are shown in its place. */
function drawFold(parent: HTMLElement, lines: DiffLine[]): void {
	const fold = parent.createEl('button', { cls: 'publictxt-diff-fold', attr: { 'aria-label': 'Show the unchanged lines' } });
	setIcon(fold.createSpan({ cls: 'publictxt-diff-fold-icon' }), 'unfold-vertical');
	fold.createSpan({ text: `${lines.length} unchanged lines` });
	fold.addEventListener('click', () => {
		const shown = createFragment();
		for (const line of lines) drawLine(shown, line);
		fold.replaceWith(shown);
	});
}
