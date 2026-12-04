// The Preview view: an upstream file as it is at a head, read-only, before it is mirrored or
// forked (docs/features/preview.md). src/preview/run.ts reads it; mirror/ and fork/ copy it.

import { Component, getFrontMatterInfo, ItemView, MarkdownRenderer, type ViewStateResult, type WorkspaceLeaf } from 'obsidian';
import type PublicTxtPlugin from '../main.ts';
import { copiesOf } from '../copy/copy.ts';
import { startFork } from '../fork/run.ts';
import { mirrorFiles } from '../mirror/run.ts';
import { readPreview, type Preview } from '../preview/preview.ts';
import { loadPreview, VIEW_TYPE_PREVIEW, type PreviewInfo } from '../preview/run.ts';
import { errorText } from '../remote/vault-host.ts';
import { scanForks, scanMirrors } from '../sources/forks.ts';

export class PreviewView extends ItemView {
	private readonly plugin: PublicTxtPlugin;
	/** What is previewed: the view's state, so it comes back after a restart. */
	private preview: Preview | null = null;
	private info: PreviewInfo | null = null;
	private problem: string | null = null;
	private showSource = false;
	/** Counts loads, so a slow one that was overtaken draws nothing. */
	private loads = 0;
	/** Owns the rendered Markdown, to unload it when drawing again. */
	private rendered: Component | null = null;

	constructor(leaf: WorkspaceLeaf, plugin: PublicTxtPlugin) {
		super(leaf);
		this.plugin = plugin;
	}

	getViewType(): string {
		return VIEW_TYPE_PREVIEW;
	}

	getDisplayText(): string {
		return this.preview ? `Preview: ${this.preview.path}` : 'Preview';
	}

	getIcon(): string {
		return 'eye';
	}

	async onOpen(): Promise<void> {
		this.contentEl.addClass('publictxt-upstream');
		this.registerDomEvent(this.contentEl, 'click', (e) => this.onClick(e));
		this.render();
	}

	getState(): Record<string, unknown> {
		return this.preview ? { ...this.preview } : {};
	}

	async setState(state: unknown, result: ViewStateResult): Promise<void> {
		this.preview = readPreview(state);
		this.showSource = false;
		await super.setState(state, result);
		// Not awaited: git may be slow. As Obsidian starts, wait for the vault to be there.
		this.app.workspace.onLayoutReady(() => void this.read());
	}

	/** Reads what the preview shows, and draws it. */
	private async read(): Promise<void> {
		const p = this.preview;
		const turn = ++this.loads;
		this.info = null;
		this.problem = null;
		this.render();
		if (!p) return;
		try {
			const info = await loadPreview(this.app, this.plugin.data, p);
			if (turn !== this.loads) return;
			this.info = info;
		} catch (e) {
			if (turn !== this.loads) return;
			this.problem = errorText(e);
		}
		this.render();
	}

	private render(): void {
		const el = this.contentEl;
		el.empty();
		if (this.rendered) this.removeChild(this.rendered);
		this.rendered = null;
		const { preview: p, info } = this;
		if (!p) {
			el.createEl('p', { cls: 'publictxt-quiet', text: 'Nothing to preview. Select a file\'s name in the check view to preview it.' });
			return;
		}
		if (this.problem !== null) {
			el.createEl('p', { cls: 'publictxt-error', text: this.problem });
			return;
		}
		if (!info) {
			el.createEl('p', { cls: 'publictxt-quiet', text: 'Loading…' });
			return;
		}
		this.header(el, p, info);
		const body = el.createDiv({ cls: 'publictxt-upstream-body' });
		if (this.showSource) {
			body.createEl('pre', { text: info.text });
			return;
		}
		body.addClass('markdown-rendered');
		this.rendered = this.addChild(new Component());
		const markdown = info.text.slice(getFrontMatterInfo(info.text).contentStart);
		// Links are resolved as if it were mirrored: links to pages already mirrored work.
		void MarkdownRenderer.render(this.app, markdown, body, info.mirror, this.rendered);
	}

	private header(el: HTMLElement, p: Preview, info: PreviewInfo): void {
		const head = el.createDiv({ cls: 'publictxt-upstream-head' });
		const what = head.createEl('p');
		what.appendText(`${info.follow.name} · ${p.branch} · ${p.path}. `);
		what.appendText(this.copiesText(p, info));
		const row = head.createDiv({ cls: 'publictxt-actions' });
		row.createEl('button', { text: 'Mirror', cls: 'mod-cta', attr: { 'data-action': 'mirror', 'aria-label': 'Copy it into the community folder, as upstream\'s' } });
		row.createEl('button', { text: 'Fork', attr: { 'data-action': 'fork', 'aria-label': 'Fork it into your notes' } });
		row.createEl('button', { text: this.showSource ? 'Show rendered' : 'Show source', attr: { 'data-action': 'source' } });
	}

	/** Whether there is a copy of the file already, from the metadata cache: no git. */
	private copiesText(p: Preview, info: PreviewInfo): string {
		const [mirror] = copiesOf(scanMirrors(this.app), info.follow, p.path);
		const forks = copiesOf(scanForks(this.app), info.follow, p.path).length;
		const parts = [mirror ? `Mirrored at ${mirror.path}.` : '', forks ? `Forked ${forks === 1 ? 'once' : `${forks} times`}.` : ''];
		return parts.filter(Boolean).join(' ');
	}

	private onClick(e: MouseEvent): void {
		const target = e.target instanceof Element ? e.target : null;
		const action = target?.closest<HTMLElement>('[data-action]')?.dataset.action;
		const { preview: p, info } = this;
		if (!action || !p || !info) return;
		// Done, the preview has served: its tab closes.
		const close = () => this.leaf.detach();
		switch (action) {
			case 'source':
				this.showSource = !this.showSource;
				this.render();
				break;
			case 'mirror':
				void mirrorFiles(this.plugin, info.from, [p.path], close);
				break;
			case 'fork':
				void startFork(this.plugin, info.from, [p.path], { done: close });
				break;
		}
	}
}
