// An upstream page made safe to render before anyone chose to trust it (docs/features/preview.md):
// no plugin runs code from it, and nothing loads from the web. Pure.
//
// Each rewrite puts a zero-width space (· below) where it breaks the form and changes nothing seen: `<·img`
// is text, not a tag; `!·[a](https://…)` is a link, not an image; ```` ```·dataviewjs ```` names
// no language a plugin handles. Seen the same in code too, so the whole text is rewritten
// without telling code from prose: a wrong guess there can't leave anything live.

const ZWSP = '\u200B';

/** Text longer than this is shown as source, cut: rendering it could hang the app. */
export const RENDER_LIMIT = 500_000;

/** Tags kept as HTML: formatting that loads nothing. Their attributes are checked too. */
const SAFE_TAGS = new Set([
	'a', 'abbr', 'b', 'bdi', 'bdo', 'blockquote', 'br', 'caption', 'center', 'cite', 'col', 'colgroup', 'dd', 'del', 'details',
	'dfn', 'div', 'dl', 'dt', 'em', 'font', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr', 'i', 'ins', 'kbd', 'li', 'mark', 'ol', 'p',
	'q', 'rp', 'rt', 'ruby', 's', 'samp', 'small', 'span', 'strike', 'strong', 'sub', 'summary', 'sup', 'table', 'tbody', 'td',
	'tfoot', 'th', 'thead', 'tr', 'tt', 'u', 'ul', 'var', 'wbr',
]);

/** In a tag's attributes: anything fetched from elsewhere, a class a plugin acts on, or an event handler (Obsidian strips those too). */
const RISKY_ATTRS = /(?:[a-z][a-z0-9+.-]*:)?\/\/|url\s*\(|@import|language-|\b(?:src|srcset|data|poster|background|on[a-z]+)\s*=/i;

/** An opening HTML tag: its name, then its attributes. Closing tags stay: alone they do nothing. */
const OPEN_TAG = /<([a-zA-Z][\w-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/g;

/** Comments, doctypes and processing instructions. */
const OTHER_MARKUP = /<(?=[!?])/g;

/** An image whose target is on the web: any scheme with `//`, or `//` alone. */
const REMOTE_IMAGE = /!(?=\[(?:[^\]\\\n]|\\.)*\]\(\s*<?\s*(?:[a-z][a-z0-9+.-]*:)?\/\/)/gi;

/** A reference image, `![alt][id]` or `![alt][]`: its target is elsewhere in the text. */
const REFERENCE_IMAGE = /!(?=\[(?:[^\]\\\n]|\\.)*\]\[)/g;

/**
 * A language after a fence, wherever three backticks or tildes are: not only where a line starts
 * one, so a fence behind any mix of quote and list markers is caught. Elsewhere it changes nothing seen.
 */
const FENCE_INFO = /((?:`{3,}|~{3,})[ \t]*)(?=[^\s`~])/g;

/** Inline code a plugin evaluates: Dataview's `= …` and `$= …` queries. */
const INLINE_QUERY = /(`+[ \t]*)(?=\$?=)/g;

/** `markdown` as it is safe to render: see above. Only for rendering: the source is shown as is. */
export function defused(markdown: string): string {
	return markdown
		.replace(FENCE_INFO, `$1${ZWSP}`)
		.replace(INLINE_QUERY, `$1${ZWSP}`)
		.replace(REMOTE_IMAGE, `!${ZWSP}`)
		.replace(REFERENCE_IMAGE, `!${ZWSP}`)
		.replace(OTHER_MARKUP, `<${ZWSP}`)
		.replace(OPEN_TAG, (tag: string, name: string, attrs: string) => (safeTag(name.toLowerCase(), attrs) ? tag : `<${ZWSP}${tag.slice(1)}`));
}

/** Whether a tag is kept as HTML. A link's own target loads nothing until it is followed. */
function safeTag(name: string, attrs: string): boolean {
	// `<https://…>`, `<me@host>`: autolinks, not tags.
	if (/^[:@]/.test(attrs)) return true;
	if (!SAFE_TAGS.has(name)) return false;
	const rest = name === 'a' ? attrs.replace(/\shref\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '') : attrs;
	return !RISKY_ATTRS.test(rest);
}

/** What of `text` is shown: whole, or cut at `limit` when longer. */
export function shownText(text: string, limit = RENDER_LIMIT): { text: string; cut: boolean } {
	return text.length > limit ? { text: text.slice(0, limit), cut: true } : { text, cut: false };
}
