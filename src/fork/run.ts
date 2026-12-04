// Forking source files into the vault (docs/features/fork.md): the Obsidian side of fork.ts.

import { App, normalizePath, Notice, TFile } from 'obsidian';
import { attachmentsText, noAttachments, troubled, type AttachmentsCopied } from '../copy/attachments.ts';
import { copiesOf, firstByPath, inPathOrder, isCopyable, type CopySource } from '../copy/copy.ts';
import { splitLink } from '../copy/link-text.ts';
import { wrap } from '../copy/review.ts';
import { webText } from '../copy/risk.ts';
import { checkBeforeCopy, type CopyPlan } from '../copy/risk-run.ts';
import { placeProblem } from '../copy/place.ts';
import { needCopyPath, pluginFolders, type CopyPlace } from '../copy/place-run.ts';
import { noteParts, writeWithProvenance } from '../copy/run.ts';
import { openPreview } from '../preview/run.ts';
import type PublicTxtPlugin from '../main.ts';
import { forkedMeta, mirrorFolderOf } from '../mirror/mirror.ts';
import { scanForks, scanMirrors } from '../sources/forks.ts';
import type { RemoteHost, Tree } from '../remote/host.ts';
import { errorText, vaultHost } from '../remote/vault-host.ts';
import { readMirrorMeta, setReview, writeForkMeta, type ForkMeta, type Mirror } from '../sources/fork-meta.ts';
import { ForkModal } from '../ui/fork-modal.ts';
import { ensureFolder } from '../util/vault.ts';
import { copyForkAttachments, type ForkedNote } from './attachments-run.ts';
import { initialDestination, type PlannedFork, type VaultLook } from './destination.ts';
import { newForkMeta } from './fork.ts';
import { nameOf } from '../links/links.ts';
import { linkNew, type LinkWork } from '../links/run.ts';

/**
 * Forks `paths` from a source: asks where they go (`ForkModal`), then writes them, with the
 * attachments beside each upstream. A file the vault mirrors isn't fetched: its mirror moves
 * there and becomes the fork. One file ends with its note open, and a failure shows in the modal.
 * Several are each tried, and one notice says how it went. Pages read from the source are read
 * once the modal is answered, and checked: if any holds content that runs, the user is asked once
 * (`checkBeforeCopy`). Mirrors forked aren't: they are in the vault already.
 */
export async function startFork(plugin: PublicTxtPlugin, from: CopySource, paths: readonly string[], { done, chosen, checked }: ForkOptions = {}): Promise<void> {
	const { app, data } = plugin;
	try {
		const host = vaultHost(app, data);
		const mirrors = firstByPath(inPathOrder(scanMirrors(app)), from);
		if (chosen) mirrors.set(chosen.meta.path, chosen);
		const fresh = paths.filter((p) => !mirrors.has(p));
		let files: Tree['files'] = new Map();
		if (fresh.length) {
			if (!from.head) throw new Error(`${fresh[0]} is not mirrored: check ${from.name} first.`);
			({ files } = await host.tree(from.url, from.head.tree));
		}
		const [only] = paths;
		if (paths.length === 1 && only !== undefined && !mirrors.has(only)) {
			if (!isCopyable(only)) throw new Error(`Only Markdown files can be forked: ${only}.`);
			if (!files.has(only)) throw new Error(`${only} is not in ${from.head?.branch ?? from.name} any more.`);
		}

		// A mirror moved out of its mirror folder by hand may be forked where it is: its own path isn't in its way.
		// In its mirror folder it may not (`placeProblem`).
		const moving = new Set(paths.map((p) => mirrors.get(p)?.path).filter((p): p is string => p !== undefined));
		const place: CopyPlace = { kind: 'fork', folders: pluginFolders(app, data) };
		const look = lookAt(app, place);
		const vault: VaultLook = { ...look, taken: (p) => look.taken(p) && !moving.has(normalizePath(p)) };
		const initial = initialDestination(paths, data);
		const forks = scanForks(app);
		const earlier = new Map(paths.map((p) => [p, copiesOf(forks, from, p).map((f) => f.path)]));
		const mirrored = new Map([...mirrors].map(([p, m]) => [p, m.path]));

		const moved: string[] = [];
		const forked: ForkedNote[] = [];
		let texts = new Map<string, string>();
		let review = new Set<string>();
		const one = async (fork: PlannedFork): Promise<TFile> => {
			const mirror = mirrors.get(fork.path);
			const { file, text } = mirror ? await forkMirror(app, place, mirror, normalizePath(fork.to)) : await forkTo(app, place, from, files, texts, fork, review.has(fork.path));
			if (mirror) moved.push(fork.path);
			forked.push({ path: fork.path, text, to: file.path, mirrored: mirror !== undefined });
			return file;
		};
		const submit = async (chosenPlan: readonly PlannedFork[], work: LinkWork): Promise<string | null> => {
			let asked: CopyPlan;
			let previewing = false;
			try {
				texts = await readFresh(host, from, files, chosenPlan.filter((f) => !mirrors.has(f.path)));
				const pages = [...chosenPlan].flatMap((f) => {
					const text = textOf(files, texts, f.path);
					return mirrors.has(f.path) || text === undefined ? [] : [{ path: f.path, text }];
				});
				const preview = from.head ? (path: string) => ((previewing = true), void openPreview(app, data, from, path)) : undefined;
				const a = await checkBeforeCopy(app, 'Fork', pages, { checked, preview, review: true });
				// Previewing, the modal closes: the user forks from the preview.
				if (!a) return previewing ? null : 'Nothing was forked.';
				asked = a;
				review = a.review;
			} catch (e) {
				return errorText(e);
			}
			const plan = chosenPlan.filter((f) => !asked.skip.has(f.path));
			if (!plan.length) return 'Nothing was forked.';
			const [single] = plan;
			let written: TFile[];
			let told: { text: string; sticky: boolean };
			try {
				if (plan.length === 1 && single) {
					const file = await one(single);
					const mirror = mirrored.get(single.path);
					written = [file];
					told = { text: mirror === undefined || mirror === file.path ? `Forked ${single.path} to ${file.path}.` : `Forked ${single.path}: its mirror moved to ${file.path}.`, sticky: false };
				} else ({ written, told } = await forkSeveral(from, plan, one));
			} catch (e) {
				// A mirror may have moved before its keys failed to change: it is where it is now.
				return errorText(e);
			}
			// The mirrors forked are mirrors no more, and the files are forked: the last check in line.
			plugin.mirrorsNow(from.url, { drop: moved, forked: forked.map((f) => f.path) });
			done?.();
			const att = await forkAttachments(app, host, from, files, mirrorFolderOf(data.communityFolder, from.folder, from.name), forked, place);
			const skipped = asked.skip.size ? `Not forked, as you chose: ${[...asked.skip].join(', ')}.` : null;
			const web = webText(asked.web.filter((p) => forked.some((f) => f.path === p)));
			const wrapped = forked.filter((f) => review.has(f.path)).map((f) => f.to);
			const forReview = wrapped.length ? `Wrapped for review, as plain text: ${wrapped.join(', ')}. To make one a note, use Make this fork for review a note.` : null;
			new Notice([told.text, forReview, skipped, web, ...attachmentsText(att)].filter((l) => l !== null).join('\n'), told.sticky || troubled(att) ? 0 : undefined);
			// Opened once its attachments are there, so they show.
			if (plan.length === 1 && written[0]) await app.workspace.getLeaf(false).openFile(written[0]);
			void linkNew(app, written, work);
			return null;
		};
		new ForkModal(app, { from: from.name, paths, initial, earlier, mirrored, vault }, submit).open();
	} catch (e) {
		new Notice(errorText(e));
	}
}

/** Copies the forks' attachments; a failure to is one of them. */
async function forkAttachments(app: App, host: RemoteHost, from: CopySource, files: Tree['files'], mirrorFolder: string, forked: readonly ForkedNote[], place: CopyPlace): Promise<AttachmentsCopied> {
	try {
		return await copyForkAttachments(app, host, from.url, files, mirrorFolder, forked, place);
	} catch (e) {
		return { ...noAttachments(), failed: [errorText(e)] };
	}
}

/** How `startFork` is called. */
export interface ForkOptions {
	/** Runs once anything may have been written; not when the user cancels. */
	done?: () => void;
	/** The mirror to fork, for a file mirrored more than once; else the first by path. */
	chosen?: Mirror;
	/** The pages were checked already, where their alert was on screen: nothing is asked. */
	checked?: boolean;
}

/** The text of the forks to be read from the source, by blob: one fetch for them all. One that can't be read is left out. */
async function readFresh(host: RemoteHost, from: CopySource, files: Tree['files'], plan: readonly PlannedFork[]): Promise<Map<string, string>> {
	const blobs = plan.map((f) => files.get(f.path)).filter((b): b is string => b !== undefined);
	return blobs.length ? host.blobs(from.url, [...new Set(blobs)]) : new Map();
}

/** The text read for the upstream file `path`, if it was. */
function textOf(files: Tree['files'], texts: ReadonlyMap<string, string>, path: string): string | undefined {
	const blob = files.get(path);
	return blob === undefined ? undefined : texts.get(blob);
}

/** Forks each file in turn, going on past one that fails. Returns the notes written, and how it went. */
async function forkSeveral(from: CopySource, plan: readonly PlannedFork[], one: (fork: PlannedFork) => Promise<TFile>): Promise<{ written: TFile[]; told: { text: string; sticky: boolean } }> {
	const failed: string[] = [];
	const written: TFile[] = [];
	for (const fork of plan) {
		try {
			written.push(await one(fork));
		} catch (e) {
			failed.push(`${fork.path}: ${errorText(e)}`);
		}
	}
	const forked = plan.length - failed.length;
	if (failed.length === 0) return { written, told: { text: `Forked ${forked} files from ${from.name}.`, sticky: false } };
	// Stays until dismissed: it is the only record of what didn't fork.
	return { written, told: { text: [`Forked ${forked} of ${plan.length} files from ${from.name}. Not forked:`, ...failed].join('\n'), sticky: true } };
}

/** Writes the file as read at the source's head to its planned vault path as a fork. Gives the note and upstream's text. */
async function forkTo(app: App, place: CopyPlace, from: CopySource, files: Tree['files'], texts: ReadonlyMap<string, string>, fork: PlannedFork, review: boolean): Promise<{ file: TFile; text: string }> {
	const blob = files.get(fork.path);
	if (!from.head || !blob) throw new Error(`Not in ${from.head?.branch ?? from.name} any more.`);
	const text = texts.get(blob);
	if (text === undefined) throw new Error(`It can't be read from ${from.name}.`);
	return { file: await writeFork(app, place, normalizePath(fork.to), text, newForkMeta(from, fork.path, from.head, blob, new Date()), review), text };
}

/**
 * Makes the mirror the user's fork: moves its note to `to` (Obsidian updates the links to it,
 * mirrors' aside) and renames its `mirror_*` keys to `fork_*`. Its text stays as it is: the version it mirrors, and
 * anything edited in it. Moved, never copied: two notes of one name would split every link by name.
 */
async function forkMirror(app: App, place: CopyPlace, mirror: Mirror, to: string): Promise<{ file: TFile; text: string }> {
	const file = app.vault.getFileByPath(mirror.path);
	if (!file) throw new Error(`${mirror.path} is gone.`);
	// From the file, not the metadata cache, which may lag.
	const text = await app.vault.read(file);
	const meta = readMirrorMeta(noteParts(text).front);
	if (!meta || meta.path !== mirror.meta.path) throw new Error(`${mirror.path} is no longer a mirror of ${mirror.meta.path}.`);
	if (to !== file.path) {
		needCopyPath(app, place, to);
		if (app.vault.getAbstractFileByPath(to)) throw new Error(`${to} already exists.`);
		const slash = to.lastIndexOf('/');
		if (slash > 0) await ensureFolder(app, to.slice(0, slash));
		await moveMirror(app, file, to);
	}
	await app.fileManager.processFrontMatter(file, (front: Record<string, unknown>) => {
		writeForkMeta(front, forkedMeta(meta, new Date()));
	});
	return { file, text };
}

/**
 * Moves a mirror's note to `to`. Obsidian updates the links to it, even those by name, which go
 * to it still: in the vault's link format, so `[[b]]` can become `[[../../x/b]]`. The user's notes
 * keep that. Mirrors, and this note, get their text back: their links stay as upstream wrote them.
 */
async function moveMirror(app: App, file: TFile, to: string): Promise<void> {
	const names = [nameOf(file.path), nameOf(to)];
	const before: [TFile, string][] = [[file, await app.vault.read(file)]];
	for (const m of scanMirrors(app)) {
		const mirror = app.vault.getFileByPath(m.path);
		if (!mirror || mirror === file) continue;
		const cache = app.metadataCache.getFileCache(mirror);
		const links = [...(cache?.links ?? []), ...(cache?.embeds ?? []), ...(cache?.frontmatterLinks ?? [])];
		if (links.some((l) => names.includes(nameOf(splitLink(l.link).path)))) before.push([mirror, await app.vault.read(mirror)]);
	}
	try {
		// Done once the links are updated, or the user says not to.
		await app.fileManager.renameFile(file, to);
	} finally {
		for (const [note, text] of before) {
			if ((await app.vault.read(note)) !== text) await app.vault.modify(note, text);
		}
	}
}

/** The vault as the fork modal needs to see it; `place`: where forks may not go. */
function lookAt(app: App, place: CopyPlace): VaultLook {
	return {
		refused: (path) => placeProblem(normalizePath(path), place.kind, place.folders),
		taken: (path) => app.vault.getAbstractFileByPath(normalizePath(path)) !== null,
		folderExists: (folder) => app.vault.getFolderByPath(normalizePath(folder)) !== null,
		isFile: (path) => app.vault.getFileByPath(normalizePath(path)) !== null,
	};
}

/** Creates the note at `path` with `text` and the fork's provenance keys added; `review`: wrapped for review. Never overwrites, nor writes where `place` keeps it out of. */
export async function writeFork(app: App, place: CopyPlace, path: string, text: string, meta: ForkMeta, review = false): Promise<TFile> {
	return writeWithProvenance(app, place, path, review ? wrap(text) : text, (front) => {
		writeForkMeta(front, meta);
		setReview(front, review);
	});
}
