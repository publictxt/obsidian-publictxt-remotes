// Where a copy may not go (docs/features/copy-safety.md#where-a-copy-may-go): the plugin's own
// folders. Pure.

/** What is being written: a mirror's note or attachment, or a fork's. */
export type CopyKind = 'mirror' | 'fork';

/** The plugin's own vault folders, each without end slashes. */
export interface PluginFolders {
	/** The follow notes' folder. */
	follows: string;
	/** The clones folder. */
	clones: string;
	/** Each followed source's mirror folder (`mirrorFolderOf()`): its own, not the community folder around them. */
	mirrors: readonly string[];
}

/** Whether the vault path `path` is in `folder` (compared without case, as file names are). */
function isIn(path: string, folder: string): boolean {
	if (folder === '') return false;
	const p = path.toLowerCase();
	const f = folder.toLowerCase();
	return p === f || p.startsWith(`${f}/`);
}

/**
 * Why a `kind` copy can't be written at the vault path `path`, or `null` if it can: nothing goes in
 * the follow notes' folder or the clones folder, and no fork where mirrors go.
 */
export function placeProblem(path: string, kind: CopyKind, folders: PluginFolders): string | null {
	if (isIn(path, folders.follows)) return `${path} is in ${folders.follows}/, which holds follow notes.`;
	if (isIn(path, folders.clones)) return `${path} is in ${folders.clones}/, which holds the clones of your sources.`;
	const mirrors = kind === 'fork' ? folders.mirrors.find((f) => isIn(path, f)) : undefined;
	if (mirrors !== undefined) return `${path} is in ${mirrors}/, which holds mirrors. Fork somewhere else.`;
	return null;
}
