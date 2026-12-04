// An upstream page made safe to render before anyone chose to trust it (docs/features/preview.md):
// no plugin runs code from it, and nothing loads from the web. And what it holds that isn't safe,
// for the view to say so. Pure.
//
// Each rewrite puts a zero-width space (· below) where it breaks the form and changes nothing seen: `<·img`
// is text, not a tag; `!·[a](https://…)` is a link, not an image; ```` ```·dataviewjs ```` names
// no language a plugin handles. Seen the same in code too, so the whole text is rewritten
// without telling code from prose: a wrong guess there can't leave anything live.

const ZWSP = '​';

/** Text longer than this is shown as source, cut: rendering it could hang the app. */
export const RENDER_LIMIT = 500_000;

/** Only this much of a text is looked through for what isn't safe: a scan takes about 16 ms a million characters. */
export const SCAN_LIMIT = 5_000_000;

/** Tags kept as HTML: formatting that loads nothing. Their attributes are checked too. */
const SAFE_TAGS = new Set([
	'a', 'abbr', 'b', 'bdi', 'bdo', 'blockquote', 'br', 'caption', 'center', 'cite', 'col', 'colgroup', 'dd', 'del', 'details',
	'dfn', 'div', 'dl', 'dt', 'em', 'font', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr', 'i', 'ins', 'kbd', 'li', 'mark', 'ol', 'p',
	'q', 'rp', 'rt', 'ruby', 's', 'samp', 'small', 'span', 'strike', 'strong', 'sub', 'summary', 'sup', 'table', 'tbody', 'td',
	'tfoot', 'th', 'thead', 'tr', 'tt', 'u', 'ul', 'var', 'wbr',
]);

/** Tags that run, embed or submit something: told, not only kept from rendering. */
const ACTIVE_TAGS = new Set(['applet', 'base', 'button', 'embed', 'form', 'frame', 'frameset', 'iframe', 'input', 'link', 'meta', 'object', 'portal', 'script', 'select', 'style', 'svg', 'textarea']);

/** Code block languages a plugin runs as code, not only shows: Dataview, Datacore, JS Engine, Meta Bind, Execute Code. */
const RUNS_CODE = /^(?:dataviewjs|datacore(?:js|jsx|ts|tsx)|js-engine(?:-debug)?|meta-bind-js-view|run-[\w+#-]+)$/i;

/** A URL fetched from elsewhere: any scheme with `//`, or `//` alone. */
const REMOTE = /(?:[a-z][a-z0-9+.-]*:)?\/\//i;

/** In a tag's attributes: what is fetched from elsewhere. */
const FETCHES = new RegExp(`${REMOTE.source}|url\\s*\\(|@import`, 'i');

/** In a tag's attributes: anything fetched, a class a plugin acts on, or an event handler (Obsidian strips those too). */
const RISKY_ATTRS = new RegExp(`${FETCHES.source}|language-|\\b(?:src|srcset|data|poster|background|on[a-z]+)\\s*=`, 'i');

/** An event handler attribute. */
const HANDLER = /(?:^|\s)on[a-z]+\s*=/i;

/** An opening HTML tag: its name, then its attributes. Closing tags stay: alone they do nothing. */
const OPEN_TAG = /<([a-zA-Z][\w-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/g;

/** Comments, doctypes and processing instructions. */
const OTHER_MARKUP = /<(?=[!?])/g;

/** An image whose target is on the web. */
const REMOTE_IMAGE = new RegExp(`!(?=\\[(?:[^\\]\\\\\\n]|\\\\.)*\\]\\(\\s*<?\\s*${REMOTE.source})`, 'gi');

/** A reference image, `![alt][id]` or `![alt][]`: its target is elsewhere in the text. */
const REFERENCE_IMAGE = /!(?=\[((?:[^\]\\\n]|\\.)*)\]\[([^\]\n]*)\])/g;

/** A link reference definition to the web, `[id]: https://…`: the ids reference images may load. */
const REMOTE_DEFINITION = new RegExp(`^[ \\t]{0,3}\\[([^\\]\\n]+)\\]:[ \\t]*<?${REMOTE.source}`, 'gim');

/**
 * A language after a fence, wherever three backticks or tildes are: not only where a line starts
 * one, so a fence behind any mix of quote and list markers is caught. Elsewhere it changes nothing seen.
 */
const FENCE_INFO = /((?:`{3,}|~{3,})[ \t]*)(?=([^\s`~]+))/g;

/** Inline code a plugin evaluates: Dataview's `= …` queries and `$= …` JavaScript. */
const INLINE_QUERY = /(`+[ \t]*)(?=(\$?)=)/g;

/** Templater commands. Shown as text here; Templater may run them in a note made from the page. */
const TEMPLATER = /<%[*_-]?/g;

/** What a page holds that isn't safe once it is a note: what the preview defused, and Templater commands. */
export interface Found {
	/** Code blocks a plugin runs, by language → how many. */
	scripts: Map<string, number>;
	/** Inline JavaScript, `$= …`. */
	inlineScripts: number;
	/** Templater commands, `<% … %>`. */
	templater: number;
	/** Images and HTML that would load from the web. */
	web: number;
	/** HTML that runs, embeds or submits: tag names, and `event handlers`, each once, sorted. */
	active: string[];
}

/** Whether anything was found. */
export function anyFound(f: Found): boolean {
	return f.scripts.size > 0 || f.inlineScripts > 0 || f.templater > 0 || f.web > 0 || f.active.length > 0;
}

/** `markdown` as it is safe to render, and what was found in it. Only for rendering: the source is shown as is. */
export function defuse(markdown: string): { text: string; found: Found } {
	const scripts = new Map<string, number>();
	const active = new Set<string>();
	let inlineScripts = 0;
	let web = 0;
	const remoteIds = new Set([...markdown.matchAll(REMOTE_DEFINITION)].map((m) => refId(m[1] ?? '')));
	const text = markdown
		.replace(FENCE_INFO, (_m, fence: string, lang: string) => {
			if (RUNS_CODE.test(lang)) scripts.set(lang.toLowerCase(), (scripts.get(lang.toLowerCase()) ?? 0) + 1);
			return `${fence}${ZWSP}`;
		})
		.replace(INLINE_QUERY, (_m, open: string, js: string) => {
			if (js) inlineScripts++;
			return `${open}${ZWSP}`;
		})
		.replace(REMOTE_IMAGE, () => (web++, `!${ZWSP}`))
		.replace(REFERENCE_IMAGE, (_m, alt: string, id: string) => {
			if (remoteIds.has(refId(id || alt))) web++;
			return `!${ZWSP}`;
		})
		.replace(OTHER_MARKUP, `<${ZWSP}`)
		.replace(OPEN_TAG, (tag: string, tagName: string, attrs: string) => {
			const name = tagName.toLowerCase();
			if (isAutolink(attrs)) return tag;
			const rest = withoutHref(name, attrs);
			if (ACTIVE_TAGS.has(name)) active.add(name);
			if (HANDLER.test(rest)) active.add('event handlers');
			if (FETCHES.test(rest)) web++;
			return SAFE_TAGS.has(name) && !RISKY_ATTRS.test(rest) ? tag : `<${ZWSP}${tag.slice(1)}`;
		});
	const templater = [...markdown.matchAll(TEMPLATER)].length;
	return { text, found: { scripts, inlineScripts, templater, web, active: [...active].sort() } };
}

/** `markdown` as it is safe to render. */
export function defused(markdown: string): string {
	return defuse(markdown).text;
}

/** `<https://…>`, `<me@host>`: autolinks, not tags. */
function isAutolink(attrs: string): boolean {
	return /^[:@]/.test(attrs);
}

/** A link's own target loads nothing until it is followed: its `href` is left out of the checks. */
function withoutHref(name: string, attrs: string): string {
	return name === 'a' ? attrs.replace(/\shref\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '') : attrs;
}

/** A link reference's id as Markdown matches it: case and runs of spaces don't count. */
function refId(id: string): string {
	return id.trim().replace(/\s+/g, ' ').toLowerCase();
}

/** What was found, a sentence each, for the alert. Empty when nothing was. */
export function foundText(f: Found): string[] {
	const lines: string[] = [];
	const n = (k: number, one: string, many: string) => `${k} ${k === 1 ? one : many}`;
	if (f.scripts.size) {
		const each = [...f.scripts].sort(([a], [b]) => (a < b ? -1 : 1)).map(([lang, k]) => n(k, `${lang} block`, `${lang} blocks`));
		lines.push(`Code a plugin would run: ${each.join(', ')}.`);
	}
	if (f.inlineScripts) lines.push(`Inline JavaScript a plugin would run: ${n(f.inlineScripts, 'query', 'queries')} ($=).`);
	if (f.templater) lines.push(`Templater commands: ${f.templater} (<% %>). Templater can run them when a note is made from this page.`);
	if (f.active.length) lines.push(`HTML that runs or embeds: ${f.active.join(', ')}.`);
	if (f.web) lines.push(`${n(f.web, 'image or embed', 'images or embeds')} from the web.`);
	return lines;
}

/** The alert a view shows: a title, then a sentence each. */
export interface Alert {
	title: string;
	lines: string[];
}

/**
 * The alert for a text of which the first `SCAN_LIMIT` characters were looked through: what was
 * found, and whether `length` was more than that. Not all looked through, there is an alert even
 * when nothing was found: the rest may hold anything. `null`: nothing to tell.
 */
export function alertOf(found: Found, length: number, limit = SCAN_LIMIT): Alert | null {
	const lines = foundText(found);
	const unchecked = length > limit;
	if (unchecked) lines.push(`Only the first ${limit.toLocaleString('en-US')} characters were checked: the rest may hold more.`);
	if (!lines.length) return null;
	return { title: anyFound(found) ? 'This page holds content that runs or loads' : 'This page was not checked to the end', lines };
}

/** What of `text` is shown: whole, or cut at `limit` when longer. */
export function shownText(text: string, limit = RENDER_LIMIT): { text: string; cut: boolean } {
	return text.length > limit ? { text: text.slice(0, limit), cut: true } : { text, cut: false };
}
