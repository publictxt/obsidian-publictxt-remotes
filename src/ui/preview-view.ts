// The Preview view: an upstream file as it is at a head, read-only, before it is mirrored or
// forked (docs/features/preview.md). src/preview/run.ts reads it; mirror/ and fork/ copy it.

import { isSettled, latestFirst } from '../check/check.ts';
import { copiesOf } from '../copy/copy.ts';
import { openCompare } from '../fork/compare-run.ts';
import { startFork } from '../fork/run.ts';
import { mirrorFiles } from '../mirror/run.ts';
import { updateMirror } from '../mirror/update-run.ts';
import { headOf, readPreview, type Preview } from '../preview/preview.ts';
import type { Fork, Mirror } from '../sources/fork-meta.ts';
import { loadPreview, VIEW_TYPE_PREVIEW, type PreviewInfo } from '../preview/run.ts';
import { scanForks, scanMirrors } from '../sources/forks.ts';
import { FileView } from './file-view.ts';

export class PreviewView extends FileView<Preview, PreviewInfo> {
	protected readonly nothing = 'Nothing to preview. Select a file\'s name in the check view to preview it.';

	getViewType(): string {
		return VIEW_TYPE_PREVIEW;
	}

	getDisplayText(): string {
		return this.shown ? `Preview: ${this.shown.path}` : 'Preview';
	}

	getIcon(): string {
		return 'eye';
	}

	protected parse(state: unknown): Preview | null {
		return readPreview(state);
	}

	protected readInfo(p: Preview): Promise<PreviewInfo> {
		return loadPreview(this.app, this.plugin.data, p);
	}

	protected textOf(info: PreviewInfo): string {
		return info.text;
	}

	/** As if it were mirrored: links to pages already mirrored work. */
	protected linksFrom(_p: Preview, info: PreviewInfo): string {
		return info.mirror;
	}

	protected describe(what: HTMLElement, row: HTMLElement, p: Preview, info: PreviewInfo): void {
		const { mirror, latest, forks } = this.copies(p, info);
		what.setText([`${info.follow.name} · ${p.branch} · ${p.path}.`, copiesText(p, mirror, latest, forks)].filter(Boolean).join(' '));
		if (!mirror) row.createEl('button', { text: 'Mirror', attr: { 'data-action': 'mirror', 'aria-label': `Copy ${p.path} into the community folder, as upstream's` } });
		else if (mirror.meta.blob !== p.blob) row.createEl('button', { text: 'Update', attr: { 'data-action': 'update', 'aria-label': `Overwrite the mirror, ${mirror.path}, with this version` } });
		row.createEl('button', { text: 'Fork', attr: { 'data-action': 'fork', 'aria-label': `Fork ${p.path} into your notes` } });
		if (mirror && mirror.meta.blob !== p.blob) row.createEl('button', { text: 'Compare mirror', attr: { 'data-action': 'compare-mirror', 'aria-label': `Show this version beside the mirror, ${mirror.path}` } });
		if (latest && !isSettled(latest.meta, p.blob)) row.createEl('button', { text: mirror ? 'Compare fork' : 'Compare', attr: { 'data-action': 'compare', 'aria-label': `Show this version beside your latest fork, ${latest.path}` } });
	}

	/** The copies of the file already in the vault, from the metadata cache: no git. */
	private copies(p: Preview, info: PreviewInfo): { mirror: Mirror | undefined; latest: Fork | undefined; forks: number } {
		const [mirror] = copiesOf(scanMirrors(this.app), info.follow, p.path);
		const forks = latestFirst(copiesOf(scanForks(this.app), info.follow, p.path));
		return { mirror, latest: forks[0], forks: forks.length };
	}

	protected act(action: string, p: Preview, info: PreviewInfo): void {
		const { mirror, latest } = this.copies(p, info);
		// Its alert was on screen: copied from here, the page counts as checked.
		if (action === 'mirror') void this.run(() => mirrorFiles(this.plugin, info.from, [p.path], { checked: true }));
		else if (action === 'update' && mirror) void this.run(() => updateMirror(this.plugin, info.follow, headOf(p), { path: p.path, status: 'modified', blob: p.blob, notes: [mirror] }, true));
		// The fork modal decides: the pane closes once a fork is written, not when it is cancelled.
		else if (action === 'fork') void startFork(this.plugin, info.from, [p.path], { done: () => this.leaf.detach(), checked: true });
		// The compare shows this same version: this pane becomes it, the copy opens beside it.
		else if (action === 'compare' && latest) void openCompare(this.app, { source: p.source, path: p.path, blob: p.blob, branch: p.branch, commit: p.commit, note: latest.path }, this.leaf);
		else if (action === 'compare-mirror' && mirror) void openCompare(this.app, { source: p.source, path: p.path, blob: p.blob, branch: p.branch, commit: p.commit, note: mirror.path }, this.leaf);
	}
}

/** Whether there is a copy of the file already, and whether it is this version. */
function copiesText(p: Preview, mirror: Mirror | undefined, latest: Fork | undefined, forks: number): string {
	const mirrored = mirror ? `Mirrored at ${mirror.path}${mirror.meta.blob === p.blob ? ', this version' : ''}.` : '';
	const forked = forks ? `Forked ${forks === 1 ? 'once' : `${forks} times`}${latest?.meta.blob === p.blob ? ', the latest from this version' : ''}.` : '';
	return [mirrored, forked].filter(Boolean).join(' ');
}
