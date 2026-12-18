/**
 * Shared bounds for JS/TS intelligence snapshots.
 *
 * One pure helper serves the CodeMirror worker client, the worker's
 * project, and Monaco's sibling models: only JS/TS-family files
 * enter a snapshot, the active file is reserved first, and the
 * total is capped — so a workspace with many unrelated or oversized
 * files can never crowd out the file being edited or make the
 * language service chew unbounded input. Pure and dependency-light
 * (only the language mapping), so every context may import it.
 */
import { editorLanguageForPath } from './languages.js';

/** Files larger than this are excluded from intelligence snapshots. */
export const MAX_TS_FILE_CHARS = 256 * 1024;
/** At most this many workspace files enter one intelligence snapshot. */
export const MAX_TS_FILES = 64;

/** True for paths the JS/TS language services understand. */
export function isJsTsPath(path: string): boolean {
	const language = editorLanguageForPath(path);
	return (
		language === 'javascript' ||
		language === 'jsx' ||
		language === 'typescript' ||
		language === 'tsx'
	);
}

/**
 * Bound a snapshot: the active file first (when present, JS/TS, and
 * within size), then JS/TS siblings in entry order up to the cap.
 * Oversized, non-JS/TS, and excess files drop out — editing them
 * keeps working, without intelligence.
 */
export function boundSnapshot(
	files: Readonly<Record<string, string>>,
	activePath?: string
): Record<string, string> {
	const bounded: Record<string, string> = {};
	const tryAdd = (path: string, content: string): void => {
		if (path in bounded || Object.keys(bounded).length >= MAX_TS_FILES) return;
		if (typeof content !== 'string' || content.length > MAX_TS_FILE_CHARS) return;
		if (!isJsTsPath(path)) return;
		bounded[path] = content;
	};
	if (activePath !== undefined && activePath in files) {
		tryAdd(activePath, files[activePath]);
	}
	for (const [path, content] of Object.entries(files)) {
		if (Object.keys(bounded).length >= MAX_TS_FILES) break;
		tryAdd(path, content);
	}
	return bounded;
}

/**
 * Cached Monaco models to dispose when reconciling to a fresh
 * bounded snapshot: sibling-only models (created by a sync, never
 * activated in the editor) that fell out of the snapshot. Models
 * that have been the editor's active model are kept — disposing
 * them would lose their undo stacks — as is the current active
 * path even when oversized/excluded. Sibling-only models carry no
 * edits (only the active model is ever edited), so disposing one
 * loses nothing: it is recreated from the current draft on demand.
 */
export function siblingModelsToDispose(
	cachedPaths: Iterable<string>,
	boundedPaths: Iterable<string>,
	visitedPaths: ReadonlySet<string>,
	activePath: string
): string[] {
	const bounded = new Set(boundedPaths);
	const stale: string[] = [];
	for (const path of cachedPaths) {
		if (path === activePath || visitedPaths.has(path) || bounded.has(path)) continue;
		stale.push(path);
	}
	return stale;
}
