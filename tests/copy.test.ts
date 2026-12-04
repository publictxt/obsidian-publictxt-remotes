import { test } from 'node:test';
import assert from 'node:assert/strict';
import { copiesByPath, copiesOf, copyPaths, firstByPath, inPathOrder, isCopyable, versionsToRead } from '../src/copy/copy.ts';
import type { Fork } from '../src/sources/fork-meta.ts';

const sha = (c: string) => c.repeat(40);
const REPO = 'https://github.com/a/b';
const REMOTE = { url: REPO, name: 'a-b' };

test('isCopyable: Markdown only', () => {
	assert.ok(isCopyable('wiki/a.md'));
	assert.ok(isCopyable('A.MD'));
	assert.ok(!isCopyable('media/x.png'));
	assert.ok(!isCopyable('README'));
});

test('copiesOf: same remote (or repo, for forks without one) and path only', () => {
	const fork = (path: string, remote: string | null, repo: string, from: string): Fork => ({ path, meta: { remote, repo, path: from, blob: sha('1'), branch: null, commit: null, date: null, seen: null } });
	const forks = [
		fork('a.md', 'a-b', REPO, 'wiki/a.md'),
		fork('old.md', null, REPO, 'wiki/a.md'),
		fork('b.md', 'a-b', REPO, 'wiki/b.md'),
		fork('c.md', 'x-y', REPO, 'wiki/a.md'),
		fork('d.md', null, 'https://github.com/x/y', 'wiki/a.md'),
	];
	assert.deepEqual(copiesOf(forks, REMOTE, 'wiki/a.md').map((f) => f.path), ['a.md', 'old.md']);
});

test('copiesByPath, firstByPath, inPathOrder: this source only, in the order given', () => {
	const copy = (path: string, remote: string | null, from: string) => ({ path, meta: { remote, repo: REPO, path: from } });
	// Not in path order: sorting is the caller's.
	const copies = [copy('z.md', 'A-B', 'wiki/b.md'), copy('x.md', 'x-y', 'wiki/a.md'), copy('b.md', 'a-b', 'wiki/a.md'), copy('a.md', null, 'wiki/a.md')];
	assert.deepEqual([...copiesByPath(copies, REMOTE)].map(([p, cs]) => [p, cs.map((c) => c.path)]), [['wiki/b.md', ['z.md']], ['wiki/a.md', ['b.md', 'a.md']]]);
	assert.deepEqual([...firstByPath(copies, REMOTE)].map(([p, c]) => [p, c.path]), [['wiki/b.md', 'z.md'], ['wiki/a.md', 'b.md']]);
	assert.equal(firstByPath(inPathOrder(copies), REMOTE).get('wiki/a.md')?.path, 'a.md');
	assert.equal(copiesByPath([], REMOTE).size, 0);
});

test('copyPaths: the check\'s copies, then those a scan finds of this file, each once', () => {
	const copy = (path: string, remote: string, from: string) => ({ path, meta: { remote, repo: REPO, path: from } });
	const scan = [copy('moved.md', 'a-b', 'wiki/a.md'), copy('a.md', 'a-b', 'wiki/a.md'), copy('b.md', 'a-b', 'wiki/b.md'), copy('x.md', 'x-y', 'wiki/a.md')];
	assert.deepEqual(copyPaths([{ path: 'a.md' }, { path: 'gone.md' }], scan, REMOTE, 'wiki/a.md'), ['a.md', 'gone.md', 'moved.md']);
	assert.deepEqual(copyPaths([], [], REMOTE, 'wiki/a.md'), []);
});

test('versionsToRead: held versions not upstream\'s and not yet read, each once', () => {
	const have = new Map([[sha('1'), 'new'], [sha('2'), 'read']]);
	const copies = [
		{ held: sha('3'), current: sha('1') },
		{ held: sha('1'), current: sha('1') },
		{ held: sha('2'), current: sha('1') },
		{ held: sha('3'), current: sha('4') },
		{ held: sha('5'), current: sha('4') },
	];
	assert.deepEqual(versionsToRead(copies, have), [sha('3'), sha('5')]);
	assert.deepEqual(versionsToRead([], have), []);
});
