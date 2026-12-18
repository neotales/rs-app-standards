/**
 * CodeMirror 6 adapter over the shared `SchemaProvider`.
 *
 * Pure state-level helpers (`lintEditorState`, `hoverTextAt`,
 * `schemaCompletionSource`) are exported separately so they can be
 * tested without a DOM; the extension factories wire the same helpers
 * to an `EditorView`. Hover text is rendered as plain text (created
 * with `textContent`), so schema descriptions can never inject HTML.
 */
import { autocompletion, type CompletionSource } from '@codemirror/autocomplete';
import { linter, type Diagnostic as CmDiagnostic } from '@codemirror/lint';
import type { EditorState, Extension } from '@codemirror/state';
import { hoverTooltip, type EditorView } from '@codemirror/view';
import type { SchemaProvider } from './schema-service.js';
import type { TsIntelligenceProvider } from './ts-intelligence.js';

/**
 * Completion source offering the schema's keys and enum values.
 *
 * `filter: false` because the services already return items for the
 * exact caret context, and their label forms are inconsistent for
 * CodeMirror's matcher: JSON keys arrive unquoted (`search`) while
 * enum values arrive quoted (`"exact"`), so default filtering drops
 * keys typed after an opening quote. This source is the sole
 * override, so disabling filtering loses nothing.
 */
export function schemaCompletionSource(service: SchemaProvider, uri: string): CompletionSource {
	return async (context) => {
		const text = context.state.doc.toString();
		const items = await service.completions(text, uri, context.pos);
		if (items.length === 0) return null;
		const match = context.matchBefore(/[\w"']*/);
		return {
			from: match ? match.from : context.pos,
			options: items.map((item) => ({
				label: item.label,
				detail: item.detail,
				info: item.documentation,
				apply: item.insertText ?? item.label
			})),
			filter: false
		};
	};
}

/** Run schema validation over an editor state (headless-testable). */
export async function lintEditorState(
	state: EditorState,
	service: SchemaProvider,
	uri: string
): Promise<CmDiagnostic[]> {
	const diags = await service.validate(state.doc.toString(), uri);
	return diags.map((d) => ({
		from: d.startOffset,
		to: Math.max(d.endOffset, d.startOffset),
		severity: d.severity,
		message: d.message,
		source: 'workspace schema'
	}));
}

/** Linter factory for `linter(...)`, debounced by the caller. */
export function schemaLinter(service: SchemaProvider, uri: string) {
	return async (view: EditorView): Promise<CmDiagnostic[]> =>
		lintEditorState(view.state, service, uri);
}

/** Schema hover text at an offset (headless-testable). */
export async function hoverTextAt(
	state: EditorState,
	pos: number,
	service: SchemaProvider,
	uri: string
): Promise<string | null> {
	return service.hover(state.doc.toString(), uri, pos);
}

/** Hover tooltip showing the schema description as plain text. */
export function schemaHover(service: SchemaProvider, uri: string): Extension {
	return hoverTooltip(async (view: EditorView, pos: number) => {
		const text = await hoverTextAt(view.state, pos, service, uri);
		if (!text) return null;
		return {
			pos,
			create() {
				const dom = document.createElement('div');
				dom.textContent = text;
				return { dom };
			}
		};
	}) as Extension;
}

export interface SchemaExtensionOptions {
	/**
	 * Whether typing may open the completion popup automatically.
	 * Touch pointers pass false: completion stays available through
	 * Ctrl-Space / tap affordances without popping up per keystroke.
	 */
	activateOnTyping: boolean;
}

/** Snapshot accessor supplied by the engine (workspace drafts). */
export type WorkspaceFilesSource = () => Readonly<Record<string, string>>;

/**
 * Snapshot for one request: workspace drafts with the active file's
 * live editor text overlaid, so intelligence always sees exactly
 * what is on screen even before the parent records a keystroke.
 */
function snapshotFor(
	source: WorkspaceFilesSource,
	activePath: string,
	activeText: string
): Record<string, string> {
	return { ...source(), [activePath]: activeText };
}

/**
 * Completion source backed by the shared TS project. `filter: false`
 * for the same reason as the schema source: the language service
 * already returns items for the exact caret context, and CodeMirror's
 * own matcher would drop valid candidates (for example freshly
 * imported names whose typed prefix is incomplete at the word start).
 */
export function tsCompletionSource(
	provider: TsIntelligenceProvider,
	source: WorkspaceFilesSource,
	activePath: string
): CompletionSource {
	return async (context) => {
		const text = context.state.doc.toString();
		const items = await provider.completions(
			snapshotFor(source, activePath, text),
			activePath,
			context.pos
		);
		if (items.length === 0) return null;
		const match = context.matchBefore(/[\w$]*/);
		return {
			from: match ? match.from : context.pos,
			options: items.map((item) => ({
				label: item.label,
				type: item.kind,
				detail: item.detail,
				info: item.documentation,
				apply: item.insertText ?? item.label
			})),
			filter: false
		};
	};
}

/** TS hover text at an offset (headless-testable). */
export async function tsHoverTextAt(
	state: EditorState,
	pos: number,
	provider: TsIntelligenceProvider,
	source: WorkspaceFilesSource,
	activePath: string
): Promise<string | null> {
	return provider.hover(snapshotFor(source, activePath, state.doc.toString()), activePath, pos);
}

/** TS hover tooltip, rendered as plain text like the schema hover. */
export function tsHover(
	provider: TsIntelligenceProvider,
	source: WorkspaceFilesSource,
	activePath: string
): Extension {
	return hoverTooltip(async (view: EditorView, pos: number) => {
		const text = await tsHoverTextAt(view.state, pos, provider, source, activePath);
		if (!text) return null;
		return {
			pos,
			create() {
				const dom = document.createElement('div');
				dom.textContent = text;
				return { dom };
			}
		};
	}) as Extension;
}

/** Syntax + semantic lint over an editor state (headless-testable). */
export async function lintTsEditorState(
	state: EditorState,
	provider: TsIntelligenceProvider,
	source: WorkspaceFilesSource,
	activePath: string
): Promise<CmDiagnostic[]> {
	const diags = await provider.diagnostics(
		snapshotFor(source, activePath, state.doc.toString()),
		activePath
	);
	return diags.map((d) => ({
		from: d.startOffset,
		to: Math.max(d.endOffset, d.startOffset),
		severity: d.severity,
		message: d.message,
		source: 'workspace TypeScript'
	}));
}

/** Full JS/TS extension set: language syntax plus intelligence. */
export function codemirrorTsExtensions(
	provider: TsIntelligenceProvider,
	source: WorkspaceFilesSource,
	activePath: string,
	language: Extension | undefined,
	options: SchemaExtensionOptions
): Extension[] {
	return [
		...(language ? [language] : []),
		autocompletion({
			override: [tsCompletionSource(provider, source, activePath)],
			activateOnTyping: options.activateOnTyping
		}),
		tsHover(provider, source, activePath),
		linter(
			async (view: EditorView) => lintTsEditorState(view.state, provider, source, activePath),
			{ delay: 300 }
		)
	];
}

/**
 * Full schema extension set for one editor instance. `language` is the
 * syntax extension for the format (`json()` / `yaml()`), supplied by
 * the caller so this adapter stays format-agnostic.
 */
export function codemirrorSchemaExtensions(
	service: SchemaProvider,
	uri: string,
	language: Extension | undefined,
	options: SchemaExtensionOptions
): Extension[] {
	return [
		...(language ? [language] : []),
		autocompletion({
			override: [schemaCompletionSource(service, uri)],
			activateOnTyping: options.activateOnTyping
		}),
		schemaHover(service, uri),
		linter(schemaLinter(service, uri), { delay: 300 })
	];
}
