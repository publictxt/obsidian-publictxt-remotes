// The report of fixing the links of every fork or mirror (docs/features/links.md#every-fork-or-mirror):
// a modal, which can open it in a tab, the Link report view.

import { App, ItemView, Modal, Setting, type ViewStateResult } from 'obsidian';
import { noteLine, readReportState, type ReportState } from '../links/report.ts';

export const VIEW_TYPE_LINK_REPORT = 'publictxt-link-report';

/** Draws `state`'s report into `el`; `open` opens a note by its path. */
function renderReport(el: HTMLElement, state: ReportState, open: (path: string) => void): void {
	el.addClass('publictxt-link-report');
	el.createEl('p', { text: state.report.summary });
	const list = el.createEl('ul');
	for (const r of state.report.notes) {
		const item = list.createEl('li');
		const name = item.createEl('a', { text: r.path, href: '#' });
		name.addEventListener('click', (e) => {
			e.preventDefault();
			open(r.path);
		});
		item.createDiv({ text: noteLine(r), cls: r.error !== null ? 'publictxt-error' : 'publictxt-quiet' });
	}
}

/** Opens `state` in a tab of its own. */
export async function openReportTab(app: App, state: ReportState): Promise<void> {
	const leaf = app.workspace.getLeaf('tab');
	await leaf.setViewState({ type: VIEW_TYPE_LINK_REPORT, active: true, state: { ...state } });
	await app.workspace.revealLeaf(leaf);
}

export class LinkReportModal extends Modal {
	private readonly state: ReportState;

	constructor(app: App, state: ReportState) {
		super(app);
		this.setTitle(state.title);
		this.state = state;
	}

	onOpen(): void {
		renderReport(this.contentEl, this.state, (path) => {
			this.close();
			void this.app.workspace.openLinkText(path, '', false);
		});
		new Setting(this.contentEl)
			.addButton((b) =>
				b.setButtonText('Open in tab').onClick(() => {
					this.close();
					void openReportTab(this.app, this.state);
				}),
			)
			.addButton((b) => b.setButtonText('Done').setCta().onClick(() => this.close()));
	}

	onClose(): void {
		this.contentEl.empty();
	}
}

/** A report in a tab. Kept with the workspace, so it is there after a restart, until the tab is closed. */
export class LinkReportView extends ItemView {
	private state: ReportState | null = null;

	getViewType(): string {
		return VIEW_TYPE_LINK_REPORT;
	}

	getDisplayText(): string {
		return this.state?.title ?? 'Link report';
	}

	getIcon(): string {
		return 'link';
	}

	async setState(state: unknown, result: ViewStateResult): Promise<void> {
		this.state = readReportState(state);
		this.render();
		await super.setState(state, result);
	}

	getState(): Record<string, unknown> {
		return this.state ? { ...this.state } : {};
	}

	async onOpen(): Promise<void> {
		this.render();
	}

	private render(): void {
		const el = this.contentEl;
		el.empty();
		if (!this.state) {
			el.createEl('p', { text: 'No report.', cls: 'publictxt-quiet' });
			return;
		}
		el.createEl('h4', { text: this.state.title });
		// Beside the report, which stays open.
		renderReport(el, this.state, (path) => void this.app.workspace.openLinkText(path, '', 'tab'));
	}
}
