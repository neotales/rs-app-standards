/**
 * Literal search across the current workspace file contents.
 *
 * The query is plain text, matched character for character
 * (case-insensitively). Regex metacharacters in the query match
 * themselves; they are never interpreted.
 */
export interface SearchHit {
	/** Workspace-relative path of the matching file. */
	path: string;
	/** 1-based line number of the match. */
	line: number;
	/** Full text of the matching line, trimmed for display. */
	text: string;
	/** Character offset of the match inside the whole file content. */
	offset: number;
	/** Length of the match, for highlighting and caret jumps. */
	matchLength: number;
}

/**
 * Find every line containing `query` literally (case-insensitive).
 * Returns one hit per matching line, in file order then line order.
 * An empty or whitespace-only query returns no hits.
 */
export function searchContents(
	files: { path: string; content: string }[],
	query: string
): SearchHit[] {
	const needle = query.trim().toLowerCase();
	if (needle === '') return [];

	const hits: SearchHit[] = [];
	for (const file of files) {
		let lineStart = 0;
		file.content.split('\n').forEach((lineText, index) => {
			const at = lineText.toLowerCase().indexOf(needle);
			if (at !== -1) {
				hits.push({
					path: file.path,
					line: index + 1,
					text: lineText.trim(),
					offset: lineStart + at,
					matchLength: query.trim().length
				});
			}
			lineStart += lineText.length + 1;
		});
	}
	return hits;
}

/** 1-based line and column for a character offset inside `content`. */
export function lineColumnAt(content: string, offset: number): { line: number; column: number } {
	const clamped = Math.max(0, Math.min(offset, content.length));
	const before = content.slice(0, clamped);
	const line = before.split('\n').length;
	const column = clamped - (before.lastIndexOf('\n') + 1) + 1;
	return { line, column };
}
