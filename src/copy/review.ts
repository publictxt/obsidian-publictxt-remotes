// A fork for review (docs/features/copy-safety.md#fork-for-review): the page wrapped whole in a
// fence, exactly as upstream wrote it, so no plugin runs it; unwrapped, it is that text again. Pure.

/** The line before the fence: what the note is, and how to make it one. */
export const REVIEW_COMMENT = '<!-- Forked as plain text to review: remove these fence lines to make it a note. -->';

/** The fence's language: one no plugin handles. */
export const REVIEW_LANG = 'made-safe-txt';

/** A first line `---`, up to the next line `---`, that line included. */
const FRONT = /^\uFEFF?---\r?\n(?:.*\r?\n)*?---[ \t]*(?:\r?\n|$)/;

/** A line that could close a backtick fence: up to three spaces in, then backticks. */
const BACKTICKS_AT_START = /^ {0,3}(`+)/gm;

/** The wrapped body: the comment, a fence, the text, the same fence closing it, last. */
const WRAPPED = new RegExp(`^${escaped(REVIEW_COMMENT)}\\r?\\n(\`{5,})${REVIEW_LANG}\\r?\\n([\\s\\S]*)\\r?\\n\\1[ \\t]*(?:\\r?\\n)?$`);

function escaped(s: string): string {
	return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** `text` as front matter (its closing line included; `''`: none) and the rest. */
export function splitFront(text: string): { front: string; body: string } {
	const m = FRONT.exec(text);
	if (!m) return { front: '', body: text };
	const front = m[0].endsWith('\n') ? m[0] : `${m[0]}\n`;
	return { front, body: text.slice(m[0].length) };
}

/** A fence nothing in `body` closes: five backticks, or one more than the longest run at a line start. */
function fenceFor(body: string): string {
	let longest = 0;
	for (const m of body.matchAll(BACKTICKS_AT_START)) longest = Math.max(longest, m[1]?.length ?? 0);
	return '`'.repeat(Math.max(5, longest + 1));
}

/** `body` wrapped for review. */
export function wrapBody(body: string): string {
	const fence = fenceFor(body);
	return `${REVIEW_COMMENT}\n${fence}${REVIEW_LANG}\n${body}\n${fence}\n`;
}

/** The body inside the wrapper, exactly; `null` if `body` isn't wrapped. */
export function unwrapBody(body: string): string | null {
	const m = WRAPPED.exec(body);
	return m ? (m[2] ?? '') : null;
}

/** `text` wrapped for review, its front matter left outside: the provenance keys go there. */
export function wrap(text: string): string {
	const { front, body } = splitFront(text);
	return front + wrapBody(body);
}

/** `text` with its body unwrapped; `null` if it isn't wrapped. Front matter is kept as it is. */
export function unwrap(text: string): string | null {
	const { front, body } = splitFront(text);
	const inner = unwrapBody(body);
	return inner === null ? null : front + inner;
}

/** Whether the note's text is wrapped for review: told by the text, not the key, so a key left after unwrapping by hand does no harm. */
export function isWrapped(text: string): boolean {
	return unwrapBody(splitFront(text).body) !== null;
}
