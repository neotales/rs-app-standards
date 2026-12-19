/**
 * CodeMirror 6 engine: the default editor surface.
 *
 * This module is loaded with a dynamic `import()` from the editor
 * component, so CodeMirror stays out of the initial bundle graph.
 * Per-path `EditorState`s are cached for the session, so switching
 * files preserves text, caret, scroll, and undo within this engine;
 * `resetDocument` builds a fresh state so discarded edits cannot be
 * resurrected by undo. Theming is entirely via CSS variables
 * scoped to the editor surface element (including the syntax
 * `HighlightStyle`): each editor-token variable falls back to the
 * matching application `--vael-*` token, so an application theme
 * switch and an editor palette switch are both attribute/style
 * changes that never remount the editor.
 *
 * Schema intelligence is wired per document: only files the shared
 * schema covers get completions, hover, and linting, through the
 * lazily loaded schema services. JS/TS-family files instead get
 * completions, hover, and syntax + semantic diagnostics from the
 * shared TS worker service over the workspace drafts
 * (`ts-intelligence.ts`). On touch pointers completions do not
 * auto-open while typing (`activateOnTyping: false`).
 *
 * Syntax languages come from the shared path mapping
 * (`languages.ts`): JSON and YAML keep their dedicated parsers,
 * and the JavaScript family (JS/JSX/TS/TSX and the
 * `mjs`/`cjs`/`mts`/`cts` module extensions) is highlighted by
 * `@codemirror/lang-javascript`, so TypeScript files are coloured
 * like the JSON/YAML examples instead of rendering as plain text.
 * Go files (`.go`) are highlighted by `@codemirror/lang-go` with
 * its bundled indentation, comment tokens, and bracket data plus
 * bracket matching/closing — syntax editing only, with no Go
 * language service, diagnostics, or code execution.
 */
import { closeBrackets, closeBracketsKeymap, completionKeymap } from '@codemirror/autocomplete';
import { history, historyKeymap, defaultKeymap } from '@codemirror/commands';
import { go as cmGo } from '@codemirror/lang-go';
import { javascript as cmJavascript } from '@codemirror/lang-javascript';
import { json as cmJson } from '@codemirror/lang-json';
import { yaml as cmYaml } from '@codemirror/lang-yaml';
import { tags } from '@lezer/highlight';
import {
	HighlightStyle,
	bracketMatching,
	indentOnInput,
	syntaxHighlighting
} from '@codemirror/language';
import type { EditorState, Extension } from '@codemirror/state';
import { EditorState as State } from '@codemirror/state';
import { EditorView, highlightActiveLine, keymap, lineNumbers } from '@codemirror/view';
import { codemirrorSchemaExtensions, codemirrorTsExtensions } from './codemirror-adapter.js';
import { editorLanguageForPath } from './languages.js';
import { documentUriForPath, schemaFormatForPath } from './schema.js';
import type { SchemaProvider, SchemaProviders } from './schema-service.js';
import type { TsIntelligenceProvider } from './ts-intelligence.js';
import { editorPaletteCssVar, type EditorPalette, type EditorPaletteTokenName } from './theme.js';
import { clampOffset, type EditorCallbacks, type EditorHandle } from './types.js';

/**
 * An editor-token colour: the palette variable scoped to the
 * editor surface, falling back to an application token when no
 * palette is active (the follow-application colours).
 */
function editorColor(token: EditorPaletteTokenName, fallback: string): string {
	return `var(${editorPaletteCssVar(token)}, ${fallback})`;
}

/**
 * Syntax colours bound to editor tokens (live across palettes and
 * application themes). Booleans, nulls, and atoms share the
 * literal role, which is distinct from keywords in both JSON and
 * YAML; YAML keys use the property role here just as JSON keys do.
 * The JavaScript/TypeScript tag families (module, definition, and
 * control keywords; line and block comments; integer and float
 * numbers) are subtags of these roles in Lezer's hierarchy, so
 * they inherit the same colours; class names take the type role
 * and regexp literals and string escapes take the string role,
 * matching the Monaco theme rules.
 */
export const vaelHighlightStyle = HighlightStyle.define([
	{ tag: tags.propertyName, color: editorColor('property', 'var(--vael-text-primary)') },
	{ tag: tags.name, color: editorColor('variable', 'var(--vael-text-primary)') },
	{ tag: tags.variableName, color: editorColor('variable', 'var(--vael-text-primary)') },
	{ tag: tags.string, color: editorColor('string', 'var(--vael-chart-2)') },
	{ tag: tags.special(tags.string), color: editorColor('string', 'var(--vael-chart-2)') },
	{ tag: tags.number, color: editorColor('number', 'var(--vael-chart-1)') },
	{ tag: tags.atom, color: editorColor('literal', 'var(--vael-chart-5)') },
	{ tag: tags.bool, color: editorColor('literal', 'var(--vael-chart-5)') },
	{ tag: tags.null, color: editorColor('literal', 'var(--vael-chart-5)') },
	{ tag: tags.keyword, color: editorColor('keyword', 'var(--vael-chart-5)') },
	{ tag: tags.meta, color: editorColor('keyword', 'var(--vael-chart-5)') },
	{ tag: tags.typeName, color: editorColor('type', 'var(--vael-chart-3)') },
	{ tag: tags.className, color: editorColor('type', 'var(--vael-chart-3)') },
	{ tag: tags.namespace, color: editorColor('type', 'var(--vael-chart-3)') },
	{ tag: tags.tagName, color: editorColor('type', 'var(--vael-chart-3)') },
	{ tag: tags.annotation, color: editorColor('type', 'var(--vael-chart-3)') },
	{ tag: tags.link, color: editorColor('type', 'var(--vael-chart-3)') },
	{ tag: tags.punctuation, color: editorColor('punctuation', 'var(--vael-text-muted)') },
	{ tag: tags.operator, color: editorColor('operator', 'var(--vael-text-secondary)') },
	{ tag: tags.escape, color: editorColor('string', 'var(--vael-chart-2)') },
	{ tag: tags.regexp, color: editorColor('string', 'var(--vael-chart-2)') },
	{ tag: tags.invalid, color: editorColor('error', 'var(--vael-status-danger)') },
	{
		tag: tags.comment,
		color: editorColor('comment', 'var(--vael-text-muted)'),
		fontStyle: 'italic'
	}
]);

/**
 * The CodeMirror syntax extension for a workspace path, from the
 * shared language mapping (`languages.ts`): JSON and YAML keep
 * their dedicated parsers, the JavaScript family is served by
 * `@codemirror/lang-javascript` with the `typescript` and `jsx`
 * options for the TS/TSX variants, and Go by
 * `@codemirror/lang-go`. Plain-text files get no language
 * extension.
 */
export function codemirrorLanguageForPath(path: string): Extension | undefined {
	switch (editorLanguageForPath(path)) {
		case 'json':
			return cmJson();
		case 'yaml':
			return cmYaml();
		case 'go':
			return cmGo();
		case 'javascript':
			return cmJavascript();
		case 'jsx':
			return cmJavascript({ jsx: true });
		case 'typescript':
			return cmJavascript({ typescript: true });
		case 'tsx':
			return cmJavascript({ typescript: true, jsx: true });
		case 'plaintext':
			return undefined;
	}
}

function isDarkAtMount(): boolean {
	const root = document.documentElement;
	const mode = root.getAttribute('data-theme');
	if (mode === 'dark' || mode === 'light') return mode === 'dark';
	return window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false;
}

export interface CodemirrorEngineOptions {
	host: HTMLElement;
	path: string;
	content: string;
	caretOffset: number;
	finePointer: boolean;
	callbacks: EditorCallbacks;
	/**
	 * Effective editor palette, or null to follow the application
	 * tokens. Rendering reads the palette through CSS variables on
	 * the editor surface, so this is kept for the dark/light base
	 * flag; `setPalette` updates the variables' owner, not the view.
	 */
	palette?: EditorPalette | null;
}

/** CodeMirror-backed `EditorHandle` with per-path state caching. */
export class CodemirrorEngine implements EditorHandle {
	/** Resolves once the view exists (or rejects if mounting failed). */
	readonly ready: Promise<void>;

	#host: HTMLElement;
	#path: string;
	#caretOffset: number;
	#finePointer: boolean;
	#callbacks: EditorCallbacks;
	#palette: EditorPalette | null;
	#view: EditorView | null = null;
	#states = new Map<string, EditorState>();
	#providers: SchemaProviders | null = null;
	#providersPromise: Promise<SchemaProviders> | null = null;
	#tsProvider: TsIntelligenceProvider | null = null;
	#tsPromise: Promise<TsIntelligenceProvider | null> | null = null;
	/** Monotonic operation token; destroy and each switch supersede prior work. */
	#opSeq = 0;
	#suppress = false;
	#destroyed = false;
	#pendingJump: { offset: number; end: number } | null = null;
	#chain: Promise<void> = Promise.resolve();

	constructor(options: CodemirrorEngineOptions) {
		this.#host = options.host;
		this.#path = options.path;
		this.#caretOffset = options.caretOffset;
		this.#finePointer = options.finePointer;
		this.#callbacks = options.callbacks;
		this.#palette = options.palette ?? null;
		this.ready = this.#init(options.content);
	}

	/** True while `op` is the newest operation on a live engine. */
	#isCurrent(op: number): boolean {
		return !this.#destroyed && op === this.#opSeq;
	}

	async #init(content: string): Promise<void> {
		// Initialization is not an operation a queued switch can
		// supersede: switches await `ready` and apply afterwards, so
		// only destruction (never a queued setDocument/resetDocument)
		// may stop the mount. Each of those increments #opSeq when it
		// runs, which previously invalidated this captured token and
		// left the editor permanently unmounted.
		const state = await this.#stateFor(this.#path, content);
		if (this.#destroyed) return;
		this.#view = new EditorView({
			state,
			parent: this.#host
		});
		this.#applyPendingJump();
	}

	async #loadProviders(): Promise<SchemaProviders> {
		this.#providersPromise ??= import('./schema-service.js').then((mod) =>
			mod.createSchemaProviders()
		);
		const providers = await this.#providersPromise;
		if (!this.#destroyed) this.#providers = providers;
		return providers;
	}

	#providerFor(path: string): Promise<SchemaProvider | null> {
		const format = schemaFormatForPath(path);
		if (format === null) return Promise.resolve(null);
		return this.#loadProviders().then((providers) => (this.#destroyed ? null : providers[format]));
	}

	/**
	 * Lazily create the shared TS intelligence provider, only for
	 * JS/TS-family files: the dynamic import keeps the worker client
	 * (and its worker chunk) out of every other path's load graph,
	 * and the worker itself is created on first request.
	 */
	#tsProviderFor(path: string): Promise<TsIntelligenceProvider | null> {
		const language = editorLanguageForPath(path);
		if (
			language !== 'javascript' &&
			language !== 'jsx' &&
			language !== 'typescript' &&
			language !== 'tsx'
		) {
			return Promise.resolve(null);
		}
		// A provider created after destroy is disposed immediately
		// and reported as unavailable, so a late dynamic import can
		// never leak a live worker or resurrect a dead engine.
		this.#tsPromise ??= import('./ts-intelligence.js').then((mod) => {
			const provider = mod.createTsIntelligenceProvider();
			if (this.#destroyed) {
				provider.dispose();
				return null;
			}
			this.#tsProvider = provider;
			return provider;
		});
		return this.#tsPromise;
	}

	#extensionsFor(
		path: string,
		provider: SchemaProvider | null,
		tsProvider: TsIntelligenceProvider | null
	): Extension[] {
		const language = codemirrorLanguageForPath(path);
		// Go indents with a tab (gofmt style); every other file keeps
		// the two-space insertion the workspace has always used.
		const tabInsert = editorLanguageForPath(path) === 'go' ? '\t' : '  ';
		const extensions: Extension[] = [
			lineNumbers(),
			highlightActiveLine(),
			history(),
			keymap.of([
				{
					key: 'Tab',
					run: (view) => {
						view.dispatch(view.state.replaceSelection(tabInsert));
						return true;
					}
				},
				...defaultKeymap,
				...historyKeymap,
				...completionKeymap
			]),
			syntaxHighlighting(vaelHighlightStyle),
			EditorView.contentAttributes.of({
				'aria-label': `Editing ${path}`,
				role: 'textbox',
				'aria-multiline': 'true'
			}),
			EditorView.theme(
				{
					'&': {
						backgroundColor: editorColor('background', 'var(--vael-bg-surface)'),
						color: editorColor('foreground', 'var(--vael-text-primary)'),
						height: '100%',
						fontSize: 'var(--vael-editor-font-size, 13px)'
					},
					'.cm-content': {
						caretColor: editorColor('caret', 'var(--vael-accent-text)'),
						fontFamily: 'var(--vael-font-mono)',
						lineHeight: '24px',
						padding: '12px 16px'
					},
					'.cm-scroller': { fontFamily: 'var(--vael-font-mono)' },
					'.cm-gutters': {
						backgroundColor: editorColor('gutterBackground', 'var(--vael-bg-sunken)'),
						color: editorColor('gutterForeground', 'var(--vael-text-muted)'),
						borderRight: '1px solid var(--vael-border-subtle)'
					},
					'.cm-activeLineGutter': {
						color: editorColor('foreground', 'var(--vael-text-primary)')
					},
					'.cm-activeLine': {
						backgroundColor: editorColor(
							'activeLineBackground',
							'color-mix(in srgb, var(--vael-accent-tint) 30%, transparent)'
						)
					},
					'.cm-selectionBackground, &.cm-focused .cm-selectionBackground, .cm-content ::selection':
						{ backgroundColor: editorColor('selectionBackground', 'var(--vael-accent-tint)') },
					'.cm-cursor, .cm-dropCursor': {
						borderLeftColor: editorColor('caret', 'var(--vael-accent-text)')
					},
					'.cm-tooltip': {
						backgroundColor: editorColor('surface', 'var(--vael-bg-elevated)'),
						border: '1px solid var(--vael-border-default)',
						color: editorColor('foreground', 'var(--vael-text-primary)')
					},
					'.cm-tooltip-autocomplete > ul > li[aria-selected="true"]': {
						backgroundColor: editorColor('selectionBackground', 'var(--vael-accent-tint)'),
						color: editorColor('foreground', 'var(--vael-text-primary)')
					},
					'.cm-tooltip-lint': { padding: '6px 8px' },
					'.cm-lintRange': {
						textDecoration: `underline wavy ${editorColor('number', 'var(--vael-status-warn)')}`
					},
					'.cm-lintRange-error': {
						textDecorationColor: editorColor('error', 'var(--vael-status-danger)')
					},
					'.cm-lintRange-warning': {
						textDecorationColor: editorColor('number', 'var(--vael-status-warn)')
					}
				},
				{ dark: this.#palette ? this.#palette.mode === 'dark' : isDarkAtMount() }
			),
			EditorView.updateListener.of((update) => {
				if (this.#destroyed || this.#suppress) return;
				const head = update.state.selection.main.head;
				this.#caretOffset = head;
				if (update.docChanged) {
					this.#callbacks.onContent(update.state.doc.toString(), head);
				} else if (update.selectionSet) {
					this.#callbacks.onCaret(head);
				}
			})
		];
		if (provider !== null) {
			extensions.push(
				...codemirrorSchemaExtensions(provider, documentUriForPath(path), language, {
					activateOnTyping: this.#finePointer
				})
			);
		} else if (tsProvider !== null) {
			extensions.push(
				...codemirrorTsExtensions(
					tsProvider,
					() => this.#callbacks.getWorkspaceFiles?.() ?? {},
					path,
					language,
					{ activateOnTyping: this.#finePointer }
				)
			);
		} else if (language) {
			extensions.push(language);
			if (editorLanguageForPath(path) === 'go') {
				// lang-go supplies the indentation rules, comment tokens,
				// and bracket pairs as language data; these extensions
				// turn that data on (re-indent on input, matched and
				// auto-closed brackets). Local name/keyword completions
				// bundled with lang-go stay available through the shared
				// completion keymap, but no Go service or diagnostics run.
				extensions.push(
					indentOnInput(),
					bracketMatching(),
					closeBrackets(),
					keymap.of(closeBracketsKeymap)
				);
			}
		}
		return extensions;
	}

	async #stateFor(path: string, content: string): Promise<EditorState> {
		const provider = await this.#providerFor(path);
		const tsProvider = provider === null ? await this.#tsProviderFor(path) : null;
		const caret = path === this.#path ? clampOffset(this.#caretOffset, content.length) : 0;
		return State.create({
			doc: content,
			selection: { anchor: caret },
			extensions: this.#extensionsFor(path, provider, tsProvider)
		});
	}

	#applyPendingJump(): void {
		if (!this.#pendingJump || !this.#view || this.#destroyed) return;
		const { offset, end } = this.#pendingJump;
		this.#pendingJump = null;
		this.jumpTo(offset, end);
	}

	focus(): void {
		if (this.#view && !this.#destroyed) this.#view.focus();
	}

	jumpTo(offset: number, end: number = offset): void {
		const view = this.#view;
		if (!view || this.#destroyed) {
			this.#pendingJump = { offset, end };
			return;
		}
		const length = view.state.doc.length;
		const anchor = clampOffset(offset, length);
		const head = clampOffset(end, length);
		this.#caretOffset = anchor;
		view.dispatch({
			selection: { anchor, head },
			effects: EditorView.scrollIntoView(anchor)
		});
		view.focus();
	}

	getCaret(): number {
		return this.#view?.state.selection.main.head ?? this.#caretOffset;
	}

	getSelection(): { start: number; end: number } {
		const range = this.#view?.state.selection.main;
		if (!range) return { start: this.#caretOffset, end: this.#caretOffset };
		return { start: range.from, end: range.to };
	}

	/**
	 * Record the effective palette. CodeMirror colours are CSS
	 * variables scoped to the editor surface element, which the
	 * editor component owns, so applying a palette is a style
	 * change there — this view (document, caret, selection, undo)
	 * is never remounted or reconfigured.
	 */
	setPalette(palette: EditorPalette | null): void {
		this.#palette = palette;
	}

	setDocument(path: string, content: string): Promise<void> {
		const run = async () => {
			await this.ready.catch(() => undefined);
			// Take the operation token only once initialization has
			// settled, so switches queued before `ready` apply after
			// the mount instead of invalidating it. Destruction in
			// the meantime still wins via #destroyed in #isCurrent.
			const op = ++this.#opSeq;
			if (!this.#isCurrent(op) || !this.#view) return;
			this.#suppress = true;
			try {
				if (path === this.#path) {
					if (this.#view.state.doc.toString() !== content) {
						this.#view.dispatch({
							changes: { from: 0, to: this.#view.state.doc.length, insert: content }
						});
					}
				} else {
					this.#states.set(this.#path, this.#view.state);
					let state = this.#states.get(path);
					if (!state) {
						state = await this.#stateFor(path, content);
						if (!this.#isCurrent(op) || !this.#view) return;
						this.#states.set(path, state);
					} else if (state.doc.toString() !== content) {
						const provider = await this.#providerFor(path);
						if (!this.#isCurrent(op)) return;
						const tsProvider = provider === null ? await this.#tsProviderFor(path) : null;
						if (!this.#isCurrent(op) || !this.#view) return;
						state = State.create({
							doc: content,
							selection: { anchor: clampOffset(this.#caretOffset, content.length) },
							extensions: this.#extensionsFor(path, provider, tsProvider)
						});
						this.#states.set(path, state);
					}
					if (!this.#isCurrent(op) || !this.#view) return;
					this.#view.setState(state);
					this.#path = path;
				}
			} finally {
				this.#suppress = false;
			}
			if (this.#isCurrent(op)) this.#applyPendingJump();
		};
		this.#chain = this.#chain.then(run, run);
		return this.#chain;
	}

	resetDocument(path: string, content: string): Promise<void> {
		const run = async () => {
			await this.ready.catch(() => undefined);
			const op = ++this.#opSeq;
			if (!this.#isCurrent(op) || !this.#view) return;
			// Fresh state (and fresh history): undo must not resurrect
			// discarded edits after a reset.
			if (path !== this.#path) this.#states.set(this.#path, this.#view.state);
			this.#states.delete(path);
			const state = await this.#stateFor(path, content);
			if (!this.#isCurrent(op) || !this.#view) return;
			this.#states.set(path, state);
			this.#suppress = true;
			try {
				this.#view.setState(state);
			} finally {
				this.#suppress = false;
			}
			if (!this.#isCurrent(op)) return;
			this.#path = path;
			this.#caretOffset = 0;
			this.#applyPendingJump();
		};
		this.#chain = this.#chain.then(run, run);
		return this.#chain;
	}

	async flush(): Promise<void> {
		await this.ready.catch(() => undefined);
		await this.#chain;
	}

	destroy(): void {
		this.#destroyed = true;
		this.#opSeq += 1;
		this.#tsProvider?.dispose();
		this.#tsProvider = null;
		this.#view?.destroy();
		this.#view = null;
		this.#states.clear();
		this.#host.replaceChildren();
	}
}
