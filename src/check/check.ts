// One check of one source: what's new, mirrors, forks (docs/features/check.md). Pure: the remote
// host is passed in, so tests use a fake one.

import { SEEN_GONE, type Fork, type ForkMeta, type Mirror } from '../sources/fork-meta.ts';
import type { Source, SourceState } from '../sources/schema.ts';
import type { Change, Head, RemoteHost } from '../remote/host.ts';
import { copiesByPath, inPathOrder, type Remote } from '../copy/copy.ts';

/** Why "what's new" lists every file instead of the changes. */
export type NewReason = 'first-check' | 'history-rewritten';

/** An upstream file that changed under its mirrors: they hold an older version, or it is gone. */
export interface MirrorChange {
	/** The upstream file (`mirror_path`). */
	path: string;
	status: 'modified' | 'removed';
	/** Blob of `path` at head; `null` when removed. */
	blob: string | null;
	/** Its mirrors that aren't that version, by vault path. One, unless a mirror was copied by hand. */
	notes: Mirror[];
}

/** An upstream file that changed under the notes forked from it. */
export interface ForkChange {
	/** The upstream file (`fork_path`). */
	path: string;
	status: 'modified' | 'removed';
	/** Blob of `path` at head; `null` when removed. */
	blob: string | null;
	/** The notes forked from it, latest first. */
	copies: Fork[];
}

/** What one check of a source found. Never changed in place. */
export interface SourceCheck {
	readonly url: string;
	readonly head: Head;
	/** Changes since `seenCommit`, within `include`. */
	readonly changes: readonly Change[];
	/** Set when `changes` lists every file in `include`. */
	readonly reason: NewReason | null;
	/** Paths of the `changes` that match the source's followed tags; `null`: it follows none, so all do. */
	readonly followed: ReadonlySet<string> | null;
	readonly mirrors: readonly MirrorChange[];
	/** Every upstream path the user mirrors, changed or not → its mirror note (the first by path). */
	readonly mirrored: ReadonlyMap<string, string>;
	readonly forks: readonly ForkChange[];
	/** Every upstream path the user has a fork of, changed or not: the view marks those files. */
	readonly forked: ReadonlySet<string>;
	/** Every file at head within `include`, sorted: what "all files" lists, whatever was seen. */
	readonly files: readonly string[];
}

/** A path within `include` prefixes; empty `include`: the whole repo. */
export function inInclude(path: string, include: readonly string[]): boolean {
	return include.length === 0 || include.some((p) => path.startsWith(p));
}

export async function checkSource(host: RemoteHost, source: Source & Remote, state: SourceState | undefined, forks: readonly Fork[], mirrors: readonly Mirror[] = []): Promise<SourceCheck> {
	const head = await host.head(source.url, source.branch);
	const { files } = await host.tree(source.url, head.tree);
	const all = [...files.keys()].filter((p) => inInclude(p, source.include)).sort();
	const seen = state?.seenCommit ?? null;

	let changes: Change[] | null = [];
	let reason: NewReason | null = null;
	if (seen === null) reason = 'first-check';
	else if (seen !== head.commit) {
		changes = await host.changes(source.url, seen, head.commit);
		if (changes === null) reason = 'history-rewritten';
	}
	if (reason) changes = [...files.keys()].sort().map((path) => ({ path, status: 'added' as const, from: null }));
	const inScope = (changes ?? []).filter((c) => inInclude(c.path, source.include) || (c.from !== null && inInclude(c.from, source.include)));

	const byPath = copiesByPath(forks, source);
	const mine = mirrorsByPath(source, mirrors);
	const mirrored = new Map([...mine].map(([path, notes]) => [path, notes[0]?.path ?? '']));
	return { url: source.url, head, changes: inScope, reason, followed: null, mirrors: mirrorChanges(mine, files), mirrored, forks: forkChanges(byPath, files), forked: new Set(byPath.keys()), files: all };
}

/** This source's mirrors by the upstream file they are of, each list by vault path. */
function mirrorsByPath(source: Remote, mirrors: readonly Mirror[]): Map<string, Mirror[]> {
	return copiesByPath(inPathOrder(mirrors), source);
}

/** The upstream files whose mirrors aren't what is at head, by path. */
function mirrorChanges(byPath: ReadonlyMap<string, Mirror[]>, files: ReadonlyMap<string, string>): MirrorChange[] {
	const out: MirrorChange[] = [];
	for (const path of [...byPath.keys()].sort()) {
		const blob = files.get(path) ?? null;
		const notes = (byPath.get(path) ?? []).filter((m) => m.meta.blob !== blob);
		if (notes.length) out.push({ path, status: blob ? 'modified' : 'removed', blob, notes });
	}
	return out;
}

/** The upstream files that changed under their copies, by path: listed while any copy isn't settled for what is at head. */
function forkChanges(byPath: ReadonlyMap<string, Fork[]>, files: ReadonlyMap<string, string>): ForkChange[] {
	const out: ForkChange[] = [];
	for (const path of [...byPath.keys()].sort()) {
		const copies = byPath.get(path) ?? [];
		const blob = files.get(path) ?? null;
		if (copies.every((f) => isSettled(f.meta, blob))) continue;
		out.push({ path, status: blob ? 'modified' : 'removed', blob, copies: latestFirst(copies) });
	}
	return out;
}

/**
 * Whether a fork needs nothing done about the upstream `blob` (`null`: the file is gone): its
 * text came from it, or the user has dealt with it (`fork_seen`).
 */
export function isSettled(meta: ForkMeta, blob: string | null): boolean {
	if (blob === null) return meta.seen === SEEN_GONE;
	return meta.blob === blob || meta.seen === blob;
}

/** Copies by their date, newest first; one without a date is older than any with; ties by path, in byte order. */
export function latestFirst<T extends { path: string; meta: { date: string | null } }>(forks: readonly T[]): T[] {
	const time = (f: T) => {
		const t = f.meta.date === null ? NaN : Date.parse(f.meta.date);
		return Number.isNaN(t) ? -Infinity : t;
	};
	return [...forks].sort((a, b) => {
		const [ta, tb] = [time(a), time(b)];
		if (ta !== tb) return ta > tb ? -1 : 1;
		return a.path < b.path ? -1 : a.path > b.path ? 1 : 0;
	});
}

/** What was just done to a source's mirrors, or forks made. */
export interface MirrorsNow {
	/** Upstream path → its new mirror note. */
	add?: ReadonlyMap<string, string>;
	/** Upstream paths not mirrored any more. */
	drop?: readonly string[];
	/** Upstream paths whose mirrors are what is at head. */
	settled?: readonly string[];
	/** Upstream paths just forked, at the check's head: forked now, and settled. */
	forked?: readonly string[];
}

/**
 * The check `c` in line with what was just done to its mirrors. The metadata cache lags a write,
 * so this isn't read from the vault.
 */
export function withMirrors(c: SourceCheck, { add = new Map(), drop = [], settled = [], forked = [] }: MirrorsNow): SourceCheck {
	const mirrored = new Map([...c.mirrored, ...add]);
	for (const path of drop) mirrored.delete(path);
	const off = new Set([...drop, ...settled]);
	const next = { ...c, mirrored, mirrors: c.mirrors.filter((m) => !off.has(m.path)) };
	if (!forked.length) return next;
	return { ...next, forked: new Set([...c.forked, ...forked]), forks: c.forks.filter((f) => !forked.includes(f.path)) };
}

/**
 * Whether a change is dealt with: the file is still upstream, you have a copy of it, and none
 * is behind head (no stale mirror, no unsettled fork). What's new still lists it, marked, until
 * **Mark as seen**.
 */
export function isUpToDate(c: SourceCheck, change: { path: string; status: string | null }): boolean {
	const { path } = change;
	if (change.status === 'removed' || (!c.mirrored.has(path) && !c.forked.has(path))) return false;
	return !c.mirrors.some((m) => m.path === path) && !c.forks.some((f) => f.path === path);
}

/** State after a check, before it is acknowledged: only `checkedAt` moves. */
export function checked(state: SourceState | undefined, at: string): SourceState {
	return { seenCommit: state?.seenCommit ?? null, checkedAt: at };
}

/**
 * Every source's state after a run that started at `at`, from the state as it is now (`state`):
 * `checkedAt` moves for each source checked (`ok`), one that failed keeps what it has, and one
 * not in `sources` (no longer followed) is dropped. From the state now, not as it was when the
 * run started: what the user acknowledged while it ran stays.
 */
export function checkedAll(state: Readonly<Record<string, SourceState>>, sources: readonly { url: string; ok: boolean }[], at: string): Record<string, SourceState> {
	const out: Record<string, SourceState> = {};
	for (const s of sources) {
		const now = state[s.url];
		if (s.ok) out[s.url] = checked(now, at);
		else if (now) out[s.url] = now;
	}
	return out;
}

/** State after acknowledging a check: `seenCommit` moves to head. */
export function acknowledged(c: SourceCheck, at: string): SourceState {
	return { seenCommit: c.head.commit, checkedAt: at };
}

/** Whether a check found anything to show. */
export function hasNews(c: SourceCheck): boolean {
	return c.changes.length > 0 || c.mirrors.length > 0 || c.forks.length > 0;
}
