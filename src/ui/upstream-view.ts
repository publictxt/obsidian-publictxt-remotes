// The Upstream view: a file as it is upstream now, read-only, beside a note forked from it, and
// what to do about the difference (docs/features/fork-update.md). src/fork/update-run.ts does it.

import { VIEW_TYPE_UPSTREAM } from '../fork/compare-run.ts';
import { copyEdited, keepMine, loadCompare, overwrite, writeAlongside, type CompareInfo } from '../fork/update-run.ts';
import { changedText, editedText, readCompare, type Compare } from '../fork/update.ts';
import { ConfirmModal } from './confirm-modal.ts';
import { FileView } from './file-view.ts';

export class UpstreamView extends FileView<Compare, CompareInfo> {
	protected readonly nothing = 'Nothing to compare. Use the check view to compare a fork with upstream.';
	/** Where the header says whether the copy is edited: kept current as the note changes. */
	private editedEl: HTMLElement | null = null;

	getViewType(): string {
		return VIEW_TYPE_UPSTREAM;
	}

	getDisplayText(): string {
		return this.shown ? `Upstream: ${this.shown.path}` : 'Upstream';
	}

	getIcon(): string {
		return 'git-compare';
	}

	async onOpen(): Promise<void> {
		this.registerEvent(
			this.app.vault.on('modify', (f) => {
				if (f.path === this.shown?.note) void this.showEdited();
			}),
		);
		await super.onOpen();
	}

	protected parse(state: unknown): Compare | null {
		return readCompare(state);
	}

	protected readInfo(c: Compare): Promise<CompareInfo> {
		return loadCompare(this.plugin, c);
	}

	protected textOf(info: CompareInfo): string {
		return info.text;
	}

	/** As if it were in the note beside it. */
	protected linksFrom(c: Compare): string {
		return c.note;
	}

	protected render(): void {
		this.editedEl = null;
		super.render();
	}

	protected describe(what: HTMLElement, row: HTMLElement, c: Compare, info: CompareInfo): void {
		what.createSpan({ text: `${info.follow.name} · ${c.branch} · beside ${c.note}. ` });
		if (info.current) {
			what.appendText('Your copy is from this version: nothing to update.');
			return;
		}
		what.appendText(`${changedText(info.stat)} `);
		this.editedEl = what.createSpan();
		void this.showEdited();
		row.createEl('button', { text: 'Overwrite', attr: { 'data-action': 'overwrite', 'aria-label': 'Replace your copy with this version' } });
		row.createEl('button', { text: 'Write alongside', attr: { 'data-action': 'alongside', 'aria-label': 'Save this version as a new note beside your copy' } });
		row.createEl('button', { text: 'Keep mine', attr: { 'data-action': 'keep', 'aria-label': 'Change nothing, and stop listing this version' } });
	}

	/** Says in the header whether the copy is edited, as it is now. */
	private async showEdited(): Promise<void> {
		const { shown: c, info, editedEl } = this;
		if (!c || !info || !editedEl) return;
		const edited = await copyEdited(this.app, c, info);
		if (this.editedEl === editedEl) editedEl.setText(editedText(edited));
	}

	protected act(action: string, c: Compare, info: CompareInfo): void {
		if (action === 'overwrite') void this.askOverwrite(c, info);
		else if (action === 'alongside') void this.run(() => writeAlongside(this.plugin, c, info));
		else if (action === 'keep') void this.run(() => keepMine(this.plugin, c, info));
	}

	/** Overwrites at once when the copy is as it was forked; asks when it is edited, or can't be told. */
	private async askOverwrite(c: Compare, info: CompareInfo): Promise<void> {
		const go = () => this.run(() => overwrite(this.plugin, c, info));
		if ((await copyEdited(this.app, c, info)) === false) {
			await go();
			return;
		}
		const message = `Your edits to ${c.note} will be replaced, front matter included. Obsidian's file recovery can bring them back.`;
		new ConfirmModal(this.app, 'Overwrite your copy?', message, 'Overwrite', go).open();
	}
}
