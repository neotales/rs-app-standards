/**
 * Real bundled sample entries for the Layouts examples.
 *
 * Every entry is one of the workspace's bundled sample files (with its
 * current browser-local draft content when the caller supplies it): no
 * invented projects, metrics, or statuses. Line/character counts are
 * derived from the content handed in, so the overview, explorer, and
 * workbench examples always describe the same files the workspace
 * editor edits.
 */
import { SAMPLE_FILES } from '#lib/workspace/files.js';

/** One bundled sample file as the Layouts examples present it. */
export interface ProjectEntry {
	/** Stable id (the workspace-relative path). */
	id: string;
	/** File name component shown as the title. */
	title: string;
	/** Workspace-relative path. */
	path: string;
	/** Uppercase kind label derived from the extension (`MD`, `TS`, ...). */
	kind: string;
	/** Current content (draft when supplied, else the bundled text). */
	content: string;
	/** Line count of the current content. */
	lines: number;
	/** Character count of the current content. */
	characters: number;
	/** Whether the draft differs from the saved copy. */
	dirty: boolean;
}

/** Split a workspace-relative path into directory prefix and file name. */
export function splitProjectPath(path: string): { dir: string; title: string } {
	const slash = path.lastIndexOf('/');
	return slash === -1
		? { dir: '', title: path }
		: { dir: path.slice(0, slash + 1), title: path.slice(slash + 1) };
}

/** Kind label for a path: its extension uppercased, or `TEXT`. */
export function projectKind(path: string): string {
	const { title } = splitProjectPath(path);
	const dot = title.lastIndexOf('.');
	if (dot <= 0) return 'TEXT';
	return title.slice(dot + 1).toUpperCase() || 'TEXT';
}

/** Markdown heading lines of a document (outline source for Workbench). */
export function contentHeadings(content: string): { level: number; text: string }[] {
	const headings: { level: number; text: string }[] = [];
	for (const line of content.split('\n')) {
		const match = /^(#{1,6})\s+(.+?)\s*$/.exec(line);
		if (match) headings.push({ level: match[1].length, text: match[2] });
	}
	return headings;
}

/**
 * Build layout entries from the bundled samples, overlaying any supplied
 * draft contents and unsaved flags (the workspace controller's state).
 */
export function projectEntries(
	contents?: Readonly<Record<string, string>>,
	dirtyPaths?: ReadonlySet<string>
): ProjectEntry[] {
	return SAMPLE_FILES.map((file) => {
		const content = contents?.[file.path] ?? file.content;
		return {
			id: file.path,
			title: splitProjectPath(file.path).title,
			path: file.path,
			kind: projectKind(file.path),
			content,
			lines: content.length === 0 ? 0 : content.split('\n').length,
			characters: content.length,
			dirty: dirtyPaths?.has(file.path) ?? false
		};
	});
}
