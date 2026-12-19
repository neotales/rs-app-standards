import { syntaxTree } from '@codemirror/language';
import { EditorState } from '@codemirror/state';
import { highlightTree } from '@lezer/highlight';
import { describe, expect, it } from 'vitest';
import { codemirrorLanguageForPath, vaelHighlightStyle } from '#lib/editor/codemirror-engine.js';
import {
	editorLanguageForPath,
	indentOptionsForPath,
	monacoLanguageIdForPath
} from '#lib/editor/languages.js';
import { editorPaletteById, editorPaletteMonacoTheme } from '#lib/editor/theme.js';
import { boundSnapshot, isJsTsPath } from '#lib/editor/ts-bounds.js';
import { SAMPLE_FILES } from '#lib/workspace/files.js';

/** The CSS rules behind the shared CodeMirror highlight style, by class name. */
function highlightRules(): Map<string, string> {
	const rules = (vaelHighlightStyle.module as unknown as { rules: string[] }).rules;
	const byClass = new Map<string, string>();
	for (const rule of rules) {
		const match = rule.match(/^\.(\S+) \{([^}]*)\}/);
		if (match) byClass.set(match[1], match[2].trim());
	}
	return byClass;
}

/**
 * The highlight rule applying to the middle of the first occurrence
 * of `needle` in a document parsed with the language for `path`.
 */
function ruleAt(path: string, doc: string, needle: string): string {
	const language = codemirrorLanguageForPath(path);
	if (!language) throw new Error(`no CodeMirror language for ${path}`);
	const state = EditorState.create({
		doc,
		extensions: [language]
	});
	const at = doc.indexOf(needle);
	if (at < 0) throw new Error(`needle not found in ${path} doc: ${needle}`);
	const middle = at + Math.floor(needle.length / 2);
	const rules = highlightRules();
	let found = '';
	highlightTree(syntaxTree(state), vaelHighlightStyle, (from, to, cls) => {
		if (from <= middle && middle < to) {
			for (const name of cls.split(' ')) {
				const rule = rules.get(name);
				if (rule && !found) found = rule;
			}
		}
	});
	return found;
}

const TS_DOC = `// a typescript module
import { read } from './read.ts';
export const answer: number = 42;
export function load(): string {
	return read('notes');
}
`;

const JSX_DOC = `// a jsx module
import { read } from './read.js';
export const answer = 42;
export function View() {
	return <section title="notes">{answer}</section>;
}
`;

const TSX_DOC = `// a tsx module
import { read } from './read.ts';
export const answer: number = 42;
export function View(): string {
	return <section title="notes">{String(answer)}</section>;
}
`;

const GO_DOC = `// a go module
package lib

import "strings"

/* block comment */
func Count(texts []string) int {
	n := 42
	for _, text := range texts {
		if strings.TrimSpace(text) != "" {
			n++
		}
	}
	return n
}
`;

describe('shared editor language mapping', () => {
	it('maps the schema formats and keeps JSON/YAML handling unchanged', () => {
		expect(editorLanguageForPath('config/workspace.json')).toBe('json');
		expect(editorLanguageForPath('config/workspace.yaml')).toBe('yaml');
		expect(editorLanguageForPath('config/workspace.yml')).toBe('yaml');
		expect(editorLanguageForPath('config/notes.json')).toBe('json');
		expect(monacoLanguageIdForPath('config/workspace.json')).toBe('json');
		expect(monacoLanguageIdForPath('config/workspace.yaml')).toBe('yaml');
	});

	it('maps every JavaScript and TypeScript variant, case-insensitively', () => {
		expect(editorLanguageForPath('src/main.ts')).toBe('typescript');
		expect(editorLanguageForPath('src/module.mts')).toBe('typescript');
		expect(editorLanguageForPath('src/legacy.cts')).toBe('typescript');
		expect(editorLanguageForPath('src/App.tsx')).toBe('tsx');
		expect(editorLanguageForPath('src/script.js')).toBe('javascript');
		expect(editorLanguageForPath('src/module.mjs')).toBe('javascript');
		expect(editorLanguageForPath('src/legacy.cjs')).toBe('javascript');
		expect(editorLanguageForPath('src/View.jsx')).toBe('jsx');
		expect(editorLanguageForPath('src/MAIN.TS')).toBe('typescript');
		expect(editorLanguageForPath('src/App.TSX')).toBe('tsx');
	});

	it('collapses the variants onto the Monaco language ids it registers', () => {
		expect(monacoLanguageIdForPath('src/main.ts')).toBe('typescript');
		expect(monacoLanguageIdForPath('src/module.mts')).toBe('typescript');
		expect(monacoLanguageIdForPath('src/legacy.cts')).toBe('typescript');
		expect(monacoLanguageIdForPath('src/App.tsx')).toBe('typescript');
		expect(monacoLanguageIdForPath('src/script.js')).toBe('javascript');
		expect(monacoLanguageIdForPath('src/module.mjs')).toBe('javascript');
		expect(monacoLanguageIdForPath('src/legacy.cjs')).toBe('javascript');
		expect(monacoLanguageIdForPath('src/View.jsx')).toBe('javascript');
	});

	it('maps Go files in both engines, case-insensitively', () => {
		expect(editorLanguageForPath('src/lib/notes.go')).toBe('go');
		expect(editorLanguageForPath('src/lib/NOTES.GO')).toBe('go');
		expect(monacoLanguageIdForPath('src/lib/notes.go')).toBe('go');
		expect(codemirrorLanguageForPath('src/lib/notes.go')).toBeDefined();
	});

	it('gives Go tab indentation and keeps two spaces elsewhere', () => {
		expect(indentOptionsForPath('src/lib/notes.go')).toEqual({ tabSize: 4, insertSpaces: false });
		expect(indentOptionsForPath('src/main.ts')).toEqual({ tabSize: 2, insertSpaces: true });
		expect(indentOptionsForPath('config/workspace.json')).toEqual({
			tabSize: 2,
			insertSpaces: true
		});
	});

	it('keeps Go files out of the bounded JS/TS worker snapshot', () => {
		expect(isJsTsPath('src/lib/notes.go')).toBe(false);
		const bounded = boundSnapshot(
			{
				'src/lib/notes.go': GO_DOC,
				'src/main.ts': TS_DOC
			},
			'src/lib/notes.go'
		);
		expect(Object.keys(bounded)).toEqual(['src/main.ts']);
	});

	it('ships an idiomatic tab-indented Go sample file', () => {
		const go = SAMPLE_FILES.find((file) => file.path === 'src/lib/notes.go');
		if (!go) throw new Error('Go sample missing');
		expect(go.content).toContain('package lib');
		expect(go.content).toContain('func Title(text string) string {');
		expect(go.content).toContain('\treturn strings.TrimSpace(text)');
		expect(go.content).toContain('// Note titles in Go');
	});

	it('leaves other files as plain text in both engines', () => {
		expect(editorLanguageForPath('README.md')).toBe('plaintext');
		expect(editorLanguageForPath('notes.txt')).toBe('plaintext');
		expect(editorLanguageForPath('LICENSE')).toBe('plaintext');
		expect(monacoLanguageIdForPath('README.md')).toBe('plaintext');
		expect(codemirrorLanguageForPath('README.md')).toBeUndefined();
	});
});

describe('CodeMirror JavaScript/TypeScript highlighting', () => {
	const cases: [string, string][] = [
		['src/main.ts', TS_DOC],
		['src/module.mts', TS_DOC],
		['src/legacy.cts', TS_DOC],
		['src/App.tsx', TSX_DOC],
		['src/script.js', TS_DOC.replace(': number', '').replace('(): string', '()')],
		['src/module.mjs', TS_DOC.replace(': number', '').replace('(): string', '()')],
		['src/View.jsx', JSX_DOC]
	];

	it.each(cases)('colours keyword, string, comment, and number in %s', (path, doc) => {
		expect(ruleAt(path, doc, '// a'), path).toContain('var(--vael-editor-comment');
		expect(ruleAt(path, doc, 'import'), path).toContain('var(--vael-editor-keyword');
		expect(ruleAt(path, doc, "'./read"), path).toContain('var(--vael-editor-string');
		expect(ruleAt(path, doc, '42'), path).toContain('var(--vael-editor-number');
		// The four roles stay visibly distinct from each other.
		const rules = new Set([
			ruleAt(path, doc, '// a'),
			ruleAt(path, doc, 'import'),
			ruleAt(path, doc, "'./read"),
			ruleAt(path, doc, '42')
		]);
		expect(rules.size, path).toBe(4);
	});

	it('provides a CodeMirror language for every JS/TS variant', () => {
		for (const path of [
			'src/main.ts',
			'src/module.mts',
			'src/legacy.cts',
			'src/App.tsx',
			'src/script.js',
			'src/module.mjs',
			'src/legacy.cjs',
			'src/View.jsx'
		]) {
			expect(codemirrorLanguageForPath(path), path).toBeDefined();
		}
	});

	it('keeps JSON highlighting on the shared roles', () => {
		const doc = `{\n\t"notebook": "fieldnotes",\n\t"search": { "literal": true },\n\t"tabSize": 2\n}`;
		expect(ruleAt('config/workspace.json', doc, '"notebook"')).toContain(
			'var(--vael-editor-property'
		);
		expect(ruleAt('config/workspace.json', doc, '"fieldnotes"')).toContain(
			'var(--vael-editor-string'
		);
		expect(ruleAt('config/workspace.json', doc, 'true')).toContain('var(--vael-editor-literal');
		expect(ruleAt('config/workspace.json', doc, '2')).toContain('var(--vael-editor-number');
	});

	it('keeps YAML highlighting on the shared roles', () => {
		const doc = `# a yaml document\nnotebook: fieldnotes\nsearch:\n  literal: true\neditor:\n  tabSize: 2\n`;
		expect(ruleAt('config/workspace.yaml', doc, '# a yaml')).toContain('var(--vael-editor-comment');
		expect(ruleAt('config/workspace.yaml', doc, 'notebook')).toContain(
			'var(--vael-editor-property'
		);
		expect(ruleAt('config/workspace.yaml', doc, 'true')).toContain('var(--vael-editor-literal');
		expect(ruleAt('config/workspace.yaml', doc, '2')).toContain('var(--vael-editor-number');
	});
});

describe('CodeMirror Go highlighting', () => {
	it('colours keyword, string, comment, and number in .go files', () => {
		expect(ruleAt('src/lib/notes.go', GO_DOC, '// a go')).toContain('var(--vael-editor-comment');
		expect(ruleAt('src/lib/notes.go', GO_DOC, '/* block')).toContain('var(--vael-editor-comment');
		expect(ruleAt('src/lib/notes.go', GO_DOC, 'package')).toContain('var(--vael-editor-keyword');
		expect(ruleAt('src/lib/notes.go', GO_DOC, 'func')).toContain('var(--vael-editor-keyword');
		expect(ruleAt('src/lib/notes.go', GO_DOC, '"strings"')).toContain('var(--vael-editor-string');
		expect(ruleAt('src/lib/notes.go', GO_DOC, '42')).toContain('var(--vael-editor-number');
		// The four roles stay visibly distinct from each other.
		const rules = new Set([
			ruleAt('src/lib/notes.go', GO_DOC, '// a go'),
			ruleAt('src/lib/notes.go', GO_DOC, 'package'),
			ruleAt('src/lib/notes.go', GO_DOC, '"strings"'),
			ruleAt('src/lib/notes.go', GO_DOC, '42')
		]);
		expect(rules.size).toBe(4);
	});
});

describe('Monaco palette theme JavaScript/TypeScript scopes', () => {
	it('maps the .ts scopes onto the shared roles', () => {
		const dracula = editorPaletteById('dracula');
		if (!dracula) throw new Error('dracula missing');
		const theme = editorPaletteMonacoTheme(dracula);
		const rule = (token: string) => theme.rules.find((entry) => entry.token === token);
		expect(rule('keyword.ts')?.foreground).toBe(dracula.tokens.keyword.slice(1));
		expect(rule('string.ts')?.foreground).toBe(dracula.tokens.string.slice(1));
		expect(rule('number.ts')?.foreground).toBe(dracula.tokens.number.slice(1));
		expect(rule('number.float.ts')?.foreground).toBe(dracula.tokens.number.slice(1));
		expect(rule('number.hex.ts')?.foreground).toBe(dracula.tokens.number.slice(1));
		expect(rule('comment.ts')).toMatchObject({
			foreground: dracula.tokens.comment.slice(1),
			fontStyle: 'italic'
		});
		expect(rule('comment.doc.ts')?.foreground).toBe(dracula.tokens.comment.slice(1));
		expect(rule('type.identifier.ts')?.foreground).toBe(dracula.tokens.type.slice(1));
		expect(rule('identifier.ts')?.foreground).toBe(dracula.tokens.variable.slice(1));
	});

	it('maps the .js scopes onto the same roles in a light palette', () => {
		const latte = editorPaletteById('catppuccin-latte');
		if (!latte) throw new Error('catppuccin-latte missing');
		const theme = editorPaletteMonacoTheme(latte);
		const rule = (token: string) => theme.rules.find((entry) => entry.token === token);
		expect(rule('keyword.js')?.foreground).toBe(latte.tokens.keyword.slice(1));
		expect(rule('string.js')?.foreground).toBe(latte.tokens.string.slice(1));
		expect(rule('number.js')?.foreground).toBe(latte.tokens.number.slice(1));
		expect(rule('comment.js')?.foreground).toBe(latte.tokens.comment.slice(1));
		expect(rule('type.identifier.js')?.foreground).toBe(latte.tokens.type.slice(1));
	});

	it('maps the .go scopes onto the shared roles', () => {
		const dracula = editorPaletteById('dracula');
		if (!dracula) throw new Error('dracula missing');
		const theme = editorPaletteMonacoTheme(dracula);
		const rule = (token: string) => theme.rules.find((entry) => entry.token === token);
		expect(rule('keyword.go')?.foreground).toBe(dracula.tokens.keyword.slice(1));
		expect(rule('string.go')?.foreground).toBe(dracula.tokens.string.slice(1));
		expect(rule('string.escape.go')?.foreground).toBe(dracula.tokens.string.slice(1));
		expect(rule('string.invalid.go')?.foreground).toBe(dracula.tokens.error.slice(1));
		expect(rule('number.go')?.foreground).toBe(dracula.tokens.number.slice(1));
		expect(rule('number.float.go')?.foreground).toBe(dracula.tokens.number.slice(1));
		expect(rule('number.hex.go')?.foreground).toBe(dracula.tokens.number.slice(1));
		expect(rule('comment.go')).toMatchObject({
			foreground: dracula.tokens.comment.slice(1),
			fontStyle: 'italic'
		});
		expect(rule('comment.doc.go')?.foreground).toBe(dracula.tokens.comment.slice(1));
		expect(rule('annotation.go')?.foreground).toBe(dracula.tokens.type.slice(1));
		expect(rule('delimiter.go')?.foreground).toBe(dracula.tokens.punctuation.slice(1));
	});
});
