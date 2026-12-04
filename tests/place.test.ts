import { test } from 'node:test';
import assert from 'node:assert/strict';
import { placeProblem, type PluginFolders } from '../src/copy/place.ts';

const FOLDERS: PluginFolders = { follows: 'follows', clones: 'clones', mirrors: ['community/txt', 'community/notes'] };

test('placeProblem: nothing in the follows or clones folder', () => {
	for (const kind of ['mirror', 'fork'] as const) {
		assert.match(placeProblem('follows/x.md', kind, FOLDERS) ?? '', /holds follow notes/);
		assert.match(placeProblem('Follows/a/x.png', kind, FOLDERS) ?? '', /holds follow notes/);
		assert.match(placeProblem('clones/x.md', kind, FOLDERS) ?? '', /clones of your sources/);
	}
});

test('placeProblem: no fork in a source\'s mirror folder; around them, and mirrors there, are fine', () => {
	assert.match(placeProblem('community/txt/wiki/a.md', 'fork', FOLDERS) ?? '', /community\/txt\/, which holds mirrors/);
	assert.match(placeProblem('Community/Notes/a.md', 'fork', FOLDERS) ?? '', /holds mirrors/);
	assert.equal(placeProblem('community/txt/wiki/a.md', 'mirror', FOLDERS), null);
	assert.equal(placeProblem('community/a.md', 'fork', FOLDERS), null);
	assert.equal(placeProblem('community/txt2/a.md', 'fork', FOLDERS), null);
	assert.equal(placeProblem('followsx/a.md', 'fork', FOLDERS), null);
	assert.equal(placeProblem('notes/a.md', 'fork', FOLDERS), null);
});

test('placeProblem: an empty folder holds nothing back', () => {
	assert.equal(placeProblem('a.md', 'fork', { follows: 'follows', clones: '', mirrors: [''] }), null);
});
