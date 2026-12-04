import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_DATA, normalizeData, normalizeSource } from '../src/sources/schema.ts';

const B = '0123456789abcdef0123456789abcdef01234567';

test('garbage in, defaults out', () => {
	for (const v of [undefined, null, 1, 'x', [], {}]) {
		assert.deepEqual(normalizeData(v), DEFAULT_DATA);
	}
});

test('normalizeSource: canonical, defaults filled, paths cleaned, invalid dropped', () => {
	assert.deepEqual(
		normalizeSource({ url: 'https://github.com/a/b.git', include: ['/wiki', 'notes/', 'wiki/', '../x', 3], watch: ['wiki/x.md'], extra: 1 }),
		{ url: 'https://github.com/a/b', branch: null, include: ['wiki/', 'notes/'], followTags: [], folder: null, listMirrors: null, listForks: null },
	);
	assert.deepEqual(
		normalizeSource({ url: 'https://github.com/c/d', branch: ' main ', folder: '/forks/c/' }),
		{ url: 'https://github.com/c/d', branch: 'main', include: [], followTags: [], folder: 'forks/c', listMirrors: null, listForks: null },
	);
	assert.equal(normalizeSource({ url: 'not a url' }), null);
});

test('state: keys canonical, invalid values dropped, old sources key dropped', () => {
	const d = normalizeData({
		sources: [{ url: 'https://github.com/a/b' }],
		state: {
			'https://GITHUB.com/a/b.git': { seenCommit: B, checkedAt: '2026-11-03T10:00:00+02:00', watched: { 'x.md': B, 'y.md': 'nope' } },
			'not a url': { seenCommit: B },
		},
	});
	assert.deepEqual(d.state, {
		'https://github.com/a/b': { seenCommit: B, checkedAt: '2026-11-03T10:00:00+02:00' },
	});
	assert.equal('sources' in d, false);
});

test('local sources: state under local keys; folders by valid name, as absolute paths', () => {
	const st = { seenCommit: B, checkedAt: null };
	const d = normalizeData({
		state: { 'local:notes': st, 'local:a/b': st },
		localPaths: { notes: '/home/me/notes/', 'a/b': '/x', rel: 'notes', gone: 3 },
	});
	assert.deepEqual(Object.keys(d.state), ['local:notes']);
	assert.deepEqual(d.localPaths, { notes: '/home/me/notes' });
	assert.equal(normalizeSource({ local: true }, 'notes')?.url, 'local:notes');
	assert.equal(normalizeSource({ local: true }), null);
});

test('folders trimmed of slashes; clonesFolder and gitPath never empty', () => {
	const d = normalizeData({ communityFolder: '/Community/', forkFolder: '/notes/forks/', remotesRoot: 'old', clonesFolder: '/', gitPath: ' /usr/bin/git ' });
	assert.equal(d.communityFolder, 'Community');
	assert.equal(d.forkFolder, 'notes/forks');
	assert.ok(!('remotesRoot' in d));
	assert.equal(normalizeData({}).communityFolder, 'community');
	assert.equal(normalizeData({}).forkFolder, '');
	assert.equal(normalizeData({ communityFolder: '' }).communityFolder, '');
	assert.equal(normalizeData({ communityFolder: '/' }).communityFolder, '');
	assert.equal(d.clonesFolder, '.clones');
	assert.equal(d.gitPath, '/usr/bin/git');
	assert.equal(d.matchFolders, true);
	assert.equal(normalizeData({ matchFolders: false }).matchFolders, false);
	assert.equal(normalizeData({ matchFolders: 'no' }).matchFolders, true);
	assert.equal(d.listForks, false);
	assert.equal(normalizeData({ listForks: true }).listForks, true);
	assert.equal(d.listMirrors, false);
	assert.deepEqual([normalizeData({ listMirrors: true })].map((x) => [x.listMirrors, x.listForks]), [[true, false]]);
	assert.equal(normalizeData({ clonesFolder: 'x/clones/' }).clonesFolder, 'x/clones');
});

test('a folder that isn\'t a vault folder takes the default: nothing goes outside the vault', () => {
	const d = normalizeData({ communityFolder: '../..', forkFolder: 'a/../../b', clonesFolder: '..\\..\\x' });
	assert.equal(d.communityFolder, 'community');
	assert.equal(d.forkFolder, '');
	assert.equal(d.clonesFolder, '.clones');
	assert.equal(normalizeData({ clonesFolder: './x' }).clonesFolder, '.clones');
	assert.equal(normalizeSource({ url: 'https://github.com/a/b', folder: '../../outside' })?.folder, null);
	assert.equal(normalizeSource({ url: 'https://github.com/a/b', folder: 'a//b' })?.folder, null);
});

test('checkFrom: local or remote, only for a name with a folder here', () => {
	const d = normalizeData({ localPaths: { a: '/a', b: '/b', c: '/c' }, checkFrom: { a: 'remote', b: 'local', c: 'network', gone: 'remote' } });
	assert.deepEqual(d.checkFrom, { a: 'remote', b: 'local' });
});
