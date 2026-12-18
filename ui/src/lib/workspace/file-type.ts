/**
 * File-type classification for navigator icons.
 *
 * One pure function maps a workspace-relative path to an icon kind.
 * Matching is by lowercased basename first (lockfiles and well-known
 * config files win over their extensions), then by extension, with a
 * generic fallback. Folders are recognised by a trailing slash; the
 * current workspace lists files only, so that case is for completeness.
 */

/** Icon glyphs the workspace uses, one per common file type. */
export type FileIconKind =
	| 'folder'
	| 'code'
	| 'style'
	| 'markdown'
	| 'config'
	| 'lock'
	| 'json'
	| 'spreadsheet'
	| 'database'
	| 'image'
	| 'archive'
	| 'file';

/** Basenames that are lockfiles even when their extension suggests data or config. */
const LOCK_BASENAMES = new Set(['package-lock.json', 'pnpm-lock.yaml', 'pnpm-lock.yml', 'go.sum']);

/** Basenames (or prefixes) that are project config regardless of extension. */
const CONFIG_BASENAMES = new Set([
	'package.json',
	'.gitignore',
	'.dockerignore',
	'.editorconfig',
	'.env',
	'.npmrc',
	'dockerfile'
]);
const CONFIG_PREFIXES = ['.env.', 'tsconfig.'];

const CODE_EXTENSIONS = new Set([
	'astro',
	'bash',
	'c',
	'cc',
	'clj',
	'cpp',
	'cs',
	'cts',
	'cxx',
	'dart',
	'erl',
	'ex',
	'exs',
	'fish',
	'go',
	'groovy',
	'h',
	'hpp',
	'hs',
	'htm',
	'html',
	'java',
	'js',
	'jsx',
	'kt',
	'kts',
	'lua',
	'mjs',
	'ml',
	'mts',
	'php',
	'pl',
	'pm',
	'ps1',
	'py',
	'pyw',
	'r',
	'rb',
	'rs',
	'scala',
	'sh',
	'svelte',
	'swift',
	'ts',
	'tsx',
	'vim',
	'vue',
	'zsh',
	'zig'
]);

const STYLE_EXTENSIONS = new Set(['css', 'scss', 'sass', 'less', 'styl']);
const MARKDOWN_EXTENSIONS = new Set(['md', 'markdown', 'mdx']);
const CONFIG_EXTENSIONS = new Set(['cfg', 'conf', 'ini', 'properties', 'toml', 'yaml', 'yml']);
const LOCK_EXTENSIONS = new Set(['lock', 'lockb']);
const STRUCTURED_EXTENSIONS = new Set(['json', 'jsonc', 'json5', 'xml']);
const SPREADSHEET_EXTENSIONS = new Set(['csv', 'tsv']);
const DATABASE_EXTENSIONS = new Set(['db', 'sql', 'sqlite', 'sqlite3']);
const IMAGE_EXTENSIONS = new Set([
	'avif',
	'bmp',
	'gif',
	'heic',
	'heif',
	'ico',
	'jpeg',
	'jpg',
	'png',
	'svg',
	'tif',
	'tiff',
	'webp'
]);
const ARCHIVE_EXTENSIONS = new Set([
	'7z',
	'bz2',
	'gz',
	'jar',
	'lz4',
	'rar',
	'tar',
	'tgz',
	'war',
	'xz',
	'zip',
	'zst'
]);

/**
 * Classify a workspace-relative `path` into an icon kind.
 * Extension matching is case-insensitive, and lockfiles take
 * precedence over the data/config types their names would suggest.
 */
export function fileTypeIcon(path: string): FileIconKind {
	if (path === '' || path.endsWith('/')) return path === '' ? 'file' : 'folder';

	const basename = path.slice(path.lastIndexOf('/') + 1).toLowerCase();
	const dot = basename.lastIndexOf('.');
	const extension = dot > 0 ? basename.slice(dot + 1) : '';

	if (LOCK_BASENAMES.has(basename) || LOCK_EXTENSIONS.has(extension)) return 'lock';
	if (
		CONFIG_BASENAMES.has(basename) ||
		CONFIG_PREFIXES.some((prefix) => basename.startsWith(prefix)) ||
		CONFIG_EXTENSIONS.has(extension)
	)
		return 'config';
	if (STYLE_EXTENSIONS.has(extension)) return 'style';
	if (MARKDOWN_EXTENSIONS.has(extension)) return 'markdown';
	if (IMAGE_EXTENSIONS.has(extension)) return 'image';
	if (ARCHIVE_EXTENSIONS.has(extension)) return 'archive';
	if (STRUCTURED_EXTENSIONS.has(extension)) return 'json';
	if (SPREADSHEET_EXTENSIONS.has(extension)) return 'spreadsheet';
	if (DATABASE_EXTENSIONS.has(extension)) return 'database';
	if (CODE_EXTENSIONS.has(extension)) return 'code';
	return 'file';
}
