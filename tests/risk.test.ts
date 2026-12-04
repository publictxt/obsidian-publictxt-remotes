import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkPages, riskOf, runs, runsText, webText } from '../src/copy/risk.ts';

test('runs: what runs asks; web images alone do not', () => {
	assert.equal(runs(riskOf('```dataviewjs\nx\n```')), true);
	assert.equal(runs(riskOf('`$= dv.current()`')), true);
	assert.equal(runs(riskOf('---\nt: <% tp.date.now() %>\n---\nx')), true);
	assert.equal(runs(riskOf('<script>x</script>')), true);
	assert.equal(runs(riskOf('<b onclick="x">a</b>')), true);
	assert.equal(runs(riskOf('![a](https://x.io/p.png)')), false);
	assert.equal(runs(riskOf('```js\nx\n```\n`= this.file.name`')), false);
	assert.equal(runs(riskOf('plain')), false);
});

test('runs: a page not looked through to the end asks, even with nothing found', () => {
	const r = riskOf('plain text', 5);
	assert.equal(r.unchecked, true);
	assert.equal(runs(r), true);
	assert.match(runsText(r, 5).at(-1) ?? '', /first 5 characters/);
});

test('runsText: says what runs, not what loads', () => {
	const lines = runsText(riskOf('```dataviewjs\nx\n```\n![a](https://x.io/p.png)'));
	assert.deepEqual(lines, ['Code a plugin would run: 1 dataviewjs block.']);
});

test('checkPages: the pages to ask about, and those with web images', () => {
	const c = checkPages([
		{ path: 'a.md', text: '<% x %>' },
		{ path: 'b.md', text: '![a](https://x.io/p.png)' },
		{ path: 'c.md', text: 'plain' },
	]);
	assert.deepEqual(c.risky.map((p) => p.path), ['a.md']);
	assert.deepEqual(c.web, ['b.md']);
});

test('webText: names the pages', () => {
	assert.equal(webText([]), null);
	assert.equal(webText(['a.md']), 'a.md loads images or embeds from the web when opened.');
	assert.equal(webText(['a.md', 'b.md']), 'a.md, b.md load images or embeds from the web when opened.');
});
