import { test } from 'node:test';
import assert from 'node:assert/strict';
import { changedText, editedText, readCompare, withoutProvenance, type Compare } from '../src/compare/compare.ts';

const sha = (c: string) => c.repeat(40);

test('readCompare: a whole compare, or nothing', () => {
	const c: Compare = { source: 'local:notes', path: 'wiki/a.md', blob: sha('1'), branch: 'main', commit: sha('2'), note: 'forks/a.md' };
	assert.deepEqual(readCompare({ ...c, extra: 1 }), c);
	assert.equal(readCompare(null), null);
	assert.equal(readCompare({}), null);
	assert.equal(readCompare({ ...c, blob: 'abc' }), null);
	assert.equal(readCompare({ ...c, path: '../a.md' }), null);
	assert.equal(readCompare({ ...c, note: '' }), null);
});

test('the header\'s sentences', () => {
	assert.equal(changedText({ added: 12, removed: 3 }), '12 lines added, 3 removed since you forked.');
	assert.equal(changedText({ added: 1, removed: 0 }), '1 line added, 0 removed since you forked.');
	assert.equal(changedText({ added: 0, removed: 0 }), 'No lines changed since you forked.');
	assert.match(changedText(null), /^Can't tell what changed/);
	assert.equal(editedText(true), 'Your copy is edited.');
	assert.equal(editedText(false), 'Your copy is as you forked it.');
	assert.match(editedText(null), /^Can't tell/);
	assert.equal(changedText({ added: 2, removed: 1 }, true), '2 lines added, 1 removed since you mirrored.');
	assert.equal(editedText(false, true), 'Your mirror is as you mirrored it.');
	assert.equal(editedText(true, true), 'Your mirror is edited.');
});

test('withoutProvenance: the plugin\'s keys go, the note\'s stay', () => {
	const note = '---\ntitle: A\nfork_repo: https://x\nfork_blob: abc\ntags:\n  - t\nmirror_path: a.md\n---\nBody\n';
	assert.equal(withoutProvenance(note), '---\ntitle: A\ntags:\n  - t\n---\nBody\n');
	assert.equal(withoutProvenance('---\nfork_repo: x\nfork_blob: y\n---\nBody\n'), 'Body\n');
	assert.equal(withoutProvenance('Body only\n'), 'Body only\n');
	assert.equal(withoutProvenance('---\nfork_repo:\n- a\n- b\ntitle: T\n---\nB'), '---\ntitle: T\n---\nB');
});
