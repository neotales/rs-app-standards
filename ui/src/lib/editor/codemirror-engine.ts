/**
 * CodeMirror 6 engine: the default editor surface.
 *
 * This module is loaded with a dynamic `import()` from the editor
 * component, so CodeMirror stays out of the initial bundle graph.
 * Per-path `EditorState`s are cached for the session, so switching
 * files preserves text, caret, scroll, and undo within this engine;
 * `resetDocument` builds a fresh state so discarded edits cannot be
 * resurrected by undo. Theming is entirely via `--vael-*` CSS
 * variables (including the syntax `HighlightStyle`), so a theme
 * switch is an attribute-only change and never remounts the editor.
 *
 * Schema intelligence is wired per document: only files the shared
 * schema covers get completions, hover, and linting, through the
 * lazily loaded schema services. On touch pointers completions do
 * not auto-open while typing (`activateOnTyping: false`).
 */
import { completionKeymap } from '@codemirror/autocomplete';
import { history, historyKeymap, defaultKeymap } from '@codemirror/commands';
import { json as cmJson } from '@codemirror/lang-json';
import { yaml as cmYaml } from '@codemirror/lang-yaml';
import { tags } from '@lezer/highlight';
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import type { EditorState, Extension } from '@codemirror/state';
import { EditorState as State } from '@codemirror/state';
import { EditorView, highlightActiveLine, keymap, lineNumbers } from '@codemirror/view';
import { codemirrorSchemaExtensions } from './codemirror-adapter.js';
import { documentUriForPath, schemaFormatForPath } from './schema.js';
import type { SchemaProvider, SchemaProviders } from './schema-service.js';
import { clampOffset, type EditorCallbacks, type EditorHandle } from './types.js';

/** Syntax colours bound to shared theme tokens (live across themes). */
const vaelHighlightStyle = HighlightStyle.define([
	{ tag: tags.propertyName, color: 'var(--vael-text-primary)' },
	{ tag: tags.name, color: 'var(--vael-text-primary)' },
	{ tag: tags.string, color: 'var(--vael-chart-2)' },
	{ tag: tags.special(tags.string), color: 'var(--vael-chart-2)' },
	{ tag: tags.number, color: 'var(--vael-chart-1)' },
	{ tag: tags.atom, color: 'var(--vael-chart-1)' },
	{ tag: tags.bool, color: 'var(--vael-chart-5)' },
	{ tag: tags.null, color: 'var(--vael-chart-5)' },
	{ tag: tags.keyword, color: 'var(--vael-chart-5)' },
	{ tag: tags.typeName, color: 'var(--vael-chart-3)' },
	{ tag: tags.link, color: 'var(--vael-chart-3)' },
	{ tag: tags.punctuation, color: 'var(--vael-text-muted)' },
	{ tag: tags.operator, color: 'var(--vael-text-secondary)' },
	{ tag: tags.comment, color: 'var(--vael-text-muted)', fontStyle: 'italic' }
]);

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
	#view: EditorView | null = null;
	#states = new Map<string, EditorState>();
	#providers: SchemaProviders | null = null;
	#providersPromise: Promise<SchemaProviders> | null = null;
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
		this.ready = this.#init(options.content);
	}

	async #init(content: string): Promise<void> {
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
		this.#providers = await this.#providersPromise;
		return this.#providers;
	}

	#providerFor(path: string): Promise<SchemaProvider | null> {
		const format = schemaFormatForPath(path);
		if (format === null) return Promise.resolve(null);
		return this.#loadProviders().then((providers) => providers[format]);
	}

	#extensionsFor(path: string, provider: SchemaProvider | null): Extension[] {
		const format = schemaFormatForPath(path);
		const language = format === 'json' ? cmJson() : format === 'yaml' ? cmYaml() : undefined;
		const extensions: Extension[] = [
			lineNumbers(),
			highlightActiveLine(),
			history(),
			keymap.of([
				{
					key: 'Tab',
					run: (view) => {
						view.dispatch(view.state.replaceSelection('  '));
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
						backgroundColor: 'var(--vael-bg-surface)',
						color: 'var(--vael-text-primary)',
						height: '100%',
						fontSize: '13px'
					},
					'.cm-content': {
						caretColor: 'var(--vael-accent-text)',
						fontFamily: 'var(--vael-font-mono)',
						lineHeight: '24px',
						padding: '12px 16px'
					},
					'.cm-scroller': { fontFamily: 'var(--vael-font-mono)' },
					'.cm-gutters': {
						backgroundColor: 'var(--vael-bg-sunken)',
						color: 'var(--vael-text-muted)',
						borderRight: '1px solid var(--vael-border-subtle)'
					},
					'.cm-activeLineGutter': { color: 'var(--vael-text-primary)' },
					'.cm-activeLine': {
						backgroundColor: 'color-mix(in srgb, var(--vael-accent-tint) 30%, transparent)'
					},
					'.cm-selectionBackground, &.cm-focused .cm-selectionBackground, .cm-content ::selection':
						{ backgroundColor: 'var(--vael-accent-tint)' },
					'.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--vael-accent-text)' },
					'.cm-tooltip': {
						backgroundColor: 'var(--vael-bg-elevated)',
						border: '1px solid var(--vael-border-default)',
						color: 'var(--vael-text-primary)'
					},
					'.cm-tooltip-autocomplete > ul > li[aria-selected="true"]': {
						backgroundColor: 'var(--vael-accent-tint)',
						color: 'var(--vael-text-primary)'
					},
					'.cm-tooltip-lint': { padding: '6px 8px' },
					'.cm-lintRange': { textDecoration: 'underline wavy var(--vael-status-warn)' },
					'.cm-lintRange-error': { textDecorationColor: 'var(--vael-status-danger)' },
					'.cm-lintRange-warning': { textDecorationColor: 'var(--vael-status-warn)' }
				},
				{ dark: isDarkAtMount() }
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
		} else if (language) {
			extensions.push(language);
		}
		return extensions;
	}

	async #stateFor(path: string, content: string): Promise<EditorState> {
		const provider = await this.#providerFor(path);
		const caret = path === this.#path ? clampOffset(this.#caretOffset, content.length) : 0;
		return State.create({
			doc: content,
			selection: { anchor: caret },
			extensions: this.#extensionsFor(path, provider)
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

	setDocument(path: string, content: string): Promise<void> {
		const run = async () => {
			await this.ready.catch(() => undefined);
			if (this.#destroyed || !this.#view) return;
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
						this.#states.set(path, state);
					} else if (state.doc.toString() !== content) {
						const provider = await this.#providerFor(path);
						state = State.create({
							doc: content,
							selection: { anchor: clampOffset(this.#caretOffset, content.length) },
							extensions: this.#extensionsFor(path, provider)
						});
						this.#states.set(path, state);
					}
					this.#view.setState(state);
					this.#path = path;
				}
			} finally {
				this.#suppress = false;
			}
			this.#applyPendingJump();
		};
		this.#chain = this.#chain.then(run, run);
		return this.#chain;
	}

	resetDocument(path: string, content: string): Promise<void> {
		const run = async () => {
			await this.ready.catch(() => undefined);
			if (this.#destroyed || !this.#view) return;
			// Fresh state (and fresh history): undo must not resurrect
			// discarded edits after a reset.
			if (path !== this.#path) this.#states.set(this.#path, this.#view.state);
			this.#states.delete(path);
			const state = await this.#stateFor(path, content);
			this.#states.set(path, state);
			this.#suppress = true;
			try {
				this.#view.setState(state);
			} finally {
				this.#suppress = false;
			}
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
		this.#view?.destroy();
		this.#view = null;
		this.#states.clear();
		this.#host.replaceChildren();
	}
}
