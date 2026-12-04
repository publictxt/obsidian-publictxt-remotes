// The report of fixing the links of every fork or mirror (docs/features/links.md#every-fork-or-mirror).

import { App, Modal, Setting } from 'obsidian';
import { noteLine, type LinkReport } from '../links/report.ts';

export class LinkReportModal extends Modal {
	private readonly report: LinkReport;

	constructor(app: App, report: LinkReport, title: string) {
		super(app);
		this.setTitle(title);
		this.report = report;
	}

	onOpen(): void {
		const { contentEl } = this;
		contentEl.addClass('publictxt-link-report');
		contentEl.createEl('p', { text: this.report.summary });
		const list = contentEl.createEl('ul');
		for (const r of this.report.notes) {
			const item = list.createEl('li');
			const name = item.createEl('a', { text: r.path, href: '#' });
			name.addEventListener('click', (e) => {
				e.preventDefault();
				this.close();
				void this.app.workspace.openLinkText(r.path, '', false);
			});
			item.createDiv({ text: noteLine(r), cls: r.error !== null ? 'publictxt-error' : 'publictxt-quiet' });
		}
		new Setting(contentEl).addButton((b) => b.setButtonText('Done').setCta().onClick(() => this.close()));
	}

	onClose(): void {
		this.contentEl.empty();
	}
}
