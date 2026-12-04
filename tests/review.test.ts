import { test } from 'node:test';
import assert from 'node:assert/strict';
import { REVIEW_COMMENT, isWrapped, unwrap, unwrapBody, wrap, wrapBody } from '../src/copy/review.ts';
import { defuse } from '../src/copy/safe.ts';

const pages = [
	'',
	'plain',
	'plain\n',
	'---\ntitle: a\n---\nbody\n',
	'---\r\ntitle: a\r\n---\r\nbody\r\nmore\r\n',
	'---\n---\nempty front matter\n',
	'```dataviewjs\ndv.span(1)\n```\n',
	'``````\nsix\n``````\n',
	'   ```````js\nseven, indented\n   ```````\n',
	'> `````````\n> in a quote: it closes nothing at the top\n',
	`${REVIEW_COMMENT}\nthe comment itself, in a page\n`,
	'no newline at the end',
	'\n\nblank lines first\n',
];

test('unwrap(wrap(x)) is x, exactly', () => {
	for (const page of pages) {
		const wrapped = wrap(page);
		assert.equal(isWrapped(wrapped), true, JSON.stringify(page));
		assert.equal(unwrap(wrapped), page, JSON.stringify(page));
	}
});

test('wrap: front matter stays outside, the body goes in a fence of its own', () => {
	assert.equal(wrap('---\nt: a\n---\nbody'), `---\nt: a\n---\n${REVIEW_COMMENT}\n\`\`\`\`\`made-safe-txt\nbody\n\`\`\`\`\`\n`);
	assert.equal(wrap('body'), `${REVIEW_COMMENT}\n\`\`\`\`\`made-safe-txt\nbody\n\`\`\`\`\`\n`);
});

test('wrapBody: the fence is longer than any run of backticks that could close it', () => {
	assert.match(wrapBody('``````\nx\n``````'), /^.*\n`{7}made-safe-txt\n/);
	assert.match(wrapBody('   ````````\nx'), /^.*\n`{9}made-safe-txt\n/);
	// Four spaces in, or behind a quote marker, closes nothing.
	assert.match(wrapBody('    ````````\n> ``````````'), /^.*\n`{5}made-safe-txt\n/);
	// Tildes can't close a backtick fence.
	assert.match(wrapBody('~~~~~~~~\nx\n~~~~~~~~'), /^.*\n`{5}made-safe-txt\n/);
});

test('wrap: the body is one code block; Templater commands are still in the text, which it runs anyway', () => {
	const page = '---\nt: <% tp.date.now() %>\n---\n```dataviewjs\nx\n```\n`$= dv.current()`\n<script>x</script>\n';
	assert.equal(defuse(wrap(page)).found.templater, 1);
	const body = wrap(page).split('\n');
	assert.equal(body[3], REVIEW_COMMENT);
	assert.equal(body[4], '`````made-safe-txt');
	assert.equal(body.at(-2), '`````');
});

test('unwrap: text that is not wrapped gives null', () => {
	assert.equal(unwrap('plain'), null);
	assert.equal(unwrapBody(`${REVIEW_COMMENT}\n\`\`\`made-safe-txt\nthree backticks: not ours\n\`\`\`\n`), null);
	assert.equal(unwrapBody(`${REVIEW_COMMENT}\n\`\`\`\`\`made-safe-txt\nunclosed\n`), null);
	// Something after the closing fence: edited past the wrapper, so not ours to unwrap.
	assert.equal(unwrapBody(`${REVIEW_COMMENT}\n\`\`\`\`\`made-safe-txt\nx\n\`\`\`\`\`\nafter\n`), null);
	assert.equal(isWrapped('plain'), false);
});

test('unwrap: CRLF line endings in the wrapper are read too', () => {
	const crlf = wrap('---\nt: a\n---\nbody').replace(/\n/g, '\r\n');
	assert.equal(isWrapped(crlf), true);
});
