// The Preview view: an upstream file as it is at a head, read-only, before it is mirrored or
// forked (docs/features/preview.md). src/preview/run.ts reads it; mirror/ and fork/ copy it.

import { copiesOf } from '../copy/copy.ts';
import { startFork } from '../fork/run.ts';
import { mirrorFiles } from '../mirror/run.ts';
import { readPreview, type Preview } from '../preview/preview.ts';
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
		what.setText([`${info.follow.name} · ${p.branch} · ${p.path}.`, this.copiesText(p, info)].filter(Boolean).join(' '));
		row.createEl('button', { text: 'Mirror', attr: { 'data-action': 'mirror', 'aria-label': `Copy ${p.path} into the community folder, as upstream's` } });
		row.createEl('button', { text: 'Fork', attr: { 'data-action': 'fork', 'aria-label': `Fork ${p.path} into your notes` } });
	}

	/** Whether there is a copy of the file already, from the metadata cache: no git. */
	private copiesText(p: Preview, info: PreviewInfo): string {
		const [mirror] = copiesOf(scanMirrors(this.app), info.follow, p.path);
		const forks = copiesOf(scanForks(this.app), info.follow, p.path).length;
		return [mirror ? `Mirrored at ${mirror.path}.` : '', forks ? `Forked ${forks === 1 ? 'once' : `${forks} times`}.` : ''].filter(Boolean).join(' ');
	}

	protected act(action: string, p: Preview, info: PreviewInfo): void {
		if (action === 'mirror') void this.run(() => mirrorFiles(this.plugin, info.from, [p.path], { checked: true }));
		// The fork modal decides: the pane closes once a fork is written, not when it is cancelled.
		else if (action === 'fork') void startFork(this.plugin, info.from, [p.path], { done: () => this.leaf.detach(), checked: true });
	}
}
