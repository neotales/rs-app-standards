/**
 * Monaco adapter over the shared `SchemaProvider`.
 *
 * Monaco's built-in JSON language features run in a web worker and
 * would need the JSON worker plus its own schema wiring for JSON
 * only. This adapter instead registers the same in-process services
 * used for CodeMirror directly as Monaco providers on the main
 * thread: one code path for JSON and YAML (Monaco ships no YAML
 * schema service at all), no schema downloads. The engine module
 * disables Monaco's built-in JSON mode configuration so suggestions,
 * hovers, and markers come from this adapter alone.
 *
 * The adapter takes the real `monaco-editor` module object at runtime
 * but never imports it at runtime, so the mapping logic runs headless
 * in tests against a structural fake. Enum/constructor values
 * (`CompletionItemKind`, `MarkerSeverity`, `Range`) are read off that
 * object. In monaco-editor 0.58 `MarkupKind` is a string-union type,
 * not a runtime enum, so hover contents use plain `{ value }`.
 */
import type * as Monaco from 'monaco-editor';
import type { SchemaProvider } from './schema-service.js';

/** Structural subset of the Monaco module this adapter needs. */
export interface MonacoLike {
	languages: {
		registerCompletionItemProvider(
			languageId: string,
			provider: Monaco.languages.CompletionItemProvider
		): Monaco.IDisposable;
		registerHoverProvider(
			languageId: string,
			provider: Monaco.languages.HoverProvider
		): Monaco.IDisposable;
		CompletionItemKind: typeof Monaco.languages.CompletionItemKind;
	};
	editor: {
		setModelMarkers(
			model: Monaco.editor.ITextModel,
			owner: string,
			markers: Monaco.editor.IMarkerData[]
		): void;
	};
	MarkerSeverity: typeof Monaco.MarkerSeverity;
	Range: typeof Monaco.Range;
}

/** Marker owner string for this adapter's diagnostics. */
export const MARKER_OWNER = 'workspace-schema';

function wordRangeAt(
	monaco: MonacoLike,
	model: Monaco.editor.ITextModel,
	position: Monaco.Position
): Monaco.Range {
	const word = model.getWordUntilPosition(position);
	if (word && word.endColumn > word.startColumn) {
		return new monaco.Range(
			position.lineNumber,
			word.startColumn,
			position.lineNumber,
			word.endColumn
		);
	}
	return new monaco.Range(
		position.lineNumber,
		position.column,
		position.lineNumber,
		position.column
	);
}

/**
 * Register completion and hover providers for one language against
 * the shared schema service. Returns disposables for teardown.
 */
export function registerMonacoSchemaProviders(
	monaco: MonacoLike,
	languageId: string,
	service: SchemaProvider
): Monaco.IDisposable[] {
	const disposables: Monaco.IDisposable[] = [];

	disposables.push(
		monaco.languages.registerCompletionItemProvider(languageId, {
			async provideCompletionItems(model, position) {
				const offset = model.getOffsetAt(position);
				const value = model.getValue();
				const items = await service.completions(value, model.uri.toString(), offset);
				const baseRange = wordRangeAt(monaco, model, position);
				const baseStart = model.getOffsetAt({
					lineNumber: baseRange.startLineNumber,
					column: baseRange.startColumn
				});
				return {
					suggestions: items.map((item) => {
						// Quoted insert text ("search", "exact") must
						// replace the opening quote too, or accepting a
						// suggestion doubles it. Widen the range over a
						// quote immediately before the current word.
						const quote = item.insertText?.charAt(0);
						const range =
							(quote === '"' || quote === "'") && value.charAt(baseStart - 1) === quote
								? new monaco.Range(
										baseRange.startLineNumber,
										baseRange.startColumn - 1,
										baseRange.endLineNumber,
										baseRange.endColumn
									)
								: baseRange;
						const isValue = /^["'\d-]/.test(item.label) || item.insertText?.startsWith('"');
						return {
							label: item.label,
							kind: isValue
								? monaco.languages.CompletionItemKind.Value
								: monaco.languages.CompletionItemKind.Property,
							insertText: item.insertText ?? item.label,
							detail: item.detail,
							documentation: item.documentation ? { value: item.documentation } : undefined,
							range
						} as Monaco.languages.CompletionItem;
					})
				};
			},
			// Explicit invocation (Ctrl-Space) still works; the engine
			// options keep quick suggestions from forcing popups.
			triggerCharacters: []
		})
	);

	disposables.push(
		monaco.languages.registerHoverProvider(languageId, {
			async provideHover(model, position) {
				const offset = model.getOffsetAt(position);
				const text = await service.hover(model.getValue(), model.uri.toString(), offset);
				if (!text) return null;
				return {
					contents: [{ value: text }],
					range: wordRangeAt(monaco, model, position)
				} as Monaco.languages.Hover;
			}
		})
	);

	return disposables;
}

/** Validate one model and publish the results as Monaco markers. */
export async function refreshMonacoMarkers(
	monaco: MonacoLike,
	model: Monaco.editor.ITextModel,
	service: SchemaProvider,
	owner: string = MARKER_OWNER
): Promise<void> {
	const diags = await service.validate(model.getValue(), model.uri.toString());
	const markers: Monaco.editor.IMarkerData[] = diags.map((d) => ({
		severity:
			d.severity === 'warning' ? monaco.MarkerSeverity.Warning : monaco.MarkerSeverity.Error,
		message: d.message,
		source: owner,
		startLineNumber: d.startLine + 1,
		startColumn: d.startCharacter + 1,
		endLineNumber: d.endLine + 1,
		// Clamp the end column so zero-width ranges (missing property
		// at EOF) still render a marker.
		endColumn: Math.max(d.endCharacter + 1, d.startCharacter + 2)
	}));
	monaco.editor.setModelMarkers(model, owner, markers);
}

/** Re-validate on content change (debounced) and republish markers. */
export function bindMonacoValidation(
	monaco: MonacoLike,
	model: Monaco.editor.ITextModel,
	service: SchemaProvider,
	owner: string = MARKER_OWNER,
	debounceMs = 300
): Monaco.IDisposable {
	let disposed = false;
	let timer: ReturnType<typeof setTimeout> | null = null;
	const schedule = () => {
		if (timer !== null) clearTimeout(timer);
		timer = setTimeout(() => {
			timer = null;
			if (!disposed)
				void refreshMonacoMarkers(monaco, model, service, owner).catch(() => undefined);
		}, debounceMs);
	};
	const listener = model.onDidChangeContent(() => {
		if (!disposed) schedule();
	});
	schedule();
	return {
		dispose() {
			disposed = true;
			if (timer !== null) clearTimeout(timer);
			timer = null;
			listener.dispose();
		}
	};
}
