import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defused, shownText } from '../src/preview/safe.ts';

const Z = '​';
/** What is seen: the text without its zero-width spaces. */
const seen = (s: string) => s.replaceAll(Z, '');

test('defused: code blocks name no language a plugin handles, wherever they are', () => {
	assert.equal(defused('```dataviewjs\ndv.span(1)\n```'), `\`\`\`${Z}dataviewjs\ndv.span(1)\n\`\`\``);
	assert.equal(defused('~~~ dataview\nLIST\n~~~'), `~~~ ${Z}dataview\nLIST\n~~~`);
	assert.equal(defused('> [!note]\n> ```dataviewjs\n> x\n> ```'), `> [!note]\n> \`\`\`${Z}dataviewjs\n> x\n> \`\`\``);
	assert.equal(defused('- item\n  ```js\n  x\n  ```'), `- item\n  \`\`\`${Z}js\n  x\n  \`\`\``);
	assert.equal(defused('1. ```dataviewjs'), `1. \`\`\`${Z}dataviewjs`);
	// Behind any mix of list and quote markers, however deep.
	assert.equal(defused('- > ```dataviewjs'), `- > \`\`\`${Z}dataviewjs`);
	assert.equal(defused('> 1. > - ````dataviewjs'), `> 1. > - \`\`\`\`${Z}dataviewjs`);
	assert.equal(defused('\t\t```\tdataviewjs'), `\t\t\`\`\`\t${Z}dataviewjs`);
	// A fence that closes, or one with no language, is left.
	assert.equal(defused('```\nx\n```'), '```\nx\n```');
});

test('defused: inline queries are not evaluated', () => {
	assert.equal(defused('Now `$= dv.current()` and `= this.file.name`.'), `Now \`${Z}$= dv.current()\` and \`${Z}= this.file.name\`.`);
	assert.equal(defused('`` $=x ``'), `\`\` ${Z}$=x \`\``);
	assert.equal(defused('plain `code` here'), 'plain `code` here');
});

test('defused: nothing loads from the web', () => {
	assert.equal(defused('![t](https://x.io/p.png)'), `!${Z}[t](https://x.io/p.png)`);
	assert.equal(defused('![t]( <//x.io/p.png> "a")'), `!${Z}[t]( <//x.io/p.png> "a")`);
	assert.equal(defused('![t][logo]\n\n[logo]: https://x.io/p.png'), `!${Z}[t][logo]\n\n[logo]: https://x.io/p.png`);
	assert.equal(defused('<img src="https://x.io/t.gif">'), `<${Z}img src="https://x.io/t.gif">`);
	assert.equal(defused('<iframe src="https://x.io"></iframe>'), `<${Z}iframe src="https://x.io"></iframe>`);
	assert.equal(defused('<span style="background:url(//x.io/t)">a</span>'), `<${Z}span style="background:url(//x.io/t)">a</span>`);
	assert.equal(defused('<style>@import "x.css";</style>'), `<${Z}style>@import "x.css";</style>`);
	assert.equal(defused('<IMG SRC=a.png>'), `<${Z}IMG SRC=a.png>`);
	assert.equal(defused('<!-- x --><?php ?>'), `<${Z}!-- x --><${Z}?php ?>`);
});

test('defused: raw HTML is no way round', () => {
	assert.equal(defused('<pre><code class="language-dataviewjs">x</code></pre>'), `<${Z}pre><${Z}code class="language-dataviewjs">x</code></pre>`);
	assert.equal(defused('<div class="language-dataviewjs">x</div>'), `<${Z}div class="language-dataviewjs">x</div>`);
	assert.equal(defused('<a href="https://x.io" style="background:url(//t)">a</a>'), `<${Z}a href="https://x.io" style="background:url(//t)">a</a>`);
	assert.equal(defused('<span onmouseover="x()">a</span>'), `<${Z}span onmouseover="x()">a</span>`);
});

test('defused: what loads nothing stays as it is', () => {
	const keep = [
		'![local](img/a.png) ![[b.png]] [link](https://x.io) <https://x.io> <me@x.io>',
		'<a href="https://x.io">a</a> <br> <sup>1</sup> <span style="color:red">r</span>',
		'<details><summary>More</summary>text</details>',
		'a < b and c > d, x<y',
	];
	for (const s of keep) assert.equal(defused(s), s);
});

test('defused: what is seen is unchanged', () => {
	const page = '```dataviewjs\nx\n```\n`$=y` ![i](https://x.io/i.png) <iframe src="//x"></iframe> <!-- c -->';
	assert.equal(seen(defused(page)), page);
});

test('shownText: whole, or cut at the limit', () => {
	assert.deepEqual(shownText('abc', 3), { text: 'abc', cut: false });
	assert.deepEqual(shownText('abcd', 3), { text: 'abc', cut: true });
});
