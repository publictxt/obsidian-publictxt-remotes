// RemoteHost over the git CLI, one bare partial clone per source
// (docs/features/git.md). Pure: the process runner is injected, so
// this module has no Node imports; src/remote/git-process.ts is the real one.

import { isLocalRepo, localName } from '../sources/repo-url.ts';
import { isRepoFilePath, isSha } from '../util/validate.ts';
import { parseBatch } from './cat-file.ts';
import { RemoteError, type Change, type ChangeStatus, type DiffStat, type Head, type RemoteHost, type Tree } from './host.ts';

export interface GitResult {
	code: number;
	stdout: string;
	stderr: string;
}

export interface RunOptions {
	/** What git reads on its standard input. */
	input?: string;
	/** `true`: `stdout` is binary text, a character per byte (latin1), not UTF-8. */
	binary?: boolean;
	/** `false`: an object missing from a partial clone is missing, and not asked of the remote. */
	lazyFetch?: boolean;
}

/** Runs `git <args>` in `cwd` (no shell). Rejects with `RemoteError('no-git')` if git can't start. */
export type RunGit = (args: string[], cwd: string | null, options?: RunOptions) => Promise<GitResult>;

/** Runs git and throws a `RemoteError('git')` unless its exit code is one of `ok`. */
export async function gitOrThrow(run: RunGit, args: string[], cwd: string | null, ok: number[] = [0]): Promise<GitResult> {
	const r = await run(args, cwd);
	if (!ok.includes(r.code)) {
		throw new RemoteError('git', `git ${args[0] ?? ''} failed: ${r.stderr.trim() || `exit ${r.code}`}`);
	}
	return r;
}

export interface GitHostOptions {
	run: RunGit;
	/** Absolute folder holding the clones: the vault's `.clones/` by default (docs/features/git.md). */
	cacheDir: string;
	/** Joins path segments; `path.join` in the plugin. */
	join: (...parts: string[]) => string;
	/** Whether a path exists. */
	exists: (path: string) => Promise<boolean>;
	/**
	 * Source key → what git clones and fetches from: a local source's folder, a hosted source's
	 * local copy, else its URL. Throws if it can't be resolved (a local source with no folder
	 * on this computer). Absent: the key is the URL.
	 */
	remote?: (repo: string) => string;
	/**
	 * The per-clone queues, to share between hosts over the same clones: the plugin makes a host
	 * per operation, and they must still take turns. Absent: this host's own.
	 */
	queues?: Map<string, Promise<unknown>>;
	/**
	 * Writes `text` to the file at `path` unless there is one, making its folder. Used for the
	 * cache folder's `.gitignore` (`CACHE_GITIGNORE`). Absent: nothing is written.
	 */
	writeIfMissing?: (path: string, text: string) => Promise<void>;
}

/** The cache folder's own `.gitignore`: all of it, itself too, so no repo it is in commits the clones. */
export const CACHE_GITIGNORE = '# Written by PublicTxt Remotes: its clones of your sources, never to be committed.\n*\n';

/** Blobs asked for in one fetch: well under any limit on a command line's length. */
const PREFETCH_BATCH = 200;

const STATUS: Record<string, ChangeStatus> = {
	A: 'added',
	C: 'added',
	M: 'modified',
	T: 'modified',
	D: 'removed',
	R: 'renamed',
};

/**
 * Where a repo's clone goes under the cache folder: `https://host/owner/repo` →
 * [host, owner, repo.git]; `local:<name>` → [local, <name>-<hash>.git], the hash telling apart
 * names that clean up the same. Never a folder another repo's clone could be in.
 */
export function cachePath(repo: string): string[] {
	if (isLocalRepo(repo)) {
		const name = localName(repo).replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^[.-]+/, '') || 'repo';
		return ['local', `${name}-${fnv1a(repo)}.git`];
	}
	const m = /^https:\/\/([^/]+)\/([^/]+)\/([^/]+)$/.exec(repo);
	if (!m) throw new RemoteError('bad-input', `Not a canonical repo URL: ${repo}`);
	return [m[1] ?? '', m[2] ?? '', `${m[3] ?? ''}.git`];
}

/** 32-bit FNV-1a of `s`'s UTF-16 code units, as 8 hex digits. */
function fnv1a(s: string): string {
	let h = 0x811c9dc5;
	for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
	return (h >>> 0).toString(16).padStart(8, '0');
}

function sha(v: string, what: string): string {
	if (isSha(v)) return v;
	throw new RemoteError('bad-input', `Not a ${what} SHA`);
}

/**
 * Parses `git diff --name-status -z` output. A path that can't name a file (`isRepoFilePath`) is
 * left out: renamed from one, the file is added; renamed to one, the file it was is removed.
 */
export function parseNameStatus(out: string): Change[] {
	const f = out.split('\0');
	const changes: Change[] = [];
	for (let i = 0; i < f.length; ) {
		const code = f[i++] ?? '';
		if (!code) continue;
		const status = STATUS[code[0] ?? ''];
		if (code[0] === 'R' || code[0] === 'C') {
			const from = f[i++] ?? '';
			const path = f[i++] ?? '';
			if (!status) continue;
			const renamed = status === 'renamed';
			const [fromOk, toOk] = [isRepoFilePath(from), isRepoFilePath(path)];
			if (toOk) changes.push(renamed && fromOk ? { path, status, from } : { path, status: renamed ? 'added' : status, from: null });
			else if (renamed && fromOk) changes.push({ path: from, status: 'removed', from: null });
		} else {
			const path = f[i++] ?? '';
			if (status && isRepoFilePath(path)) changes.push({ path, status, from: null });
		}
	}
	return changes;
}

/**
 * Parses `git ls-tree -r -z` output: blobs only (submodules skipped), and only at paths that can
 * name a file (`isRepoFilePath`): a tree can hold `..`, and nothing upstream is let out of its folder.
 */
export function parseLsTree(out: string): Map<string, string> {
	const files = new Map<string, string>();
	for (const line of out.split('\0')) {
		const tab = line.indexOf('\t');
		if (tab < 0) continue;
		const [, type, id] = line.slice(0, tab).split(' ');
		const path = line.slice(tab + 1);
		if (type === 'blob' && id && isRepoFilePath(path)) files.set(path, id);
	}
	return files;
}

/** Parses `git cat-file --batch-check` output: the blobs it found. */
export function parseBatchCheck(out: string): Set<string> {
	const found = new Set<string>();
	for (const line of out.split('\n')) {
		const [id, type] = line.split(' ');
		if (type === 'blob' && id && isSha(id)) found.add(id);
	}
	return found;
}

/** Binary text (a character per byte) as its bytes. */
export function latin1Bytes(text: string): Uint8Array {
	const bytes = new Uint8Array(text.length);
	for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
	return bytes;
}

/** Parses `git diff --numstat` output for one pair of blobs; `null` for a binary one. No output: no difference. */
export function parseNumstat(out: string): DiffStat | null {
	const line = out.trim();
	if (!line) return { added: 0, removed: 0 };
	const m = /^(\d+)\t(\d+)\t/.exec(line);
	return m ? { added: Number(m[1]), removed: Number(m[2]) } : null;
}

export class GitHost implements RemoteHost {
	private readonly o: GitHostOptions;
	/** Per-clone queue, by cache folder and source key: git takes locks, so commands on one clone run in turn. */
	private readonly queues: Map<string, Promise<unknown>>;
	/**
	 * Runs git; in a clone (`cwd` set), as that repo only (`--git-dir=.`). Without it, git in a
	 * folder that isn't a repo looks up the tree and would act on the vault's own repo.
	 */
	private readonly run: RunGit;

	constructor(options: GitHostOptions) {
		this.o = options;
		this.queues = options.queues ?? new Map<string, Promise<unknown>>();
		this.run = (args, cwd, o) => options.run(cwd === null ? args : ['--git-dir=.', ...args], cwd, o);
	}

	private dir(repo: string): string {
		return this.o.join(this.o.cacheDir, ...cachePath(repo));
	}

	private serial<T>(repo: string, job: () => Promise<T>): Promise<T> {
		const key = `${this.o.cacheDir}\0${repo}`;
		const prev = this.queues.get(key) ?? Promise.resolve();
		const next = prev.then(job, job);
		const settled = next.catch(() => undefined);
		this.queues.set(key, settled);
		// Nothing waiting behind this job: drop the queue, so the map doesn't keep every clone ever used.
		void settled.then(() => {
			if (this.queues.get(key) === settled) this.queues.delete(key);
		});
		return next;
	}

	private git(args: string[], cwd: string | null, ok: number[] = [0]): Promise<GitResult> {
		return gitOrThrow(this.run, args, cwd, ok);
	}

	/** The clone of `repo`, made on first use. Its origin is set to `remote` each time: a folder can move, and a hosted source's local copy can come and go. */
	private async ensureClone(repo: string): Promise<string> {
		const dir = this.dir(repo);
		const remote = this.o.remote ? this.o.remote(repo) : repo;
		// Each time, not just at the first clone: a cache folder from before this file still gets it.
		await this.o.writeIfMissing?.(this.o.join(this.o.cacheDir, '.gitignore'), CACHE_GITIGNORE);
		if (await this.o.exists(dir)) {
			const bare = await this.run(['rev-parse', '--is-bare-repository'], dir);
			if (bare.code !== 0 || bare.stdout.trim() !== 'true') {
				throw new RemoteError('git', `${dir} is there but isn't a clone. Delete that folder and check again: it is cloned anew.`);
			}
			if (this.o.remote) await this.git(['remote', 'set-url', 'origin', remote], dir);
			return dir;
		}
		await this.git(['clone', '--bare', '--filter=blob:none', '--quiet', '--', remote, dir], null);
		// A bare clone has no fetch refspec; mirror branches so fetch keeps them current.
		await this.git(['config', 'remote.origin.fetch', '+refs/heads/*:refs/heads/*'], dir);
		return dir;
	}

	head(repo: string, branch: string | null): Promise<Head> {
		return this.serial(repo, async () => {
			const dir = await this.ensureClone(repo);
			let name = branch;
			let current = false;
			if (name === null) {
				// The default branch has to be asked for, and the answer says where it is: when the
				// clone is already there, that was the one round trip, and there is nothing to fetch.
				const out = (await this.git(['ls-remote', '--symref', 'origin', 'HEAD'], dir)).stdout;
				name = /^ref: refs\/heads\/(\S+)\tHEAD$/m.exec(out)?.[1] ?? null;
				if (!name) throw new RemoteError('not-found', `No default branch: ${repo}`);
				const at = /^([0-9a-f]+)\tHEAD$/m.exec(out)?.[1];
				const have = await this.run(['rev-parse', '--verify', '--quiet', `refs/heads/${name}^{commit}`], dir);
				current = at !== undefined && have.code === 0 && have.stdout.trim() === at;
			}
			if (!current) await this.git(['fetch', '--prune', '--quiet', 'origin'], dir);
			const ref = `refs/heads/${name}`;
			// Not --verify: it takes one name. A missing ref exits 128.
			const r = await this.git(['rev-parse', `${ref}^{commit}`, `${ref}^{tree}`], dir, [0, 128]);
			const [commit, tree] = r.stdout.trim().split('\n');
			if (r.code !== 0 || !commit || !tree) throw new RemoteError('not-found', `No branch ${name}: ${repo}`);
			return { branch: name, commit, tree };
		});
	}

	tree(repo: string, tree: string): Promise<Tree> {
		return this.serial(repo, async () => {
			// The clone has every tree it was given: one it lacks is gone, so the remote isn't asked.
			const out = await gitOrThrow((args, cwd) => this.run(args, cwd, { lazyFetch: false }), ['ls-tree', '-r', '-z', sha(tree, 'tree')], this.dir(repo));
			return { files: parseLsTree(out.stdout) };
		});
	}

	changes(repo: string, base: string, head: string): Promise<Change[] | null> {
		return this.serial(repo, async () => {
			const dir = this.dir(repo);
			const b = sha(base, 'commit');
			const h = sha(head, 'commit');
			// Unknown commit (e.g. gone after a force-push and prune), or not an ancestor: no diff.
			if ((await this.git(['cat-file', '-e', `${b}^{commit}`], dir, [0, 1, 128])).code !== 0) return null;
			if ((await this.git(['merge-base', '--is-ancestor', b, h], dir, [0, 1])).code !== 0) return null;
			const out = await this.git(['diff', '--name-status', '-z', '-M', b, h], dir);
			return parseNameStatus(out.stdout);
		});
	}

	blob(repo: string, blob: string): Promise<string> {
		return this.serial(repo, async () => {
			// Partial clone: the blob is fetched on demand.
			return (await this.git(['cat-file', 'blob', sha(blob, 'blob')], this.dir(repo))).stdout;
		});
	}

	bytes(repo: string, blob: string): Promise<Uint8Array> {
		return this.serial(repo, async () => {
			const r = await this.run(['cat-file', 'blob', sha(blob, 'blob')], this.dir(repo), { binary: true });
			if (r.code !== 0) throw new RemoteError('git', `git cat-file failed: ${r.stderr.trim() || `exit ${r.code}`}`);
			return latin1Bytes(r.stdout);
		});
	}

	has(repo: string, blobs: readonly string[]): Promise<Set<string>> {
		return this.serial(repo, async () => {
			const ids = [...new Set(blobs.map((b) => sha(b, 'blob')))];
			if (!ids.length) return new Set();
			const r = await this.run(['cat-file', '--batch-check'], this.dir(repo), { input: ids.map((id) => `${id}\n`).join(''), lazyFetch: false });
			if (r.code !== 0) throw new RemoteError('git', `git cat-file failed: ${r.stderr.trim() || `exit ${r.code}`}`);
			return parseBatchCheck(r.stdout);
		});
	}

	prefetch(repo: string, blobs: readonly string[]): Promise<void> {
		return this.serial(repo, async () => {
			// Failing is fine: `blob` fetches each on demand.
			await this.fetchBlobs(this.dir(repo), [...new Set(blobs.map((b) => sha(b, 'blob')))]);
		});
	}

	/** Fetches `ids` as git fetches a missing object itself, but many in one go. Stops at a fetch that fails. */
	private async fetchBlobs(dir: string, ids: readonly string[]): Promise<void> {
		// Blobs already here cost nothing to ask for again.
		for (let i = 0; i < ids.length; i += PREFETCH_BATCH) {
			const args = ['-c', 'fetch.negotiationAlgorithm=noop', 'fetch', '--quiet', '--no-tags', '--no-write-fetch-head', '--recurse-submodules=no', '--filter=blob:none', 'origin'];
			const r = await this.run([...args, ...ids.slice(i, i + PREFETCH_BATCH)], dir);
			if (r.code !== 0) return;
		}
	}

	blobs(repo: string, blobs: readonly string[]): Promise<Map<string, string>> {
		return this.serial(repo, async () => {
			const dir = this.dir(repo);
			const ids = [...new Set(blobs.map((b) => sha(b, 'blob')))];
			// What is here first: with everything here, the remote isn't asked at all.
			const found = await this.catFiles(dir, ids);
			const missing = ids.filter((id) => !found.has(id));
			if (!missing.length) return found;
			await this.fetchBlobs(dir, missing);
			return new Map([...found, ...(await this.catFiles(dir, missing))]);
		});
	}

	/** Those of `ids` that are in the clone. Never fetched on demand: that is a fetch per blob. */
	private async catFiles(dir: string, ids: readonly string[]): Promise<Map<string, string>> {
		if (!ids.length) return new Map();
		const r = await this.run(['cat-file', '--batch'], dir, { input: ids.map((id) => `${id}\n`).join(''), binary: true, lazyFetch: false });
		if (r.code !== 0) throw new RemoteError('git', `git cat-file failed: ${r.stderr.trim() || `exit ${r.code}`}`);
		return parseBatch(r.stdout);
	}

	diffStat(repo: string, from: string, to: string): Promise<DiffStat | null> {
		return this.serial(repo, async () => {
			// Partial clone: a missing blob is fetched on demand. One that is gone upstream (history
			// rewritten) fails, and then there is nothing to count.
			const r = await this.run(['diff', '--numstat', sha(from, 'blob'), sha(to, 'blob')], this.dir(repo));
			return r.code === 0 ? parseNumstat(r.stdout) : null;
		});
	}
}
