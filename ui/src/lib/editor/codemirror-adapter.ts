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
