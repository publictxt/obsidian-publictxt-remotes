import { test } from 'node:test';
import assert from 'node:assert/strict';
import { myers, type Edit } from '../src/compare/myers.ts';
import { diffTexts, linesOf, sideBySide, type DiffLine } from '../src/compare/diff.ts';
import { changedWords } from '../src/compare/words.ts';

/** `a` with `edits` applied: must give `b`. */
function apply(a: number[], b: number[], edits: Edit[]): number[] {
	const out: number[] = [];
	let i = 0;
	for (const e of edits) {
		out.push(...a.slice(i, e.aStart), ...b.slice(e.bStart, e.bEnd));
		i = e.aEnd;
	}
	return [...out, ...a.slice(i)];
}

/** Lines removed and added on a shortest path, from the longest common subsequence. */
function shortest(a: number[], b: number[]): number {
	const t = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
	for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) t[i]![j] = a[i] === b[j] ? t[i + 1]![j + 1]! + 1 : Math.max(t[i + 1]![j]!, t[i]![j + 1]!);
	return a.length + b.length - 2 * t[0]![0]!;
}

const cost = (edits: Edit[]) => edits.reduce((n, e) => n + e.aEnd - e.aStart + e.bEnd - e.bStart, 0);

/** A small seeded generator, so a failure can be seen again. */
function random(seed: number): () => number {
	return () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
}

test('myers: shortest, in order, applies', () => {
	const r = random(7);
	for (let run = 0; run < 500; run++) {
		const a = Array.from({ length: Math.floor(r() * 30) }, () => Math.floor(r() * 4));
		const b = Array.from({ length: Math.floor(r() * 30) }, () => Math.floor(r() * 4));
		const edits = myers(a, b);
		assert.deepEqual(apply(a, b, edits), b, `${a.join()} → ${b.join()}`);
		assert.equal(cost(edits), shortest(a, b), `${a.join()} → ${b.join()}`);
		edits.forEach((e, n) => {
			const prev = edits[n - 1];
			if (prev) assert.ok(prev.aEnd < e.aStart || prev.bEnd < e.bStart, 'edits touch');
		});
	}
});

test('myers: the same, empty, all new', () => {
	assert.deepEqual(myers([1, 2, 3], [1, 2, 3]), []);
	assert.deepEqual(myers([], []), []);
	assert.deepEqual(myers([], [1, 2]), [{ aStart: 0, aEnd: 0, bStart: 0, bEnd: 2 }]);
	assert.deepEqual(myers([1, 2], []), [{ aStart: 0, aEnd: 2, bStart: 0, bEnd: 0 }]);
});

test('myers: past its cost, a region is replaced whole, still right', () => {
	const a = Array.from({ length: 200 }, (_, i) => i);
	const b = Array.from({ length: 200 }, (_, i) => i + 1000);
	const edits = myers(a, b, 10);
	assert.deepEqual(apply(a, b, edits), b);
	assert.deepEqual(edits, [{ aStart: 0, aEnd: 200, bStart: 0, bEnd: 200 }]);
});

test('myers: a long file, few changes, fast', () => {
	const a = Array.from({ length: 100_000 }, (_, i) => i);
	const b = [...a];
	b.splice(50_000, 1, -1);
	b.splice(10, 0, -2);
	const started = Date.now();
	const edits = myers(a, b);
	assert.ok(Date.now() - started < 1000);
	assert.deepEqual(apply(a, b, edits), b);
	assert.equal(cost(edits), 3);
});

const kinds = (lines: DiffLine[]) => lines.map((l) => `${l.kind[0]}${l.segments.map((s) => (s.changed ? `[${s.text}]` : s.text)).join('')}`);

test('diffTexts: lines, numbers, counts', () => {
	const d = diffTexts('a\nb\nc\n', 'a\nB\nc\nd\n')!;
	assert.equal(d.added, 2);
	assert.equal(d.removed, 1);
	assert.equal(d.rows.length, 1);
	const lines = d.rows[0]!.lines;
	assert.deepEqual(kinds(lines), ['sa', 'rb', 'aB', 'sc', 'ad']);
	assert.deepEqual(lines.map((l) => [l.old, l.new]), [[1, 1], [2, null], [null, 2], [3, 3], [null, 4]]);
});

test('diffTexts: line endings and a last line break don\'t count', () => {
	assert.deepEqual(diffTexts('a\r\nb\r\n', 'a\nb')!.rows.every((r) => r.lines.every((l) => l.kind === 'same')), true);
	assert.deepEqual(linesOf(''), []);
	assert.deepEqual(linesOf('a\n\n'), ['a', '']);
});

test('diffTexts: long unchanged stretches folded, short ones shown', () => {
	const many = (from: number, n: number) => Array.from({ length: n }, (_, i) => `line ${from + i}`);
	const a = [...many(0, 20), 'old', ...many(20, 20)].join('\n');
	const b = [...many(0, 20), 'new', ...many(20, 20)].join('\n');
	const d = diffTexts(a, b)!;
	assert.deepEqual(d.rows.map((r) => [r.kind, r.lines.length]), [['folded', 17], ['lines', 8], ['folded', 17]]);
	// Two changes with four lines between: one block, nothing folded between.
	const c = diffTexts('x\n1\n2\n3\n4\ny', 'X\n1\n2\n3\n4\nY')!;
	assert.deepEqual(c.rows.map((r) => r.kind), ['lines']);
});

test('diffTexts: a paragraph added sits on its blank line', () => {
	const d = diffTexts('A\n\nC\n', 'A\n\nB\n\nC\n')!;
	assert.deepEqual(kinds(d.rows[0]!.lines), ['sA', 's', 'aB', 'a', 'sC']);
	const e = diffTexts('A\n\nB\n\nC\n', 'A\n\nC\n')!;
	assert.deepEqual(kinds(e.rows[0]!.lines), ['sA', 's', 'rB', 'r', 'sC']);
});

test('diffTexts: the words that changed in a paragraph', () => {
	const d = diffTexts('The quick brown fox jumps.\n', 'The quick red fox leaps.\n')!;
	assert.deepEqual(kinds(d.rows[0]!.lines), ['rThe quick [brown] fox [jumps].', 'aThe quick [red] fox [leaps].']);
});

test('diffTexts: too long, not diffed', () => {
	assert.equal(diffTexts('a'.repeat(1_500_000), 'b'.repeat(1_500_000)), null);
});

test('changedWords: rewritten lines aren\'t marked word by word', () => {
	assert.equal(changedWords(['Completely different words here'], ['Nothing at all alike, sorry']), null);
});

test('changedWords: a short gap between changes is one change', () => {
	const w = changedWords(['I drove the red car to town'], ['I drove a blue car to town'])!;
	assert.deepEqual(w.old, [[{ text: 'I drove ', changed: false }, { text: 'the red', changed: true }, { text: ' car to town', changed: false }]]);
});

test('changedWords: lines split and joined keep their own segments', () => {
	const w = changedWords(['one two', 'three'], ['one two three'])!;
	assert.equal(w.old.length, 2);
	assert.equal(w.new.length, 1);
	assert.deepEqual(w.new[0], [{ text: 'one two', changed: false }, { text: ' ', changed: true }, { text: 'three', changed: false }]);
});

test('sideBySide: removed beside added, padded, unchanged beside itself', () => {
	const d = diffTexts('a\nb\nc\nd\n', 'a\nB\nx\ny\nd\n')!;
	const pairs = sideBySide(d.rows[0]!.lines);
	const text = (l: DiffLine | null) => (l ? l.segments.map((s) => s.text).join('') : '·');
	assert.deepEqual(pairs.map((p) => `${text(p.old)}|${text(p.new)}`), ['a|a', 'b|B', 'c|x', '·|y', 'd|d']);
	assert.deepEqual(sideBySide([]), []);
});
