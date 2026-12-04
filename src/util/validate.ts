// Small checks for untrusted values (data.json, front matter, git output). Pure.

const SHA = /^[0-9a-f]{40}([0-9a-f]{24})?$/;

/** A full git object ID: SHA-1 (40 hex) or SHA-256 (64 hex), lower-case. */
export function isSha(v: unknown): v is string {
	return typeof v === 'string' && SHA.test(v);
}

export function isRecord(v: unknown): v is Record<string, unknown> {
	return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** A non-blank string, trimmed; otherwise `null`. */
export function str(v: unknown): string | null {
	return typeof v === 'string' && v.trim() ? v.trim() : null;
}

/** Repo-relative path: no leading `/`, no `.`/`..` segments; otherwise `null`. */
export function repoPath(v: unknown): string | null {
	const s = str(v)?.replace(/^\/+/, '');
	if (!s) return null;
	return s.split('/').some((p) => p === '.' || p === '..') ? null : s;
}

/**
 * A vault folder as typed or stored, trimmed of spaces and of slashes at its ends; `''` is the
 * vault root. `null` if it isn't one: an empty, `.` or `..` part, which could put files outside the
 * vault, or a backslash, which Obsidian's `normalizePath` makes a slash.
 */
export function vaultFolderInput(input: string): string | null {
	const folder = input.trim().replace(/^\/+|\/+$/g, '');
	if (folder === '') return '';
	return !folder.includes('\\') && folder.split('/').every((p) => p !== '' && p !== '.' && p !== '..') ? folder : null;
}

/**
 * Whether a path from a repo's tree can name a file in it: no empty, `.`, `..` or `.git` part, and
 * no backslash, which Obsidian's `normalizePath` turns into a slash. Git takes such a tree from a
 * server without a word (`fetch.fsckObjects` is off by default), and a file at `../x` would be
 * written outside the folder it is copied to.
 */
export function isRepoFilePath(path: string): boolean {
	if (path.includes('\\')) return false;
	return path.split('/').every((p) => p !== '' && p !== '.' && p !== '..' && p.toLowerCase() !== '.git');
}

/**
 * Why the plugin won't write a copy at the vault path `path`, or `null` if it will: a path that
 * leaves the vault, or one in the config folder `configDir` or any other hidden file or folder,
 * which Obsidian neither shows nor knows is there.
 */
export function vaultPathProblem(path: string, configDir: string): string | null {
	const parts = path.split('/');
	if (parts.some((p) => p === '' || p === '.' || p === '..') || path.includes('\\')) return `${path} isn't a path in the vault.`;
	const config = configDir.replace(/^\/+|\/+$/g, '');
	if (config && (path === config || path.startsWith(`${config}/`))) return `${path} is in the vault's config folder.`;
	if (parts.some((p) => p.startsWith('.'))) return `${path} is hidden, or in a hidden folder.`;
	return null;
}
