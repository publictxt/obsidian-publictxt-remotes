// Fixing the links of every fork or mirror (docs/features/links.md#every-fork-or-mirror): asked
// first, then each note in turn, then a report.

import { Notice, type App } from 'obsidian';
import { errorText } from '../remote/vault-host.ts';
import { scanForks, scanMirrors } from '../sources/forks.ts';
import { ConfirmModal } from '../ui/confirm-modal.ts';
import { LinkReportModal } from '../ui/link-report.ts';
import { linkReport, type CopyKind, type NoteLinks } from './report.ts';
import { workOn } from './run.ts';

/** What a mirror's fixed links come to: written back at its next update. */
const MIRROR_NOTE = ' A mirror is upstream’s copy: its next update writes its links back as upstream wrote them.';

/** The "Fix links in all forks" and "Fix links in all mirrors" commands. */
export function fixAllCopies(app: App, kind: CopyKind): void {
	const paths = (kind === 'fork' ? scanForks(app) : scanMirrors(app)).map((f) => f.path);
	const many = `${kind}s`;
	if (paths.length === 0) {
		new Notice(`No ${many} in the vault.`);
		return;
	}
	const n = paths.length;
	const message =
		`Fix the links of ${n} ${n === 1 ? kind : many}? Broken links are pointed at the note of their name, ` +
		`and the rest written as the vault writes links. Each ${kind} that changes is written once, and a report says what was done.` +
		(kind === 'mirror' ? MIRROR_NOTE : '');
	new ConfirmModal(app, `Fix links in all ${many}?`, message, 'Fix links', () => fixAll(app, paths, kind)).open();
}

async function fixAll(app: App, paths: readonly string[], kind: CopyKind): Promise<void> {
	const progress = new Notice('Fixing links…', 0);
	const results: NoteLinks[] = [];
	try {
		for (const [i, path] of paths.entries()) {
			progress.setMessage(`Fixing links in ${kind} ${i + 1} of ${paths.length}…`);
			results.push(await fixOne(app, path));
		}
	} finally {
		progress.hide();
	}
	new LinkReportModal(app, { title: kind === 'fork' ? 'Fork links' : 'Mirror links', report: linkReport(results, kind) }).open();
}

/** Fixes the links of the note at `path`. Never throws: what went wrong is in the result. */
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
