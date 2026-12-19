/**
 * Bundled sample workspace files.
 *
 * These are small, self-contained example project files shipped with the
 * web slice. They are the starting content for every file: browser-local
 * saves layer on top of them, and "reset" returns a file to its saved
 * browser-local content (or to this bundled content when nothing was
 * saved yet).
 */
export interface WorkspaceFile {
	/** Workspace-relative path, using `/` separators. */
	path: string;
	/** Bundled starting content for the file. */
	content: string;
}

const readme = String.raw`# fieldnotes

A tiny command-line notebook for plain-text notes. No database, no
account: notes are markdown files in one folder, and search reads them
exactly as written.

## Layout

- src/main.ts — argument parsing and the command dispatch.
- src/lib/search.ts — literal text search across every note.
- src/lib/storage.ts — where notes are read from and written to.
- src/lib/theme.ts — how the saved theme preference is applied.
- src/lib/notes.go — the same note titles as a small Go example.
- config/notes.json — which folders count as the notebook.
- config/workspace.json and config/workspace.yaml — the same notebook
  settings in JSON and YAML, checked against one shared schema (try
  completions, hover, and a deliberate typo while editing them).

## Searching notes

Search is literal. The query is matched character for character
(case-insensitively), never as a pattern, so characters like *, ? and
[ match themselves. Try searching for "literal" in this workspace.

## Editing

Open a file, change a line, and save. In this sample the save stays in
the browser that rendered the page; there is no server behind it.
Reset discards unsaved edits and returns the file to its last save.
`;

const mainTs = String.raw`// fieldnotes entry point: parse arguments, then run one command.
import { searchFiles } from './lib/search.ts';
import { loadNotes, saveNote } from './lib/storage.ts';
import { applyTheme, readThemePreference } from './lib/theme.ts';

interface Args {
	command: string;
	query: string;
	path: string;
}

function parseArgs(argv: string[]): Args {
	const [command = 'list', ...rest] = argv;
	return { command, query: rest[0] ?? '', path: rest[1] ?? '' };
}

export function main(argv: string[]): number {
	applyTheme(readThemePreference());
	const args = parseArgs(argv);
	const notes = loadNotes();

	switch (args.command) {
		case 'list':
			for (const note of notes) console.log(note.path);
			return 0;
		case 'search': {
			const hits = searchFiles(notes, args.query);
			for (const hit of hits) {
				console.log(hit.path + ':' + hit.line + ': ' + hit.text);
			}
			return hits.length === 0 ? 1 : 0;
		}
		case 'save':
			saveNote(args.path, args.query);
			return 0;
		default:
			console.error('unknown command: ' + args.command);
			return 2;
	}
}
`;

const searchTs = String.raw`// Literal search: the query is plain text, matched as written.
// A note matches a line when the line contains the query, ignoring case.
export interface Note {
	path: string;
	text: string;
}

export interface SearchHit {
	path: string;
	/** 1-based line number of the match. */
	line: number;
	/** Full text of the matching line, trimmed. */
	text: string;
	/** Character offset of the match inside the whole file. */
	offset: number;
	/** Length of the matched query inside the line. */
	matchLength: number;
}

export function searchFiles(notes: Note[], query: string): SearchHit[] {
	const needle = query.trim().toLowerCase();
	if (needle === '') return [];

	const hits: SearchHit[] = [];
	for (const note of notes) {
		let lineStart = 0;
		const lines = note.text.split('\n');
		lines.forEach((lineText, index) => {
			const at = lineText.toLowerCase().indexOf(needle);
			if (at !== -1) {
				hits.push({
					path: note.path,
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
`;

const storageTs = String.raw`// Note storage. In the real tool this talks to a folder on disk;
// the sample keeps the same read/write shape in local storage so the
// workspace can be edited without a server.
export interface Note {
	path: string;
	text: string;
}

const KEY_PREFIX = 'fieldnotes:note:';

export function loadNotes(): Note[] {
	const notes: Note[] = [];
	for (let i = 0; i < localStorage.length; i += 1) {
		const key = localStorage.key(i);
		if (key !== null && key.startsWith(KEY_PREFIX)) {
			notes.push({
				path: key.slice(KEY_PREFIX.length),
				text: localStorage.getItem(key) ?? ''
			});
		}
	}
	return notes.sort((a, b) => a.path.localeCompare(b.path));
}

export function saveNote(path: string, text: string): void {
	// May throw when storage is full or unavailable; callers surface
	// that failure instead of pretending the note was saved.
	localStorage.setItem(KEY_PREFIX + path, text);
}
`;

const themeTs = String.raw`// Theme preference handling, shared by every surface.
// The preference is one of the built-in theme ids or the literal
// string 'system', which means "follow the operating system".
export type ThemePreference =
	| 'system'
	| 'obsidian-amethyst'
	| 'alabaster-amethyst'
	| 'high-contrast-dark'
	| 'high-contrast-light';

const MODE_BY_THEME: Record<string, 'dark' | 'light'> = {
	'obsidian-amethyst': 'dark',
	'alabaster-amethyst': 'light',
	'high-contrast-dark': 'dark',
	'high-contrast-light': 'light'
};

export function readThemePreference(
	getItem: (key: string) => string | null = (key) => localStorage.getItem(key)
): ThemePreference {
	const stored = getItem('fieldnotes:theme');
	if (
		stored === 'system' ||
		stored === 'obsidian-amethyst' ||
		stored === 'alabaster-amethyst' ||
		stored === 'high-contrast-dark' ||
		stored === 'high-contrast-light'
	) {
		return stored;
	}
	return 'system';
}

export function applyTheme(
	preference: ThemePreference,
	root: HTMLElement = document.documentElement
): void {
	if (preference === 'system') {
		// No attributes: the bare stylesheet defaults resolve against
		// the operating system color scheme.
		root.removeAttribute('data-vael-theme');
		root.removeAttribute('data-theme');
		return;
	}
	root.setAttribute('data-vael-theme', preference);
	root.setAttribute('data-theme', MODE_BY_THEME[preference]);
}
`;

const notesGo = String.raw`// Note titles in Go: trim surrounding space and skip empty notes.
package lib

import "strings"

// Title returns the trimmed title, or an empty string for a blank note.
func Title(text string) string {
	return strings.TrimSpace(text)
}

// Titles returns the non-empty titles, in the order they were given.
func Titles(texts []string) []string {
	titles := make([]string, 0, len(texts))
	for _, text := range texts {
		if title := Title(text); title != "" {
			titles = append(titles, title)
		}
	}
	return titles
}

/* A note keeps its title separate from its body text. */
type Note struct {
	Title string
	Body  string
}

// Summary is a one-line description such as "Shopping: milk, eggs".
func (n Note) Summary() string {
	if n.Title == "" {
		return n.Body
	}
	return n.Title + ": " + n.Body
}
`;

const notesJson = String.raw`{
	"notebook": "fieldnotes",
	"folders": ["notes", "archive"],
	"search": {
		"literal": true,
		"caseSensitive": false
	},
	"editor": {
		"tabSize": 2,
		"trimTrailingWhitespace": false
	}
}
`;

const workspaceJson = String.raw`{
	"notebook": "fieldnotes",
	"folders": ["notes", "archive"],
	"search": {
		"literal": true,
		"caseSensitive": false,
		"mode": "exact"
	},
	"editor": {
		"tabSize": 2,
		"trimTrailingWhitespace": false
	}
}
`;

const workspaceYaml = String.raw`notebook: fieldnotes
folders:
  - notes
  - archive
search:
  literal: true
  caseSensitive: false
  mode: exact
editor:
  tabSize: 2
  trimTrailingWhitespace: false
`;

/** The bundled example project, in navigator order. */
export const SAMPLE_FILES: WorkspaceFile[] = [
	{ path: 'README.md', content: readme },
	{ path: 'config/notes.json', content: notesJson },
	{ path: 'config/workspace.json', content: workspaceJson },
	{ path: 'config/workspace.yaml', content: workspaceYaml },
	{ path: 'src/main.ts', content: mainTs },
	{ path: 'src/lib/search.ts', content: searchTs },
	{ path: 'src/lib/storage.ts', content: storageTs },
	{ path: 'src/lib/theme.ts', content: themeTs },
	{ path: 'src/lib/notes.go', content: notesGo }
];
