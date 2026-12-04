import { test } from 'node:test';
import assert from 'node:assert/strict';
import { linkReport, noteLine, type NoteLinks } from '../src/links/report.ts';

const note = (path: string, over: Partial<NoteLinks> = {}): NoteLinks => ({ path, changed: 0, matched: 0, left: [], error: null, ...over });

test('nothing to fix: says so, lists none', () => {
	const r = linkReport([note('a.md'), note('b.md')], 'fork');
	assert.equal(r.summary, 'No links to fix in 2 forks.');
	assert.deepEqual(r.notes, []);
});

test('sums what was done, and lists only forks with something to say, by path', () => {
	const r = linkReport([
		note('z.md', { changed: 3, matched: 1 }),
		note('quiet.md'),
		note('a.md', { changed: 1, left: ['[[Gone]]'] }),
		note('b.md', { left: ['[x](y.md)', '[[Lost]]'] }),
		note('err.md', { error: 'The note changed meanwhile.', changed: 9 }),
	], 'fork');
	assert.equal(r.summary, 'Fixed 4 links in 2 of 5 forks, 1 by matching. 3 broken links have no note of their name. 1 fork left as it was.');
	assert.deepEqual(
		r.notes.map((n) => n.path),
		['a.md', 'b.md', 'err.md', 'z.md'],
	);
});

test('singulars', () => {
	const r = linkReport([note('a.md', { changed: 1, left: ['[[X]]'] }), note('b.md', { error: 'gone' })], 'fork');
	assert.equal(r.summary, 'Fixed 1 link in 1 of 2 forks. 1 broken link has no note of its name. 1 fork left as it was.');
	assert.equal(linkReport([note('a.md')], 'fork').summary, 'No links to fix in 1 fork.');
});

test('a note line: fixed, left, or why not', () => {
	assert.equal(noteLine(note('a', { changed: 2, matched: 1 })), 'Fixed 2 links, 1 by matching.');
	assert.equal(noteLine(note('a', { changed: 1, left: ['[[A]]', '[[B]]'] })), 'Fixed 1 link. No note of its name: [[A]], [[B]]');
	assert.equal(noteLine(note('a', { error: 'It is gone.' })), 'Left: It is gone.');
});

test('mirrors are named so', () => {
	const r = linkReport([note('m.md', { changed: 2 }), note('n.md', { error: 'gone' })], 'mirror');
	assert.equal(r.summary, 'Fixed 2 links in 1 of 2 mirrors. 1 mirror left as it was.');
});
