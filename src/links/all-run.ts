// Fixing the links of every fork (docs/features/links.md#every-fork): asked first, then each fork in
// turn, then a report.

import { Notice, type App } from 'obsidian';
import { errorText } from '../remote/vault-host.ts';
import { scanForks } from '../sources/forks.ts';
import { ConfirmModal } from '../ui/confirm-modal.ts';
import { LinkReportModal } from '../ui/link-report-modal.ts';
import { linkReport, type NoteLinks } from './report.ts';
import { workOn } from './run.ts';

/** The "Fix links in all forks" command. */
export function fixAllForks(app: App): void {
	const paths = scanForks(app).map((f) => f.path);
	if (paths.length === 0) {
		new Notice('No forks in the vault.');
		return;
	}
	const n = paths.length;
	const message =
		`Fix the links of ${n} ${n === 1 ? 'fork' : 'forks'}? Broken links are pointed at the note of their name, ` +
		'and the rest written as the vault writes links. Each fork that changes is written once, and a report says what was done.';
	new ConfirmModal(app, 'Fix links in all forks?', message, 'Fix links', () => fixAll(app, paths)).open();
}

async function fixAll(app: App, paths: readonly string[]): Promise<void> {
	const progress = new Notice('Fixing links…', 0);
	const results: NoteLinks[] = [];
	try {
		for (const [i, path] of paths.entries()) {
			progress.setMessage(`Fixing links in fork ${i + 1} of ${paths.length}…`);
			results.push(await fixOne(app, path));
		}
	} finally {
		progress.hide();
	}
	new LinkReportModal(app, linkReport(results)).open();
}

/** Fixes the links of the fork at `path`. Never throws: what went wrong is in the result. */
async function fixOne(app: App, path: string): Promise<NoteLinks> {
	const file = app.vault.getFileByPath(path);
	if (!file) return { path, changed: 0, matched: 0, left: [], error: 'It is gone.' };
	try {
		const t = await workOn(app, file, { convert: true, match: true });
		return { path, changed: t.changed, matched: t.matched, left: t.left, error: null };
	} catch (e) {
		return { path, changed: 0, matched: 0, left: [], error: errorText(e) };
	}
}
