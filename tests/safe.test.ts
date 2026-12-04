import { test } from 'node:test';
import assert from 'node:assert/strict';
import { alertOf, anyFound, defuse, defused, foundText, shownText } from '../src/preview/safe.ts';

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

const found = (s: string) => defuse(s).found;

test('defuse: finds code a plugin runs, by language', () => {
	const f = found('```dataviewjs\na\n```\n> - ```DataviewJS\n```js-engine\n```run-python\n```js\n```dataview\n```mermaid');
	assert.deepEqual([...f.scripts], [['dataviewjs', 2], ['js-engine', 1], ['run-python', 1]]);
});

test('defuse: finds inline JavaScript, not inline queries', () => {
	assert.equal(found('`$= dv.x()` and `= this.file.name` and `` $=y ``').inlineScripts, 2);
});

test('defuse: finds what loads from the web', () => {
	assert.equal(found('![a](https://x.io/a.png) ![b](//x.io/b.png) ![c](c.png)').web, 2);
	assert.equal(found('<img src="https://x.io/t.gif"> <span style="background:url(//t)">a</span> <img src="a.png">').web, 2);
	// A reference image loads from the web only when its definition is there.
	assert.equal(found('![a][web] ![b][Local] ![Web][]\n\n[web]: https://x.io/a.png\n[local]: b.png').web, 2);
	// Links, plain and in HTML, load nothing until followed.
	assert.equal(found('[x](https://x.io) <https://x.io> <a href="https://x.io">x</a>').web, 0);
});

test('defuse: finds HTML that runs or embeds, each once', () => {
	const f = found('<script>x</script><IFRAME src="a"></iframe><iframe></iframe><span onclick="x()">a</span><b onmouseover=y>b</b><form>');
	assert.deepEqual(f.active, ['event handlers', 'form', 'iframe', 'script']);
});

test('defuse: finds Templater commands, front matter too', () => {
	assert.equal(found('---\ncreated: <% tp.date.now() %>\n---\n<%* await x() %> <%- y %>').templater, 3);
});

test('defuse: a plain page has nothing to tell', () => {
	const f = found('# Title\n\n```js\nconst a = 1;\n```\n\n`code` <br> <sup>1</sup> ![i](img.png) [l](https://x.io) a < b');
	assert.equal(anyFound(f), false);
	assert.deepEqual(foundText(f), []);
});

test('foundText: a sentence each, counted', () => {
	const f = found('```dataviewjs\n```\n```dataviewjs\n```\n```js-engine\n```\n`$=x` <script></script> ![a](https://x/a.png) <% y %>');
	assert.deepEqual(foundText(f), [
		'Code a plugin would run: 2 dataviewjs blocks, 1 js-engine block.',
		'Inline JavaScript a plugin would run: 1 query ($=).',
		'Templater commands: 1 (<% %>). Templater can run them when a note is made from this page.',
		'HTML that runs or embeds: script.',
		'1 image or embed from the web.',
	]);
});

test('alertOf: nothing found in a text looked through to the end, no alert', () => {
	assert.equal(alertOf(found('# Plain'), 7, 10), null);
	assert.equal(alertOf(found('# Plain'), 10, 10), null);
});

test('alertOf: what was found, under its title', () => {
	assert.deepEqual(alertOf(found('<script></script>'), 17, 100), { title: 'This page holds content that runs or loads', lines: ['HTML that runs or embeds: script.'] });
});

test('alertOf: not looked through to the end, an alert even with nothing found', () => {
	const unchecked = 'Only the first 10 characters were checked: the rest may hold more.';
	assert.deepEqual(alertOf(found('# Plain'), 11, 10), { title: 'This page was not checked to the end', lines: [unchecked] });
	assert.deepEqual(alertOf(found('<script>'), 11, 10), { title: 'This page holds content that runs or loads', lines: ['HTML that runs or embeds: script.', unchecked] });
	assert.match(alertOf(found(''), 6_000_000)?.lines[0] ?? '', /first 5,000,000 characters/);
});
