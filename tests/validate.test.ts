import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isRepoFilePath, vaultFolderInput, vaultPathProblem } from '../src/util/validate.ts';

/** A config folder as `Vault#configDir` gives it: any name the user chose. */
const CONFIG = '.vault-config';

test('isRepoFilePath: no empty, ., .. or .git part, and no backslash', () => {
	for (const ok of ['a.md', 'wiki/a b.md', '.github/x.md', 'a/..b/c.md', 'x.gitignore']) assert.equal(isRepoFilePath(ok), true, ok);
	for (const bad of ['', '../x.png', 'a/../../x', './a', 'a//b', '/a', 'a/', '.git/config', 'a/.GIT/hooks/x', '..\\x.png', 'a\\b']) {
		assert.equal(isRepoFilePath(bad), false, bad);
	}
});

test('vaultFolderInput: spaces and end slashes dropped, \'\' the root; no empty, . or .. part, no backslash', () => {
	assert.equal(vaultFolderInput(' /notes/forks/ '), 'notes/forks');
	assert.equal(vaultFolderInput(''), '');
	assert.equal(vaultFolderInput('//'), '');
	assert.equal(vaultFolderInput('.clones'), '.clones');
	assert.equal(vaultFolderInput('a..b/c'), 'a..b/c');
	for (const bad of ['..', '../x', 'a/../b', 'a/./b', 'a//b', '..\\x', 'a\\b']) assert.equal(vaultFolderInput(bad), null, bad);
});

test('vaultPathProblem: inside the vault, outside hidden folders and the config folder', () => {
	for (const ok of ['a.md', 'community/src/wiki/a.png', 'notes/b..md', 'a.b/c.png']) assert.equal(vaultPathProblem(ok, CONFIG), null, ok);
	for (const out of ['../x.png', 'community/src/../../../x.png', './a.md', 'a//b.md', '/a.md', 'a\\..\\b.md']) {
		assert.match(vaultPathProblem(out, CONFIG) ?? '', /isn't a path in the vault/, out);
	}
	assert.match(vaultPathProblem(`${CONFIG}/plugins/x/main.js`, CONFIG) ?? '', /config folder/);
	assert.match(vaultPathProblem('my-config/snippets/x.css', 'my-config') ?? '', /config folder/);
	assert.match(vaultPathProblem('notes/.hidden/a.png', CONFIG) ?? '', /hidden/);
	assert.match(vaultPathProblem('.trash/a.md', CONFIG) ?? '', /hidden/);
});
