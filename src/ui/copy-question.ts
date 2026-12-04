// The question before pages that hold content that runs are written into the vault
// (docs/features/copy-safety.md): once per batch, naming each page and what it holds.

import { App, Modal, Setting } from 'obsidian';
import type { RiskyPage } from '../copy/risk.ts';

export type CopyVerb = 'Mirror' | 'Fork' | 'Update';

/** What to write: every page, only those not asked about, the risky ones wrapped for review; or preview one, writing nothing. */
export type CopyAnswer = { to: 'all' | 'others' | 'review' } | { to: 'preview'; path: string };

export interface CopyQuestion {
	verb: CopyVerb;
	/** How many pages the batch writes, asked about or not. */
	total: number;
	risky: readonly RiskyPage[];
	/** **Fork for review** is offered. */
	review: boolean;
	/** Each page has a **Preview** link. */
	preview: boolean;
}

/** Asks `q`; resolves to the answer, or `null` if the modal is closed without one: nothing is written. */
export function askToCopy(app: App, q: CopyQuestion): Promise<CopyAnswer | null> {
	return new Promise((resolve) => new CopyQuestionModal(app, q, resolve).open());
}

class CopyQuestionModal extends Modal {
	private readonly q: CopyQuestion;
	private readonly done: (a: CopyAnswer | null) => void;
	private answer: CopyAnswer | null = null;

	constructor(app: App, q: CopyQuestion, done: (a: CopyAnswer | null) => void) {
		super(app);
		this.q = q;
		this.done = done;
	}

	onOpen(): void {
		const { contentEl, q } = this;
		const one = q.total === 1;
		const [only] = q.risky;
		this.setTitle(one && only ? `${only.path} holds content that runs` : `${q.risky.length} of ${q.total} pages hold content that runs`);
		for (const page of q.risky) {
			if (!one) {
				const name = contentEl.createDiv({ cls: 'publictxt-question-page', text: `${page.path} ` });
				if (q.preview) this.previewLink(name, page.path);
			}
			const list = contentEl.createEl('ul');
			for (const line of page.lines) list.createEl('li', { text: line });
		}
		const { verb } = q;
		contentEl.createEl('p', { text: `${verb === 'Update' ? 'Updated' : verb === 'Fork' ? 'Forked' : 'Mirrored'}, it is an ordinary note, where plugins can run it.` });
		if (q.review) {
			const templater = q.risky.some((p) => p.templater);
			contentEl.createEl('p', { text: `Fork for review writes ${one ? 'it' : 'those pages'} as plain text in a code block, which no plugin runs.${templater ? ' Templater commands run even there.' : ''}` });
		}
		const row = new Setting(contentEl);
		if (one && only && q.preview) row.addButton((b) => b.setButtonText('Preview').onClick(() => this.answerWith({ to: 'preview', path: only.path })));
		row.addButton((b) => b.setButtonText('Cancel').onClick(() => this.close()));
		if (!one && q.risky.length < q.total) row.addButton((b) => b.setButtonText(`${verb} the others`).onClick(() => this.answerWith({ to: 'others' })));
		if (q.review) row.addButton((b) => b.setButtonText('Fork for review').setCta().onClick(() => this.answerWith({ to: 'review' })));
		row.addButton((b) =>
			b
				.setButtonText(one ? `${verb} anyway` : `${verb} all anyway`)
				.setDestructive()
				.onClick(() => this.answerWith({ to: 'all' })),
		);
	}

	/** A **Preview** link after a page's name: cancels the batch, so nothing is half done. */
	private previewLink(parent: HTMLElement, path: string): void {
		const link = parent.createEl('a', { text: 'Preview', href: '#', attr: { 'aria-label': `Preview ${path}; nothing is written` } });
		link.addEventListener('click', (e) => {
			e.preventDefault();
			this.answerWith({ to: 'preview', path });
		});
	}

	private answerWith(a: CopyAnswer): void {
		this.answer = a;
		this.close();
	}

	onClose(): void {
		this.contentEl.empty();
		this.done(this.answer);
	}
}
