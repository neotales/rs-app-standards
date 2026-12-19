/**
 * Local answer builder for the AI elements sample page.
 *
 * There is no model behind this page. Every answer is assembled here, in
 * the browser, from the bundled read-only sample files
 * ({@link SAMPLE_FILES}): literal text search over their lines, a
 * deterministic per-file summary (headings, exports, keys, command
 * branches), or an exact code excerpt. Sources are real `path:line`
 * references whose excerpts are the trimmed text of those lines, so a
 * reader can check every claim against the file it cites. Nothing is
 * fetched, stored, or executed.
 */
import { SAMPLE_FILES, type WorkspaceFile } from '#lib/workspace/files.js';

/** One cited line from a bundled sample file. */
export interface SourceRef {
	/** Bundled file the line comes from. */
	path: string;
	/** 1-based line number in that file. */
	line: number;
	/** The trimmed text of the cited line, exactly as written. */
	excerpt: string;
}

/** An exact multi-line excerpt copied from a bundled sample file. */
export interface CodeExcerpt {
	/** Display language label derived from the file extension. */
	language: string;
	/** The excerpt text, copied line for line from the bundled file. */
	code: string;
	/** Bundled file the excerpt comes from. */
	path: string;
	/** 1-based first line of the excerpt. */
	startLine: number;
	/** 1-based last line of the excerpt. */
	endLine: number;
}

/** Which deterministic strategy produced an answer. */
export type LocalAnswerKind = 'search' | 'code' | 'summary' | 'help' | 'no-results';

/** A complete local answer, ready to stream word by word. */
export interface LocalAnswer {
	/** Answer text (paragraphs separated by blank lines). */
	body: string;
	/** Cited lines backing the answer; empty only for help/no-results. */
	sources: SourceRef[];
	/** Exact code excerpt, when the prompt asked to see code. */
	code: CodeExcerpt | null;
	/** Suggested next questions, each of which this builder can answer. */
	followUps: string[];
	/** The strategy that produced the answer. */
	kind: LocalAnswerKind;
}

/** Longest prompt accepted by the composer and controller. */
export const MAX_PROMPT_CHARS = 1000;

/** Example prompts offered on the empty page; each routes through the builder. */
export const EXAMPLE_PROMPTS: string[] = [
	'How does literal search work in this notebook?',
	'Show me the searchFiles code.',
	'Where are notes saved, and what happens if storage is full?',
	'What commands does main.ts support?'
];

/** Words that carry no topical signal when searching prompt terms. */
const STOPWORDS = new Set([
	'how',
	'does',
	'do',
	'did',
	'what',
	'where',
	'when',
	'why',
	'which',
	'who',
	'is',
	'are',
	'was',
	'were',
	'be',
	'been',
	'the',
	'a',
	'an',
	'in',
	'on',
	'of',
	'to',
	'for',
	'from',
	'with',
	'and',
	'or',
	'me',
	'you',
	'your',
	'can',
	'could',
	'would',
	'please',
	'tell',
	'explain',
	'describe',
	'summarize',
	'summarise',
	'about',
	'this',
	'that',
	'it',
	'its',
	'work',
	'works',
	'working',
	'use',
	'used',
	'using',
	'give',
	'get',
	'find',
	'there',
	'here',
	'much',
	'many',
	'any',
	'all',
	'into',
	'over',
	'under'
]);

const MAX_SOURCES = 5;
const MAX_CODE_LINES = 30;

function linesOf(file: WorkspaceFile): string[] {
	return file.content.split('\n');
}

function toSource(file: WorkspaceFile, lineIndex: number): SourceRef {
	const lines = linesOf(file);
	return { path: file.path, line: lineIndex + 1, excerpt: (lines[lineIndex] ?? '').trim() };
}

/**
 * Find the first line in `file` containing `needle` (case-insensitive)
 * at or after `fromLine` (0-based). Returns null when there is no match.
 */
function findLine(
	file: WorkspaceFile,
	needle: string,
	fromLine = 0
): { file: WorkspaceFile; index: number } | null {
	const wanted = needle.toLowerCase();
	const lines = linesOf(file);
	for (let i = fromLine; i < lines.length; i += 1) {
		if ((lines[i] ?? '').toLowerCase().includes(wanted)) return { file, index: i };
	}
	return null;
}

function sourceAt(file: WorkspaceFile, needle: string, fromLine = 0): SourceRef | null {
	const found = findLine(file, needle, fromLine);
	return found === null ? null : toSource(file, found.index);
}

/**
 * Extract the searchable terms of a prompt: quoted phrases first, then
 * significant words with question/opener words removed. De-duplicated,
 * in prompt order, capped at eight terms.
 */
export function extractTerms(prompt: string): string[] {
	const terms: string[] = [];
	const seen = new Set<string>();
	const add = (term: string): void => {
		const cleaned = term.trim().toLowerCase();
		if (cleaned === '' || seen.has(cleaned) || terms.length >= 8) return;
		seen.add(cleaned);
		terms.push(cleaned);
	};
	for (const match of prompt.matchAll(/"([^"]+)"/g)) {
		const phrase = match[1]?.trim().toLowerCase();
		if (phrase) add(phrase);
	}
	for (const token of prompt.toLowerCase().match(/[a-z0-9][a-z0-9_.\-]*/g) ?? []) {
		const cleaned = token.replace(/^[.\-]+|[.\-]+$/g, '');
		if (cleaned.length < 2 || STOPWORDS.has(cleaned)) continue;
		add(cleaned);
	}
	return terms;
}

interface ScoredHit {
	source: SourceRef;
	score: number;
	/** True for lines that explain themselves: comments, headings, prose. */
	explanatory: boolean;
	fileIndex: number;
}

function isExplanatoryLine(raw: string): boolean {
	const trimmed = raw.trim();
	return trimmed.startsWith('//') || trimmed.startsWith('#') || /^[-*]\s/.test(trimmed);
}

/**
 * Literal, case-insensitive search of every bundled line for the given
 * terms, ranked by how many distinct terms a line contains (then
 * explanatory lines first, then file and line order). Lines that are
 * only punctuation never count.
 */
export function searchBundledFiles(
	terms: string[],
	files: WorkspaceFile[] = SAMPLE_FILES
): SourceRef[] {
	return rankHits(terms, files)
		.slice(0, MAX_SOURCES)
		.map((hit) => hit.source);
}

function rankHits(terms: string[], files: WorkspaceFile[]): ScoredHit[] {
	const needles = terms.map((term) => term.toLowerCase()).filter((term) => term !== '');
	if (needles.length === 0) return [];
	const hits: ScoredHit[] = [];
	files.forEach((file, fileIndex) => {
		linesOf(file).forEach((raw, index) => {
			const trimmed = raw.trim();
			if (trimmed === '' || /^[}\])]/.test(trimmed)) return;
			const lower = raw.toLowerCase();
			let score = 0;
			for (const needle of needles) {
				if (lower.includes(needle)) score += needle.includes(' ') ? 3 : 1;
			}
			if (score === 0) return;
			// Heading and comment lines explain; long prose lines are
			// sentences worth quoting; both outrank bare code lines.
			if (isExplanatoryLine(raw)) score += 0.5;
			else if (trimmed.length >= 40 && !trimmed.includes('{')) score += 0.25;
			hits.push({
				source: toSource(file, index),
				score,
				explanatory: isExplanatoryLine(raw),
				fileIndex
			});
		});
	});
	hits.sort(
		(a, b) => b.score - a.score || a.fileIndex - b.fileIndex || a.source.line - b.source.line
	);
	return hits;
}

/** The bundled file a prompt names, by path, basename, or the `readme` alias. */
export function findMentionedFile(
	prompt: string,
	files: WorkspaceFile[] = SAMPLE_FILES
): WorkspaceFile | null {
	const lower = prompt.toLowerCase();
	// Longest names first, so `config/workspace.yaml` wins over `workspace`.
	const byLength = [...files].sort((a, b) => b.path.length - a.path.length);
	for (const file of byLength) {
		if (lower.includes(file.path.toLowerCase())) return file;
	}
	for (const file of byLength) {
		const base = file.path.split('/').pop() ?? file.path;
		if (lower.includes(base.toLowerCase())) return file;
	}
	if (/\breadme\b/.test(lower)) {
		return files.find((file) => file.path.toLowerCase().endsWith('readme.md')) ?? null;
	}
	return null;
}

interface ExportedSymbol {
	name: string;
	file: WorkspaceFile;
	lineIndex: number;
	kind: 'function' | 'interface' | 'type' | 'const';
}

/** Every exported symbol in the bundled files, in file order. */
export function listExportedSymbols(files: WorkspaceFile[] = SAMPLE_FILES): ExportedSymbol[] {
	const symbols: ExportedSymbol[] = [];
	for (const file of files) {
		linesOf(file).forEach((raw, index) => {
			const match = raw.match(/^export\s+(function|interface|type|const)\s+([A-Za-z_$][\w$]*)/);
			if (match) {
				symbols.push({
					name: match[2] ?? '',
					file,
					lineIndex: index,
					kind: (match[1] ?? 'function') as ExportedSymbol['kind']
				});
			}
		});
	}
	return symbols;
}

function languageFor(path: string): string {
	if (path.endsWith('.go')) return 'Go';
	if (path.endsWith('.ts')) return 'TypeScript';
	if (path.endsWith('.json')) return 'JSON';
	if (path.endsWith('.yaml') || path.endsWith('.yml')) return 'YAML';
	if (path.endsWith('.md')) return 'Markdown';
	return 'Text';
}

function buildCodeAnswer(symbol: ExportedSymbol, files: WorkspaceFile[]): LocalAnswer {
	const lines = linesOf(symbol.file);
	let end = symbol.lineIndex;
	const cap = Math.min(lines.length - 1, symbol.lineIndex + MAX_CODE_LINES - 1);
	while (end < cap && (lines[end] ?? '') !== '}') end += 1;
	const code = lines.slice(symbol.lineIndex, end + 1).join('\n');
	const followUps: string[] = [`Summarize ${symbol.file.path}`];
	if (symbol.name.toLowerCase().includes('search')) {
		followUps.push('How does literal search work in this notebook?');
	} else if (files.some((file) => file.path.endsWith('search.ts'))) {
		followUps.push('Show me the searchFiles code.');
	}
	return {
		body:
			`Here is \`${symbol.name}\` from ${symbol.file.path}, ` +
			`lines ${symbol.lineIndex + 1}–${end + 1}, copied exactly from the bundled file.`,
		sources: [toSource(symbol.file, symbol.lineIndex)],
		code: {
			language: languageFor(symbol.file.path),
			code,
			path: symbol.file.path,
			startLine: symbol.lineIndex + 1,
			endLine: end + 1
		},
		followUps,
		kind: 'code'
	};
}

function buildSummaryAnswer(file: WorkspaceFile): LocalAnswer {
	const lines = linesOf(file);
	const sources: SourceRef[] = [];
	const pushSource = (index: number): void => {
		const source = toSource(file, index);
		if (!sources.some((s) => s.path === source.path && s.line === source.line)) {
			sources.push(source);
		}
	};
	let body = '';

	if (file.path.endsWith('.md')) {
		const headings: string[] = [];
		lines.forEach((raw, index) => {
			const match = raw.match(/^#{1,6}\s+(.*)$/);
			if (match) {
				headings.push(match[1] ?? '');
				pushSource(index);
			}
		});
		const introIndex = lines.findIndex(
			(raw, index) => index > 0 && raw.trim() !== '' && !raw.startsWith('#')
		);
		if (introIndex !== -1) pushSource(introIndex);
		const intro = introIndex === -1 ? '' : (lines[introIndex] ?? '').trim();
		body =
			`${file.path} opens: “${intro}” ` +
			(headings.length > 1 ? `Its sections, in order, are: ${headings.slice(1).join('; ')}.` : '');
	} else if (file.path.endsWith('.ts')) {
		const commentLines: string[] = [];
		for (let i = 0; i < lines.length; i += 1) {
			const trimmed = (lines[i] ?? '').trim();
			if (trimmed.startsWith('//')) {
				commentLines.push(trimmed.replace(/^\/\/\s*/, ''));
				pushSource(i);
			} else if (trimmed !== '') {
				break;
			}
		}
		const exports: string[] = [];
		const cases: string[] = [];
		lines.forEach((raw, index) => {
			const exportMatch = raw.match(
				/^export\s+(function|interface|type|const)\s+([A-Za-z_$][\w$]*)/
			);
			if (exportMatch) {
				exports.push(`${exportMatch[2] ?? ''} (${exportMatch[1] ?? ''})`);
				pushSource(index);
			}
			const caseMatch = raw.match(/^\s*case\s+'([^']+)'\s*:/);
			if (caseMatch) {
				cases.push(caseMatch[1] ?? '');
				pushSource(index);
			}
			if (/^\s*default\s*:/.test(raw)) cases.push('anything else');
		});
		const parts: string[] = [];
		if (commentLines.length > 0) parts.push(commentLines.join(' '));
		if (exports.length > 0) parts.push(`It exports: ${exports.join(', ')}.`);
		if (cases.length > 0) parts.push(`It branches on: ${cases.join(', ')}.`);
		body = `${file.path}. ${parts.join(' ')}`;
	} else if (file.path.endsWith('.json') || file.path.endsWith('.yaml')) {
		const topLevel: string[] = [];
		const settings: string[] = [];
		lines.forEach((raw, index) => {
			const isJson = file.path.endsWith('.json');
			const match = isJson
				? raw.match(/^(\s*)"([^"]+)"\s*:\s*(.*)$/)
				: raw.match(/^(\s*)([A-Za-z][\w]*)\s*:\s*(.*)$/);
			if (!match) return;
			const indent = (match[1] ?? '').length;
			const key = match[2] ?? '';
			const value = (match[3] ?? '').trim().replace(/,$/, '');
			const isTop = isJson ? indent === 1 : indent === 0;
			if (isTop) {
				topLevel.push(key);
				pushSource(index);
			}
			if (value !== '' && value !== '{' && value !== '[') {
				settings.push(`${key}: ${value.replace(/^"|"$/g, '')}`);
				pushSource(index);
			}
		});
		body = `${file.path} sets ${topLevel.join(', ')}. ` + `Its values are: ${settings.join('; ')}.`;
	} else {
		body = `${file.path} has ${lines.length} lines.`;
	}

	const firstFunction = listExportedSymbols([file]).find((symbol) => symbol.kind === 'function');
	const followUps = [
		...(firstFunction ? [`Show me the ${firstFunction.name} code.`] : []),
		'How does literal search work in this notebook?'
	];
	return {
		body: body.trim(),
		// Summaries cite more lines than search answers (every heading,
		// export, and setting the body mentions); the builder only ever
		// collects those from the one file being summarized.
		sources: sources.slice(0, 8),
		code: null,
		followUps,
		kind: 'summary'
	};
}

/**
 * Hand-checked summaries for the topics the example prompts ask about.
 * Each sentence is backed by the cited lines listed in `sources` (found
 * by needle, so a citation can never point at the wrong line). Returns
 * null when the prompt is not about one of these topics.
 */
function buildTopicAnswer(prompt: string, files: WorkspaceFile[]): LocalAnswer | null {
	const lower = prompt.toLowerCase();
	const byPath = (suffix: string): WorkspaceFile | undefined =>
		files.find((file) => file.path.endsWith(suffix));

	if (/\bsearch\b/.test(lower) && /(literal|how|case|pattern|work)/.test(lower)) {
		const readme = byPath('README.md');
		const searchTs = byPath('src/lib/search.ts');
		if (readme && searchTs) {
			const sources = [
				sourceAt(readme, 'Search is literal'),
				sourceAt(readme, 'never as a pattern'),
				sourceAt(searchTs, 'A note matches a line'),
				sourceAt(searchTs, 'Literal search: the query is plain text')
			].filter((source): source is SourceRef => source !== null);
			if (sources.length === 4) {
				return {
					body:
						'Search is literal: the query is matched character for character, ignoring case, ' +
						'never as a pattern — characters such as * and ? match themselves. A note matches ' +
						'a line when the line contains the query.\n\n' +
						'Those statements are quoted from README.md and src/lib/search.ts under Sources.',
					sources,
					code: null,
					followUps: [
						'Show me the searchFiles code.',
						'Summarize src/lib/search.ts',
						'Where are notes saved?'
					],
					kind: 'search'
				};
			}
		}
	}

	if (/(storage|saves?|saved|stored|store|loadnotes|localstorage)/.test(lower)) {
		const storageTs = byPath('src/lib/storage.ts');
		if (storageTs) {
			const sources = [
				sourceAt(storageTs, 'the sample keeps the same read/write shape in local storage'),
				sourceAt(storageTs, 'KEY_PREFIX'),
				sourceAt(storageTs, 'May throw when storage is full'),
				sourceAt(storageTs, 'notes.sort')
			].filter((source): source is SourceRef => source !== null);
			if (sources.length === 4) {
				return {
					body:
						'In this sample the notes live in the browser\u2019s local storage, under keys ' +
						'starting with `fieldnotes:note:` followed by the note path; loadNotes reads them ' +
						'back sorted by path. Saving may throw when storage is full or unavailable, so a ' +
						'caller can surface that failure instead of pretending the note was saved.\n\n' +
						'The same code notes that the real tool would talk to a folder on disk; the sample ' +
						'keeps the read/write shape in local storage so the workspace can be edited ' +
						'without a server.',
					sources,
					code: null,
					followUps: [
						'Show me the saveNote code.',
						'Summarize src/lib/storage.ts',
						'How does literal search work in this notebook?'
					],
					kind: 'search'
				};
			}
		}
	}

	if (/\btheme\b/.test(lower) || /operating system/.test(lower)) {
		const themeTs = byPath('src/lib/theme.ts');
		if (themeTs) {
			const sources = [
				sourceAt(themeTs, 'one of the built-in theme ids'),
				sourceAt(themeTs, "stored === 'system'"),
				sourceAt(themeTs, "getItem('fieldnotes:theme')"),
				sourceAt(themeTs, "setAttribute('data-vael-theme'"),
				sourceAt(themeTs, "removeAttribute('data-vael-theme')")
			].filter((source): source is SourceRef => source !== null);
			if (sources.length >= 4) {
				return {
					body:
						'The saved preference is stored under the `fieldnotes:theme` key. It is either ' +
						'`system` — follow the operating system — or one of the built-in theme ids listed ' +
						'in src/lib/theme.ts; anything unrecognized falls back to `system`. Applying a ' +
						'theme sets `data-vael-theme` and `data-theme` on the root element; for `system` ' +
						'both attributes are removed so the stylesheet defaults follow the operating system.',
					sources: sources.slice(0, MAX_SOURCES),
					code: null,
					followUps: [
						'Show me the applyTheme code.',
						'Summarize src/lib/theme.ts',
						'How does literal search work in this notebook?'
					],
					kind: 'search'
				};
			}
		}
	}

	return null;
}

/**
 * Build an answer to `prompt` from the bundled sample files only.
 * Deterministic: the same prompt always produces the same answer.
 */
export function buildLocalAnswer(
	prompt: string,
	files: WorkspaceFile[] = SAMPLE_FILES
): LocalAnswer {
	const question = prompt.trim();
	const lower = question.toLowerCase();
	const fileCount = files.length;

	if (question === '' || /^\s*(hi|hello|hey)\b/.test(lower) || /what can you do/.test(lower)) {
		return {
			body:
				`I can answer questions about the ${fileCount} bundled sample files in this project: ` +
				'how literal search works, where notes are saved, how the theme preference is applied, ' +
				'what a file contains, or what a function\u2019s code looks like. Every answer quotes ' +
				'or summarizes those files and lists the exact source lines under Sources.',
			sources: [],
			code: null,
			followUps: [...EXAMPLE_PROMPTS],
			kind: 'help'
		};
	}

	// Code: a named exported function, or "show the code" for a named file.
	// A summarizing question about a named file wins over a bare symbol
	// mention ("summarize main.ts" summarizes; it does not dump `main`).
	const symbols = listExportedSymbols(files).filter((symbol) => symbol.kind === 'function');
	const mentionsSymbol = (name: string): boolean =>
		new RegExp(`(?<![a-z0-9_])${name.toLowerCase()}(?![a-z0-9_])`).test(lower);
	const namedSymbol = symbols.find((symbol) => mentionsSymbol(symbol.name));
	const mentionedFile = findMentionedFile(question, files);
	const wantsCodeWord = /\b(code|implementation|source code)\b/.test(lower);
	const wantsToSee = /\b(show|see|display|print|view)\b/.test(lower);
	const wantsSummary =
		mentionedFile !== null &&
		/(summar|describe|what does|what is in|contains|sets?\b|branches|commands?\b.*support)/.test(
			lower
		);
	if (namedSymbol && wantsCodeWord) return buildCodeAnswer(namedSymbol, files);
	if (wantsSummary && mentionedFile) return buildSummaryAnswer(mentionedFile);
	if (namedSymbol && wantsToSee) return buildCodeAnswer(namedSymbol, files);
	if (wantsCodeWord && mentionedFile) {
		const firstFunction = symbols.find((symbol) => symbol.file.path === mentionedFile.path);
		if (firstFunction) return buildCodeAnswer(firstFunction, files);
	}

	// Quoted phrase: answer with the lines containing it, verbatim.
	const phrase =
		question
			.match(/"([^"]+)"/)?.[1]
			?.trim()
			.toLowerCase() ?? '';
	if (phrase !== '') {
		const hits = rankHits([phrase], files);
		if (hits.length > 0) {
			const sources = hits.slice(0, MAX_SOURCES).map((hit) => hit.source);
			const quoted = hits
				.slice(0, 3)
				.map((hit) => hit.source.excerpt)
				.join('\n\n');
			return {
				body:
					`The bundled files contain “${phrase}” in ${hits.length} ` +
					`${hits.length === 1 ? 'line' : 'lines'}:\n\n${quoted}`,
				sources,
				code: null,
				followUps: ['How does literal search work in this notebook?', 'Summarize README.md'],
				kind: 'search'
			};
		}
	}

	const topic = buildTopicAnswer(question, files);
	if (topic !== null) return topic;

	const terms = extractTerms(question);
	const hits = rankHits(terms, files);
	if (hits.length === 0) {
		const sought = phrase !== '' ? `“${phrase}”` : terms.join(', ') || 'that';
		return {
			body:
				`No lines in the ${fileCount} bundled sample files match ${sought}. ` +
				'I only answer from those files, so I cannot help with that one here. ' +
				'Try a word that appears in them — for example “literal”, “storage”, or “theme”.',
			sources: [],
			code: null,
			followUps: [
				'How does literal search work in this notebook?',
				'Summarize README.md',
				'Where are notes saved?'
			],
			kind: 'no-results'
		};
	}

	const sources = hits.slice(0, MAX_SOURCES).map((hit) => hit.source);
	const topFile = files[hits[0]?.fileIndex ?? 0];
	const topFunction = symbols.find((symbol) => symbol.file.path === topFile?.path);
	const followUps: string[] = [];
	if (topFunction) followUps.push(`Show me the ${topFunction.name} code.`);
	if (topFile) followUps.push(`Summarize ${topFile.path}`);
	for (const candidate of EXAMPLE_PROMPTS) {
		if (followUps.length >= 3) break;
		if (!followUps.includes(candidate)) followUps.push(candidate);
	}
	const quoted = hits
		.slice(0, 3)
		.map((hit) => hit.source.excerpt)
		.join('\n\n');
	return {
		body:
			`I searched the ${fileCount} bundled sample files for ${terms.join(', ')}. ` +
			`${hits.length} ${hits.length === 1 ? 'line matches' : 'lines match'}; the strongest ${hits.length === 1 ? 'match is' : 'matches are'}:\n\n${quoted}`,
		sources,
		code: null,
		followUps: followUps.slice(0, 3),
		kind: 'search'
	};
}
