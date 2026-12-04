// Making a fork for review a note (docs/features/copy-safety.md#fork-for-review): the Obsidian side
// of copy/review.ts.

import { App, Notice, type TFile } from 'obsidian';
import { isWrapped, unwrap } from '../copy/review.ts';
import { riskOf, runs, runsText } from '../copy/risk.ts';
import { errorText } from '../remote/vault-host.ts';
import { setReview } from '../sources/fork-meta.ts';
import { ConfirmModal } from '../ui/confirm-modal.ts';

/**
 * The "Make this fork for review a note" command: unwraps the active note and removes
 * `fork_review`. When what it holds runs, asks first, saying what. A change, not a creation, so
 * Templater's trigger on new files doesn't fire.
 */
export async function unwrapActive(app: App): Promise<void> {
	const file = app.workspace.getActiveFile();
	if (!file) {
		new Notice('Open the fork to make a note first.');
		return;
	}
	try {
		const text = await app.vault.read(file);
		const inner = unwrap(text);
		if (inner === null) {
			// Unwrapped by hand: only the key is left to remove.
			await app.fileManager.processFrontMatter(file, (front: Record<string, unknown>) => setReview(front, false));
			new Notice('This note isn\'t wrapped for review.');
			return;
		}
		const risk = riskOf(inner);
		if (!runs(risk)) {
			await unwrapNote(app, file);
			return;
		}
		const message = `${runsText(risk).join(' ')} Once it is a note, plugins can run it.`;
		new ConfirmModal(app, 'Make it a note?', message, 'Make it a note', () => unwrapNote(app, file)).open();
	} catch (e) {
		new Notice(errorText(e));
	}
}

async function unwrapNote(app: App, file: TFile): Promise<void> {
	try {
		// As it is now: it may have changed since it was read.
		await app.vault.process(file, (now) => unwrap(now) ?? now);
		await app.fileManager.processFrontMatter(file, (front: Record<string, unknown>) => setReview(front, false));
		new Notice(isWrapped(await app.vault.read(file)) ? `${file.path} is still wrapped.` : `${file.path} is a note now.`);
	} catch (e) {
		new Notice(errorText(e));
	}
}
