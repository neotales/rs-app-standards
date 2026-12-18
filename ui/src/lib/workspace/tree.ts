/**
 * Canonical hierarchical tree derived from workspace file paths.
 *
 * One pure model turns the flat canonical paths in `files.ts`
 * (`README.md`, `config/workspace.json`, `src/lib/search.ts`, …) into
 * real folders with immediate children. Both the editor navigator
 * (expandable folders plus files) and the Layouts explorer example
 * (directory-only navigation with only a folder's immediate files on
 * the right) build on this tree, so every surface describes the same
 * folders and files. Nothing here touches a real disk: paths are the
 * bundled sample workspace paths, and drafts stay in the workspace
 * controller.
 */

/** One file leaf in a workspace tree folder. */
export interface WorkspaceTreeFile {
	kind: 'file';
	/** Canonical workspace-relative path, `/` separators. */
	path: string;
	/** Final path segment (the name shown on a file row). */
	name: string;
	/** Whether the draft differs from the saved copy. */
	dirty: boolean;
}

/** One folder node: immediate subfolders and immediate files only. */
export interface WorkspaceTreeFolder {
	kind: 'folder';
	/** Canonical folder path; the root folder is `''`. */
	path: string;
	/** Final path segment; the root folder's name is `''`. */
	name: string;
	/** Nesting depth below the root (root is 0). */
	depth: number;
	/** Immediate subfolders, sorted by name. */
	folders: WorkspaceTreeFolder[];
	/** Files directly in this folder (never descendants), sorted by name. */
	files: WorkspaceTreeFile[];
}

/** Input shape for {@link buildWorkspaceTree}. */
export interface WorkspaceTreeEntry {
	/** Canonical workspace-relative path. */
	path: string;
	/** Whether the draft differs from the saved copy. */
	dirty?: boolean;
}

/**
 * Normalise a path into segments: empty and `.` segments drop out, and
 * any `..` segment invalidates the path (it can never name a bundled
 * sample file). Returns `null` for paths with no usable segment.
 */
function pathSegments(path: string): string[] | null {
	const segments = path.split('/').filter((segment) => segment.length > 0 && segment !== '.');
	if (segments.length === 0 || segments.includes('..')) return null;
	return segments;
}

/** Final segment of a canonical path (the path itself for root files). */
export function fileNameOf(path: string): string {
	const slash = path.lastIndexOf('/');
	return slash === -1 ? path : path.slice(slash + 1);
}

/**
 * Parent directory of a canonical path: `''` for a root file,
 * `src/lib` for `src/lib/search.ts`.
 */
export function parentDirectory(path: string): string {
	const slash = path.lastIndexOf('/');
	return slash === -1 ? '' : path.slice(0, slash);
}

/**
 * Ancestor folder paths of a file, shallowest first, excluding the
 * root: `src/lib/search.ts` → `['src', 'src/lib']`. Expanding these
 * reveals the file in a tree navigator.
 */
export function ancestorDirectories(path: string): string[] {
	const segments = pathSegments(path);
	if (segments === null || segments.length < 2) return [];
	const ancestors: string[] = [];
	for (let index = 1; index < segments.length; index += 1) {
		ancestors.push(segments.slice(0, index).join('/'));
	}
	return ancestors;
}

/**
 * Build the workspace tree from flat canonical file paths. Every
 * intermediate folder is created even when it holds no immediate
 * files, folders and files sort by name at each level, and duplicate
 * or unusable paths never create phantom rows. The root folder
 * (`path: ''`) holds root files and the top-level folders.
 */
export function buildWorkspaceTree(entries: readonly WorkspaceTreeEntry[]): WorkspaceTreeFolder {
	const root: WorkspaceTreeFolder = {
		kind: 'folder',
		path: '',
		name: '',
		depth: 0,
		folders: [],
		files: []
	};
	const byPath = new Map<string, WorkspaceTreeFile>();

	for (const entry of entries) {
		const segments = pathSegments(entry.path);
		if (segments === null) continue;
		const canonical = segments.join('/');
		byPath.set(canonical, {
			kind: 'file',
			path: canonical,
			name: segments[segments.length - 1],
			dirty: entry.dirty ?? false
		});
	}

	for (const file of byPath.values()) {
		let folder = root;
		const segments = file.path.split('/');
		for (let index = 0; index < segments.length - 1; index += 1) {
			const folderPath = segments.slice(0, index + 1).join('/');
			let child = folder.folders.find((candidate) => candidate.path === folderPath);
			if (child === undefined) {
				child = {
					kind: 'folder',
					path: folderPath,
					name: segments[index],
					depth: index + 1,
					folders: [],
					files: []
				};
				folder.folders.push(child);
			}
			folder = child;
		}
		folder.files.push(file);
	}

	const byName = (a: { name: string }, b: { name: string }): number => a.name.localeCompare(b.name);
	const sortFolder = (folder: WorkspaceTreeFolder): void => {
		folder.folders.sort(byName);
		folder.files.sort(byName);
		for (const child of folder.folders) sortFolder(child);
	};
	sortFolder(root);
	return root;
}

/**
 * Every directory in display order: the root first, then each folder
 * before its own subfolders (depth-first, parent always listed before
 * its children).
 */
export function listDirectories(root: WorkspaceTreeFolder): WorkspaceTreeFolder[] {
	const directories: WorkspaceTreeFolder[] = [root];
	const visit = (folder: WorkspaceTreeFolder): void => {
		for (const child of folder.folders) {
			directories.push(child);
			visit(child);
		}
	};
	visit(root);
	return directories;
}

/** The folder at a canonical directory path (`''` is the root), if it exists. */
export function findDirectory(
	root: WorkspaceTreeFolder,
	directoryPath: string
): WorkspaceTreeFolder | undefined {
	if (directoryPath === '') return root;
	for (const child of root.folders) {
		if (child.path === directoryPath) return child;
		const found = findDirectory(child, directoryPath);
		if (found !== undefined) return found;
	}
	return undefined;
}

/** Files directly in a directory (never descendants); empty for unknown folders. */
export function filesInDirectory(
	root: WorkspaceTreeFolder,
	directoryPath: string
): WorkspaceTreeFile[] {
	return findDirectory(root, directoryPath)?.files ?? [];
}

/** Total files at or below a folder, across all of its subfolders. */
export function countTreeFiles(folder: WorkspaceTreeFolder): number {
	let total = folder.files.length;
	for (const child of folder.folders) total += countTreeFiles(child);
	return total;
}
