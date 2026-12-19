/**
 * Shared editor language identification for workspace paths.
 *
 * One pure mapping serves both engines so a file is tokenized the
 * same way in CodeMirror and Monaco: the schema formats (`json` and
 * `yaml`, including the `workspace.*` configuration files), the
 * JavaScript family (`javascript`, `jsx`, `typescript`, and `tsx`
 * variants, including the module extensions `mjs`/`cjs` and
 * `mts`/`cts`), Go (`go`), and plain text for everything else.
 * Extension matching is case-insensitive and uses the basename
 * suffix only.
 *
 * This module imports nothing, so the mapping logic runs headless
 * in tests and neither engine's chunk pulls in the other engine's
 * language support. Monaco collapses the variants onto its two
 * registered language ids (`javascript` covers JSX, `typescript`
 * covers TSX and the module extensions), matching the extensions
 * Monaco itself registers for those ids; Go maps to Monaco's
 * registered `go` id. Syntax only: neither mapping implies any
 * Go language-service intelligence.
 */

/** Syntax language a workspace path maps to, shared by both engines. */
export type EditorLanguageId =
	'json' | 'yaml' | 'javascript' | 'jsx' | 'typescript' | 'tsx' | 'go' | 'plaintext';

/** Monaco language ids the workspace paths map to. */
export type MonacoLanguageId = 'json' | 'yaml' | 'javascript' | 'typescript' | 'go' | 'plaintext';

/**
 * The editor syntax language for a workspace-relative path, by
 * file extension (case-insensitive). Unknown extensions (and
 * extensionless files) are plain text.
 */
export function editorLanguageForPath(path: string): EditorLanguageId {
	const lower = path.toLowerCase();
	if (lower.endsWith('.tsx')) return 'tsx';
	if (lower.endsWith('.mts') || lower.endsWith('.cts') || lower.endsWith('.ts')) {
		return 'typescript';
	}
	if (lower.endsWith('.jsx')) return 'jsx';
	if (lower.endsWith('.mjs') || lower.endsWith('.cjs') || lower.endsWith('.js')) {
		return 'javascript';
	}
	if (lower.endsWith('.json')) return 'json';
	if (lower.endsWith('.yaml') || lower.endsWith('.yml')) return 'yaml';
	if (lower.endsWith('.go')) return 'go';
	return 'plaintext';
}

/**
 * The Monaco language id for a workspace-relative path. Monaco
 * registers TSX and the TypeScript module extensions under
 * `typescript`, and JSX and the JavaScript module extensions under
 * `javascript`, so the CodeMirror variants collapse onto those ids.
 */
/** Indentation a syntax language expects: Go uses tabs, the rest insert spaces. */
export interface EditorIndentOptions {
	tabSize: number;
	insertSpaces: boolean;
}

/**
 * The indent options for a workspace-relative path. Go follows the
 * gofmt convention (tab indentation, width 4); every other mapped
 * language keeps the workspace's two-space insertion.
 */
export function indentOptionsForPath(path: string): EditorIndentOptions {
	return editorLanguageForPath(path) === 'go'
		? { tabSize: 4, insertSpaces: false }
		: { tabSize: 2, insertSpaces: true };
}

export function monacoLanguageIdForPath(path: string): MonacoLanguageId {
	switch (editorLanguageForPath(path)) {
		case 'json':
			return 'json';
		case 'yaml':
			return 'yaml';
		case 'jsx':
		case 'javascript':
			return 'javascript';
		case 'tsx':
		case 'typescript':
			return 'typescript';
		case 'go':
			return 'go';
		case 'plaintext':
			return 'plaintext';
	}
}
