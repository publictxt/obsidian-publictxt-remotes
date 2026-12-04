import { test } from 'node:test';
import assert from 'node:assert/strict';
import { headOf, readPreview, type Preview } from '../src/preview/preview.ts';

const sha = (c: string) => c.repeat(40);
const P: Preview = { source: 'https://github.com/a/b', path: 'wiki/a.md', blob: sha('1'), branch: 'main', commit: sha('2'), tree: sha('3') };

test('readPreview: a whole preview, or nothing', () => {
	assert.deepEqual(readPreview({ ...P, extra: 1 }), P);
	assert.equal(readPreview(null), null);
	assert.equal(readPreview({}), null);
	assert.equal(readPreview({ ...P, blob: 'abc' }), null);
	assert.equal(readPreview({ ...P, tree: undefined }), null);
	assert.equal(readPreview({ ...P, path: '../a.md' }), null);
	assert.equal(readPreview({ ...P, branch: ' ' }), null);
});

test('headOf: the head a preview was read at', () => {
	assert.deepEqual(headOf(P), { branch: 'main', commit: sha('2'), tree: sha('3') });
});
