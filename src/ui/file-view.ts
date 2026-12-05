// What the Upstream and Preview views share: an upstream file, read-only, read when the view's
// state is set, drawn rendered, as source, or as what changed (a view with comparisons), under a
// header of actions. Each view says what it shows, how to read it, and what its actions do.

import { Component, getFrontMatterInfo, ItemView, MarkdownRenderer, Notice, type ViewStateResult, type WorkspaceLeaf } from 'obsidian';
import type PublicTxtPlugin from '../main.ts';
import { alertOf, defuse, defused, RENDER_LIMIT, SCAN_LIMIT, shownText, type Alert } from '../copy/safe.ts';
import { errorText } from '../remote/vault-host.ts';
import { diffTexts } from '../compare/diff.ts';
import { drawDiff } from './diff-view.ts';
import type { DiffLayout } from '../sources/schema.ts';

/** How the file is shown: what changed, rendered, or its text as it is. */
type Mode = 'changes' | 'rendered' | 'source';

/** Two texts a view can show the changes between: `old` into `new`. */
export interface Comparison {
	id: string;
	/** Its name on its button. */
	label: string;
	texts(): Promise<{ old: string; new: string }>;
}

/** An upstream file's text, made ready to show once per load: drawing again doesn't scan it again. */
interface Page {
	/** Its text, or the first `RENDER_LIMIT` characters. */
	text: string;
	cut: boolean;
	/** What it holds that isn't safe, if anything, or that it wasn't all looked through (`alertOf`). */
	alert: Alert | null;
	/**
	 * Its body, front matter left out, safe to render (`defused`): made the first time it is
	 * rendered, so a page only ever seen as source isn't rewritten. `null` when cut: never rendered.
	 */
	safeBody: (() => string) | null;
}

/**
 * `text` made ready to show. What isn't safe is looked for from the start, front matter too
 * (Templater runs there), up to `SCAN_LIMIT`: past that, a scan would freeze the app.
 */
function pageOf(text: string): Page {
	const shown = shownText(text);
	const { found } = defuse(text.slice(0, SCAN_LIMIT));
	const safeBody = shown.cut ? null : once(() => defused(text.slice(getFrontMatterInfo(text).contentStart)));
	return { ...shown, alert: alertOf(found, text.length), safeBody };
}

/** `make`, run the first time it is asked for, then remembered. */
function once(make: () => string): () => string {
	let made: string | undefined;
	return () => (made ??= make());
}

/** `S`: what is shown, the view's saved state. `I`: what was read for it. */
export abstract class FileView<S extends object, I> extends ItemView {
	protected readonly plugin: PublicTxtPlugin;
	/** What is shown: the view's state, so it comes back after a restart. */
	protected shown: S | null = null;
	protected info: I | null = null;
	private page: Page | null = null;
	private problem: string | null = null;
	private mode: Mode = 'rendered';
	/** The comparison shown as **Changes**, by id. */
	private comparison: string | null = null;
	/** Counts drawings of changes, so a slow one that was overtaken draws nothing. */
	private diffs = 0;
	/** Where to scroll once changes drawn again are there. */
	private scrollTo: number | null = null;
	/** An action is writing. */
	private busy = false;
	/** Counts loads, so a slow one that was overtaken draws nothing. */
	private loads = 0;
	/** Owns the rendered Markdown, to unload it when drawing again. */
	private rendered: Component | null = null;

	constructor(leaf: WorkspaceLeaf, plugin: PublicTxtPlugin) {
		super(leaf);
		this.plugin = plugin;
	}

	/** The state as this view's, or `null` if it isn't one. */
	protected abstract parse(state: unknown): S | null;
	/** Reads what `s` shows. Throws, in words for the user. */
	protected abstract readInfo(s: S): Promise<I>;
	/** The upstream file's text. */
	protected abstract textOf(info: I): string;
	/** The note its links are resolved from. */
	protected abstract linksFrom(s: S, info: I): string;
	/** Fills the header: what is shown into `what`, its action buttons (`data-action`) into `row`. */
	protected abstract describe(what: HTMLElement, row: HTMLElement, s: S, info: I): void;
	/** Runs one of the header's actions. */
	protected abstract act(action: string, s: S, info: I): void;
	/** What the view says with nothing to show. */
	protected abstract readonly nothing: string;
	/** What it can show the changes of, the first shown first. None: no **Changes**. */
	protected comparisons(_s: S, _info: I): Comparison[] {
		return [];
	}

	async onOpen(): Promise<void> {
		this.contentEl.addClass('publictxt-upstream');
		this.registerDomEvent(this.contentEl, 'click', (e) => this.onClick(e));
		this.render();
	}

	getState(): Record<string, unknown> {
		return this.shown ? { ...(this.shown as Record<string, unknown>) } : {};
	}

	async setState(state: unknown, result: ViewStateResult): Promise<void> {
		this.shown = this.parse(state);
		await super.setState(state, result);
		// Not awaited: git may be slow. As Obsidian starts, wait for the vault to be there.
		this.app.workspace.onLayoutReady(() => void this.read());
	}

	/** Reads what the view shows, and draws it. Not `load`: that is a view's own. */
	private async read(): Promise<void> {
		const s = this.shown;
		const turn = ++this.loads;
		this.info = null;
		this.page = null;
		this.problem = null;
		this.render();
		if (!s) return;
		try {
			const info = await this.readInfo(s);
			if (turn !== this.loads) return;
			this.info = info;
			this.page = pageOf(this.textOf(info));
			const first = this.comparisons(s, info)[0];
			this.comparison = first?.id ?? null;
			// Anything not safe: as text first, changes or source, so what is there is seen as it is.
			this.mode = first ? 'changes' : this.page.alert ? 'source' : 'rendered';
		} catch (e) {
			if (turn !== this.loads) return;
			this.problem = errorText(e);
		}
		this.render();
	}

	/** Draws the view again. A view that keeps elements of the last drawing drops them first. */
	protected render(): void {
		const el = this.contentEl;
		el.empty();
		if (this.rendered) this.removeChild(this.rendered);
		this.rendered = null;
		const { shown: s, info, page } = this;
		if (!s) {
			el.createEl('p', { cls: 'publictxt-quiet', text: this.nothing });
			return;
		}
		if (this.problem !== null) {
			el.createEl('p', { cls: 'publictxt-error', text: this.problem });
			return;
		}
		if (!info || !page) {
			el.createEl('p', { cls: 'publictxt-quiet', text: 'Loading…' });
			return;
		}
		const head = el.createDiv({ cls: 'publictxt-upstream-head' });
		const what = head.createEl('p');
		const row = head.createDiv({ cls: 'publictxt-actions' });
		this.describe(what, row, s, info);
		const comparisons = this.comparisons(s, info);
		const comparison = comparisons.find((c) => c.id === this.comparison) ?? comparisons[0];
		// Too long to render: its source, cut, is all there is to see, beside its changes.
		if (page.cut && this.mode === 'rendered') this.mode = 'source';
		if (page.cut && this.mode === 'source') what.createDiv({ cls: 'publictxt-warning', text: `Too long to render: showing the first ${RENDER_LIMIT.toLocaleString()} characters as source.` });
		if (page.alert) alert(head, page.alert);
		const modes: [Mode, string][] = [];
		if (comparison) modes.push(['changes', 'Changes']);
		if (!page.cut) modes.push(['rendered', 'Rendered']);
		modes.push(['source', 'Source']);
		const bar = el.createDiv({ cls: 'publictxt-toolbar' });
		if (modes.length > 1) segmented(bar, 'Show', modes.map(([m, label]) => [`mode:${m}`, label, m === this.mode]));
		if (this.mode === 'changes' && comparisons.length > 1) segmented(bar, 'Compare', comparisons.map((c) => [`compare:${c.id}`, c.label, c === comparison]));
		if (this.mode === 'changes' && comparison) {
			const layout = this.plugin.data.diffLayout;
			segmented(bar, 'Layout', [['layout:inline', 'Inline', layout === 'inline'], ['layout:split', 'Side by side', layout === 'split']]);
		}

		const body = el.createDiv({ cls: 'publictxt-upstream-body' });
		if (this.mode === 'changes' && comparison) {
			void this.drawChanges(body, bar.createSpan({ cls: 'publictxt-diff-stat' }), comparison);
			return;
		}
		if (this.mode === 'source' || page.safeBody === null) {
			body.createEl('pre', { cls: 'publictxt-source', text: page.text });
			return;
		}
		body.addClass('markdown-rendered');
		this.rendered = this.addChild(new Component());
		// Not trusted yet: no plugin runs code from it, and nothing loads from the web.
		void MarkdownRenderer.render(this.app, page.safeBody(), body, this.linksFrom(s, info), this.rendered);
	}

	private onClick(e: MouseEvent): void {
		const target = e.target instanceof Element ? e.target : null;
		const action = target?.closest<HTMLElement>('[data-action]')?.dataset.action;
		const { shown: s, info } = this;
		if (!action || !s || !info || this.busy) return;
		if (action.startsWith('mode:')) {
			this.mode = action.slice('mode:'.length) as Mode;
			this.render();
		} else if (action.startsWith('layout:')) {
			const diffLayout: DiffLayout = action === 'layout:split' ? 'split' : 'inline';
			void this.plugin.save({ ...this.plugin.data, diffLayout });
			this.redrawChanges();
		} else if (action.startsWith('compare:')) {
			this.comparison = action.slice('compare:'.length);
			this.render();
		} else this.act(action, s, info);
	}

	/** Draws the changes of `comparison` into `body`, and how many into `stat`. */
	private async drawChanges(body: HTMLElement, stat: HTMLElement, comparison: Comparison): Promise<void> {
		const turn = ++this.diffs;
		let texts: { old: string; new: string };
		try {
			texts = await comparison.texts();
		} catch (e) {
			if (turn === this.diffs) body.createEl('p', { cls: 'publictxt-error', text: errorText(e) });
			return;
		}
		if (turn !== this.diffs) return;
		const diff = diffTexts(texts.old, texts.new);
		if (!diff) {
			body.createEl('p', { cls: 'publictxt-quiet', text: 'Too long to compare: see it as source.' });
			return;
		}
		if (diff.added + diff.removed > 0) {
			stat.createSpan({ cls: 'publictxt-diff-added', text: `+${diff.added}` });
			stat.createSpan({ cls: 'publictxt-diff-removed', text: `−${diff.removed}` });
		}
		drawDiff(body, diff, this.plugin.data.diffLayout);
		if (this.scrollTo !== null) this.contentEl.scrollTop = this.scrollTo;
		this.scrollTo = null;
	}

	/** Draws the changes again, where they were scrolled to: what they compare may have changed. */
	protected redrawChanges(): void {
		if (this.mode !== 'changes' || !this.info) return;
		this.scrollTo = this.contentEl.scrollTop;
		this.render();
	}

	/** Runs an action. Done, the view has served and its pane closes; failed, it stays and says why. */
	protected async run(job: () => Promise<void>): Promise<void> {
		if (this.busy) return;
		this.busy = true;
		try {
			await job();
			this.leaf.detach();
		} catch (e) {
			new Notice(errorText(e));
		} finally {
			this.busy = false;
		}
	}
}

/** A row of buttons, one pressed: `[action, label, pressed]`. */
function segmented(parent: HTMLElement, label: string, options: [string, string, boolean][]): void {
	const group = parent.createDiv({ cls: 'publictxt-segmented', attr: { role: 'group', 'aria-label': label } });
	for (const [action, text, pressed] of options) {
		group.createEl('button', { text, attr: { 'data-action': action, 'aria-pressed': String(pressed) } });
	}
}

/** What a page holds that isn't safe: here, none of it runs or loads; in a note made from it, it can. */
function alert(parent: HTMLElement, { title, lines }: Alert): void {
	const box = parent.createDiv({ cls: 'publictxt-alert', attr: { role: 'alert' } });
	box.createDiv({ cls: 'publictxt-alert-title', text: title });
	const list = box.createEl('ul');
	for (const line of lines) list.createEl('li', { text: line });
	box.createDiv({ text: 'Here none of it runs or loads, rendered or not. Mirrored or forked, it is an ordinary note, where it can.' });
}
