// The Upstream view: a file as it is upstream now, read-only, beside a note forked from it, or its
// mirror, and what to do about the difference (docs/features/fork-update.md). src/fork/update-run.ts
// does it; a mirror's update, src/mirror/update-run.ts.

import { debounce } from 'obsidian';
import { changedText, editedText, readCompare, withoutProvenance, type Compare } from '../compare/compare.ts';
import { copyEdited, copyOf, loadCompare, VIEW_TYPE_UPSTREAM, type CompareInfo } from '../compare/run.ts';
import { keepMine, overwrite, writeAlongside } from '../fork/update-run.ts';
import { updateMirror } from '../mirror/update-run.ts';
import type { Head } from '../remote/host.ts';
import { ConfirmModal } from './confirm-modal.ts';
import { FileView, type Comparison } from './file-view.ts';

export class UpstreamView extends FileView<Compare, CompareInfo> {
	protected readonly nothing = 'Nothing to compare. Use the check view to compare a fork with upstream.';
	/** Where the header says whether the copy is edited: kept current as the note changes. */
	private editedEl: HTMLElement | null = null;
	/** The note beside it was saved: its changes drawn again, once it settles. */
	private readonly noteSaved = debounce(() => this.redrawChanges(), 500, true);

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
				if (f.path !== this.shown?.note) return;
				void this.showEdited();
				this.noteSaved();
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

	/**
	 * What changed upstream since the copy was made (while it can be read, and there is a change),
	 * then the copy as it is now against upstream: what **Overwrite** would do.
	 */
	protected comparisons(c: Compare, info: CompareInfo): Comparison[] {
		const out: Comparison[] = [];
		const { forkedText, text, current } = info;
		if (forkedText !== null && !current) out.push({ id: 'upstream', label: 'Upstream changes', texts: () => Promise.resolve({ old: forkedText, new: text }) });
		out.push({
			id: 'yours',
			label: 'Yours → upstream',
			texts: async () => ({ old: withoutProvenance((await copyOf(this.app, c)).text), new: text }),
		});
		return out;
	}

	async onClose(): Promise<void> {
		this.noteSaved.cancel();
		await super.onClose();
	}

	protected render(): void {
		this.editedEl = null;
		super.render();
	}

	protected describe(what: HTMLElement, row: HTMLElement, c: Compare, info: CompareInfo): void {
		what.createSpan({ text: `${info.follow.name} · ${c.branch} · beside ${c.note}. ` });
		const mirrored = info.mirror !== null;
		if (info.current) {
			what.appendText(`Your ${mirrored ? 'mirror' : 'copy'} is from this version: nothing to update.`);
			return;
		}
		what.appendText(`${changedText(info.stat, mirrored)} `);
		this.editedEl = what.createSpan();
		void this.showEdited();
		if (mirrored) {
			// A mirror is upstream's: it is updated, or left.
			row.createEl('button', { text: 'Update', attr: { 'data-action': 'update', 'aria-label': 'Overwrite the mirror with this version' } });
			return;
		}
		row.createEl('button', { text: 'Overwrite', attr: { 'data-action': 'overwrite', 'aria-label': 'Replace your copy with this version' } });
		row.createEl('button', { text: 'Write alongside', attr: { 'data-action': 'alongside', 'aria-label': 'Save this version as a new note beside your copy' } });
		row.createEl('button', { text: 'Keep mine', attr: { 'data-action': 'keep', 'aria-label': 'Change nothing, and stop listing this version' } });
	}

	/** Says in the header whether the copy is edited, as it is now. */
	private async showEdited(): Promise<void> {
		const { shown: c, info, editedEl } = this;
		if (!c || !info || !editedEl) return;
		const edited = await copyEdited(this.app, c, info);
		if (this.editedEl === editedEl) editedEl.setText(editedText(edited, info.mirror !== null));
	}

	protected act(action: string, c: Compare, info: CompareInfo): void {
		const { mirror } = info;
		// Its alert was on screen: the update doesn't ask about content that runs; edited, it still asks.
		if (action === 'update' && mirror) void this.run(() => updateMirror(this.plugin, info.follow, headOf(c), { path: c.path, status: 'modified', blob: c.blob, notes: [{ path: c.note, meta: mirror }] }, true));
		else if (action === 'overwrite') void this.askOverwrite(c, info);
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

/**
 * The head a compare was read at, for updating a mirror. Its tree is the commit's: git reads a
 * commit's tree from the commit, and only the attachments need it.
 */
function headOf(c: Compare): Head {
	return { branch: c.branch, commit: c.commit, tree: c.commit };
}
