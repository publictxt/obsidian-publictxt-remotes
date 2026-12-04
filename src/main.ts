import { debounce, Notice, Plugin, type TAbstractFile } from 'obsidian';
import { normalizeData, type CheckFrom, type PublicTxtData } from './sources/schema.ts';
import { isFollowPath } from './sources/follow-note.ts';
import { acknowledged, checked, checkedAll, withMirrors, type MirrorsNow, type SourceCheck } from './check/check.ts';
import { checkOne, runCheck, type CheckRun, type SourceResult } from './check/run.ts';
import { errorText } from './remote/vault-host.ts';
import { PublicTxtSettingTab } from './settings.ts';
import { CheckView, VIEW_TYPE_CHECK } from './ui/check-view.ts';
import { UpstreamView } from './ui/upstream-view.ts';
import { PreviewView } from './ui/preview-view.ts';
import { VIEW_TYPE_PREVIEW } from './preview/run.ts';
import { forkActiveMirror, forkFromSource, mirrorFromSource, previewFromSource } from './fork/command.ts';
import { stopMirroringActive } from './mirror/run.ts';
import { VIEW_TYPE_UPSTREAM } from './compare/run.ts';
import { compareActiveFork } from './fork/compare-run.ts';
import { unwrapActive } from './fork/review-run.ts';
import { convertActive, fixActive, matchActive, type LinkWork } from './links/run.ts';
import { workAtCursor } from './links/cursor-run.ts';
import { fixAllCopies } from './links/all-run.ts';
import { LinkReportView, VIEW_TYPE_LINK_REPORT } from './ui/link-report.ts';
import { ForkLists } from './fork/fork-lists.ts';
import { snapshotAndTell } from './snapshot/run.ts';
import { SourceTags } from './tags/run.ts';
import type { TagCombo } from './tags/combo.ts';
import { followMoreTags } from './sources/follows.ts';

export default class PublicTxtPlugin extends Plugin {
	/** Everything in data.json, always normalized (docs/features/sources.md). */
	data!: PublicTxtData;
	/** The last check, in memory only. */
	lastRun: CheckRun | null = null;
	/** Progress text while a check runs; `null` otherwise. */
	checking: string | null = null;
	/** Keeps follow notes' mirror and fork lists current. */
	forkLists!: ForkLists;
	/** The tags of checked sources, once they are used. */
	tags!: SourceTags;

	async onload() {
		this.data = normalizeData(await this.loadData());
		this.tags = new SourceTags(this, () => this.renderViews());
		const tab = new PublicTxtSettingTab(this.app, this);
		this.addSettingTab(tab);

		this.registerView(VIEW_TYPE_CHECK, (leaf) => new CheckView(leaf, this));
		this.registerView(VIEW_TYPE_UPSTREAM, (leaf) => new UpstreamView(leaf, this));
		this.registerView(VIEW_TYPE_PREVIEW, (leaf) => new PreviewView(leaf, this));
		this.registerView(VIEW_TYPE_LINK_REPORT, (leaf) => new LinkReportView(leaf));
		this.addRibbonIcon('git-compare', 'Check sources', () => void this.showAndCheck());
		this.addCommand({ id: 'check-sources', name: 'Check sources', callback: () => void this.showAndCheck() });
		this.addCommand({ id: 'open-check-view', name: 'Open check view', callback: () => void this.showCheckView() });
		this.addCommand({ id: 'mirror-file', name: 'Mirror a file from a source', callback: () => mirrorFromSource(this) });
		this.addCommand({ id: 'stop-mirroring', name: 'Stop mirroring this note', callback: () => stopMirroringActive(this) });
		this.addCommand({ id: 'fork-mirror', name: 'Fork this mirror', callback: () => forkActiveMirror(this) });
		this.addCommand({ id: 'fork-file', name: 'Fork a file from a source', callback: () => forkFromSource(this) });
		this.addCommand({ id: 'preview-file', name: 'Preview a file from a source', callback: () => previewFromSource(this) });
		this.addCommand({ id: 'compare-fork', name: 'Compare this fork with upstream', callback: () => void compareActiveFork(this.app, this.data) });
		this.addCommand({ id: 'unwrap-fork', name: 'Make this fork for review a note', callback: () => void unwrapActive(this.app) });
		this.addCommand({ id: 'convert-links', name: "Convert links in this note to the vault's link format", callback: () => void convertActive(this.app) });
		this.addCommand({ id: 'match-links', name: 'Match links in this note', callback: () => void matchActive(this.app) });
		this.addCommand({ id: 'fix-links', name: 'Fix links in this note (convert and match)', callback: () => void fixActive(this.app) });
		this.addCommand({ id: 'fix-fork-links', name: 'Fix links in all forks (convert and match)', callback: () => fixAllCopies(this.app, 'fork') });
		this.addCommand({ id: 'fix-mirror-links', name: 'Fix links in all mirrors (convert and match)', callback: () => fixAllCopies(this.app, 'mirror') });
		const atCursor = (id: string, name: string, work: LinkWork) =>
			this.addCommand({ id, name, editorCallback: (editor, ctx) => workAtCursor(this.app, editor, ctx.file, work) });
		atCursor('convert-link-at-cursor', "Convert link under cursor to the vault's link format", { convert: true, match: false });
		atCursor('match-link-at-cursor', 'Match link under cursor', { convert: false, match: true });
		atCursor('fix-link-at-cursor', 'Fix link under cursor (convert and match)', { convert: true, match: true });
		this.addCommand({ id: 'update-page-lists', name: 'Update mirror and fork lists in follow notes', callback: () => void this.forkLists.update(true) });

		this.forkLists = new ForkLists(this);
		this.forkLists.register();

		// The settings tab lists follow notes; redraw it when one changes.
		const touched = (f: TAbstractFile, oldPath?: string) => {
			if (isFollowPath(f.path) || (oldPath !== undefined && isFollowPath(oldPath))) tab.refresh();
		};
		this.registerEvent(this.app.metadataCache.on('changed', (f) => touched(f)));
		this.registerEvent(this.app.vault.on('delete', (f) => touched(f)));
		this.registerEvent(this.app.vault.on('rename', (f, oldPath) => touched(f, oldPath)));
	}

	/** Normalizes `next`, keeps it, and writes it to data.json. */
	async save(next: PublicTxtData): Promise<void> {
		this.data = normalizeData(next);
		await this.saveData(this.data);
	}

	/**
	 * Normalizes `next` and keeps it now, and writes data.json once the calls stop: for a field
	 * being typed in, where `save` would write the file at every key.
	 */
	saveSoon(next: PublicTxtData): void {
		this.data = normalizeData(next);
		this.writeSoon();
	}

	private readonly writeSoon = debounce(() => void this.saveData(this.data), 500, true);

	onunload(): void {
		// Anything typed and not yet written.
		this.writeSoon.run();
		this.tags?.stop();
	}

	/** Checks every source; saves `checkedAt`, keeps the results for the view. */
	async check(): Promise<void> {
		if (this.checking !== null) return;
		await this.whileChecking('Checking…', async () => {
			// Not as Obsidian starts: with the metadata cache half loaded, follow notes read as
			// invalid, and the state of every source would be dropped as no longer followed.
			await new Promise<void>((ready) => this.app.workspace.onLayoutReady(ready));
			const run = await runCheck(this.app, this.data, this.tags, (done, total) => {
				this.checking = `Checking ${Math.min(done + 1, total)} of ${total}…`;
				this.renderViews();
			});
			this.lastRun = run;
			// From the state as it is now: a source acknowledged while this ran keeps that.
			const sources = run.results.map((r) => ({ url: r.follow.url, ok: r.check !== null }));
			await this.save({ ...this.data, state: checkedAll(this.data.state, sources, run.at) });
		});
	}

	/**
	 * Chooses where the hosted source `url` is checked from, its local copy or the network, and
	 * checks it again from there: the others keep the last run's results.
	 */
	async checkFrom(url: string, from: CheckFrom): Promise<void> {
		const run = this.lastRun;
		const follow = run?.results.find((r) => r.follow.url === url)?.follow;
		if (!run || !follow || this.checking !== null) return;
		await this.whileChecking(`Checking ${follow.name}…`, async () => {
			await this.save({ ...this.data, checkFrom: { ...this.data.checkFrom, [follow.name]: from } });
			const result = await checkOne(this.app, this.data, this.tags, follow);
			// Into the run as it is now: another source may have been acknowledged meanwhile.
			const now = this.lastRun ?? run;
			this.lastRun = { ...now, results: now.results.map((r) => (r.follow.url === url ? result : r)) };
			if (result.check) await this.save({ ...this.data, state: { ...this.data.state, [url]: checked(this.data.state[url], new Date().toISOString()) } });
		});
	}

	/** Runs `job` with `label` as the views' progress text; an error is a notice. */
	private async whileChecking(label: string, job: () => Promise<void>): Promise<void> {
		this.checking = label;
		this.renderViews();
		try {
			await job();
		} catch (e) {
			new Notice(errorText(e));
		} finally {
			this.checking = null;
			this.renderViews();
		}
	}

	/** Moves a source's `seenCommit` to the last check's head. */
	async acknowledge(url: string): Promise<void> {
		const c = this.checkOf(url);
		if (!c) return;
		await this.save({ ...this.data, state: { ...this.data.state, [url]: acknowledged(c, new Date().toISOString()) } });
		// Mirrors and forks stay: each is dealt with on its own (docs/features/mirror.md, fork-update.md).
		this.replaceCheck(c, { ...c, changes: [], reason: null });
	}

	/** Brings the last check of the source `url` in line with what was just done to its mirrors. */
	mirrorsNow(url: string, now: MirrorsNow): void {
		const c = this.checkOf(url);
		if (c) this.replaceCheck(c, withMirrors(c, now));
	}

	/** Drops an upstream file from the last check's forks: every note forked from it is settled. */
	forkSettled(url: string, path: string): void {
		const c = this.checkOf(url);
		if (c) this.replaceCheck(c, { ...c, forks: c.forks.filter((f) => f.path !== path) });
	}

	/**
	 * Adds `more` to the followed tags of the source `url`, and matches the last check's changes
	 * with them all: no new check is needed.
	 */
	async followTags(url: string, more: readonly TagCombo[]): Promise<void> {
		const r = this.lastRun?.results.find((x) => x.follow.url === url);
		if (!r) return;
		const follow = { ...r.follow, followTags: await followMoreTags(this.app, r.follow.path, more) };
		const seen = this.data.state[url]?.seenCommit ?? null;
		const next: SourceResult = r.check ? { follow, check: { ...r.check, followed: await this.tags.followed(r.check, follow.followTags, seen) }, error: null } : { ...r, follow };
		// Into the run as it is now, unless a check replaced this result meanwhile.
		const run = this.lastRun;
		if (!run?.results.includes(r)) return;
		this.lastRun = { ...run, results: run.results.map((x) => (x === r ? next : x)) };
		this.renderViews();
	}

	/** The last check of the source `url`, if it was checked without an error. */
	private checkOf(url: string): SourceCheck | null {
		return this.lastRun?.results.find((r) => r.check?.url === url)?.check ?? null;
	}

	/**
	 * Puts `next` in place of `old` in the last run and draws it. A run and its checks are never
	 * changed in place: a new run, with new results. Nothing happens if `old` isn't in the last
	 * run any more (a new check finished meanwhile).
	 */
	private replaceCheck(old: SourceCheck, next: SourceCheck): void {
		const run = this.lastRun;
		if (!run?.results.some((r) => r.check === old)) return;
		this.lastRun = { ...run, results: run.results.map((r) => (r.check === old ? { ...r, check: next } : r)) };
		this.renderViews();
	}

	/**
	 * Commits what changed in the folder on this computer of the source `url`, as shown in the
	 * last check: a local source's, or a hosted source's local copy. Checks again if anything was
	 * committed.
	 */
	async snapshot(url: string): Promise<void> {
		const follow = this.lastRun?.results.find((r) => r.follow.url === url)?.follow;
		if (!follow) return;
		await snapshotAndTell(this.app, this.data, follow, () => this.check());
	}

	private async showAndCheck(): Promise<void> {
		await this.showCheckView();
		await this.check();
	}

	private async showCheckView(): Promise<void> {
		const { workspace } = this.app;
		let leaf = workspace.getLeavesOfType(VIEW_TYPE_CHECK)[0] ?? null;
		if (!leaf) {
			leaf = workspace.getRightLeaf(false);
			await leaf?.setViewState({ type: VIEW_TYPE_CHECK, active: true });
		}
		if (leaf) await workspace.revealLeaf(leaf);
	}

	private renderViews(): void {
		for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE_CHECK)) {
			if (leaf.view instanceof CheckView) leaf.view.render();
		}
	}
}
