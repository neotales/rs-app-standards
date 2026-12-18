/**
 * Editor-agnostic offline schema services over two in-process language
 * services:
 *
 * - JSON: `vscode-json-languageservice` (pinned stable 5.7.2; the 6.x
 *   line is prerelease-only and deliberately not used).
 * - YAML: `yaml-language-server` 2.0.0 (Red Hat), in-process API.
 *
 * Both are configured with the same inline workspace schema and a
 * schema request handler that only ever serves the in-memory schema
 * URI. Nothing is fetched: no remote schema, no file access, and the
 * YAML SchemaStore / Kubernetes CRD stores are disabled. A document
 * that names an external `$schema`, or a schema result that cannot be
 * produced offline, degrades to plain editing — the providers catch
 * service failures and return empty results instead of throwing.
 *
 * Input is bounded: documents over `MAX_SCHEMA_INPUT_CHARS` skip
 * schema validation, completion, and hover entirely.
 *
 * YAML trap (verified against the service): `yaml-language-server`
 * caches parsed documents by URI and only reparses when the text
 * document `version` changes. Documents here are therefore created
 * with a strictly monotonic version counter, never a fixed version.
 *
 * This module is loaded lazily, only when a schema-carrying file is
 * opened; importing it statically would pull both services into the
 * initial bundle.
 */
import { TextDocument } from 'vscode-languageserver-textdocument';
import { getLanguageService as getJsonLanguageService } from 'vscode-json-languageservice';
import { getLanguageService as getYamlLanguageService } from 'yaml-language-server';
import { SCHEMA_URI, cloneWorkspaceSchema, type SchemaFormat } from './schema.js';

/** Documents longer than this skip schema features (editing continues). */
export const MAX_SCHEMA_INPUT_CHARS = 256 * 1024;

/** One validation finding, with UTF-16 offsets into the document text. */
export interface SchemaDiagnostic {
	message: string;
	severity: 'error' | 'warning';
	startOffset: number;
	endOffset: number;
	startLine: number;
	startCharacter: number;
	endLine: number;
	endCharacter: number;
}

/** One schema completion suggestion. */
export interface SchemaCompletion {
	label: string;
	insertText?: string;
	detail?: string;
	documentation?: string;
}

/** Editor-agnostic schema intelligence for one format. */
export interface SchemaProvider {
	readonly format: SchemaFormat;
	/** Every URI the underlying service tried to load through the request handler. */
	readonly schemaRequests: string[];
	validate(text: string, uri: string): Promise<SchemaDiagnostic[]>;
	completions(text: string, uri: string, offset: number): Promise<SchemaCompletion[]>;
	hover(text: string, uri: string, offset: number): Promise<string | null>;
}

function markupText(contents: unknown): string | undefined {
	// The JSON service returns MarkedString[] for hover contents; the
	// YAML service returns a MarkupContent object. Handle both, plus
	// plain strings.
	if (typeof contents === 'string') return contents;
	if (Array.isArray(contents)) {
		const parts = contents.map((c) => markupText(c)).filter((c): c is string => !!c);
		return parts.length > 0 ? parts.join('\n\n') : undefined;
	}
	if (contents && typeof contents === 'object') {
		const c = contents as { value?: unknown };
		if (typeof c.value === 'string') return c.value;
	}
	return undefined;
}

/**
 * Offline guard: only the bundled in-memory schema may be "loaded",
 * from memory. Every other URI is recorded and refused.
 */
function offlineRequestService(schemaRequests: string[]) {
	return async (uri: string): Promise<string> => {
		schemaRequests.push(uri);
		if (uri === SCHEMA_URI) return JSON.stringify(cloneWorkspaceSchema());
		throw new Error(`offline schema service: refusing schema request for ${uri}`);
	};
}

function toDiagnostics(
	diags: readonly {
		message: unknown;
		severity?: number;
		range: {
			start: { line: number; character: number };
			end: { line: number; character: number };
		};
	}[],
	doc: TextDocument
): SchemaDiagnostic[] {
	return diags.map((d) => ({
		message: markupText(d.message) ?? String(d.message),
		severity: d.severity === 2 ? 'warning' : 'error',
		startOffset: doc.offsetAt(d.range.start),
		endOffset: doc.offsetAt(d.range.end),
		startLine: d.range.start.line,
		startCharacter: d.range.start.character,
		endLine: d.range.end.line,
		endCharacter: d.range.end.character
	}));
}

/** True when schema features apply to this document text at all. */
export function withinSchemaLimit(text: string): boolean {
	return text.length <= MAX_SCHEMA_INPUT_CHARS;
}

/** Create the JSON schema provider (created lazily, then reused). */
export function createJsonSchemaProvider(): SchemaProvider {
	const schemaRequests: string[] = [];
	const ls = getJsonLanguageService({
		schemaRequestService: offlineRequestService(schemaRequests),
		workspaceContext: {
			resolveRelativePath: (relativePath: string) => relativePath
		}
	});
	ls.configure({
		validate: true,
		allowComments: false,
		schemas: [
			{
				uri: SCHEMA_URI,
				fileMatch: ['**/workspace.json', '*.data.json'],
				schema: cloneWorkspaceSchema() as never
			}
		]
	});

	const makeDoc = (text: string, uri: string) => TextDocument.create(uri, 'json', 1, text);

	return {
		format: 'json',
		schemaRequests,
		async validate(text, uri) {
			if (!withinSchemaLimit(text)) return [];
			try {
				const doc = makeDoc(text, uri);
				const jsonDoc = ls.parseJSONDocument(doc);
				const diags = await ls.doValidation(doc, jsonDoc);
				return toDiagnostics(diags, doc);
			} catch {
				return [];
			}
		},
		async completions(text, uri, offset) {
			if (!withinSchemaLimit(text)) return [];
			try {
				const doc = makeDoc(text, uri);
				const jsonDoc = ls.parseJSONDocument(doc);
				const result = await ls.doComplete(doc, doc.positionAt(offset), jsonDoc);
				return (result?.items ?? []).map((item) => ({
					label: item.label,
					insertText: item.insertText ?? item.label,
					detail: item.detail,
					documentation: markupText(item.documentation)
				}));
			} catch {
				return [];
			}
		},
		async hover(text, uri, offset) {
			if (!withinSchemaLimit(text)) return null;
			try {
				const doc = makeDoc(text, uri);
				const jsonDoc = ls.parseJSONDocument(doc);
				const result = await ls.doHover(doc, doc.positionAt(offset), jsonDoc);
				return markupText(result?.contents) ?? null;
			} catch {
				return null;
			}
		}
	};
}

/** Create the YAML schema provider (created lazily, then reused). */
export function createYamlSchemaProvider(): SchemaProvider {
	const schemaRequests: string[] = [];
	type YamlSettingsParam = Parameters<typeof getYamlLanguageService>[0]['yamlSettings'];
	const ls = getYamlLanguageService({
		schemaRequestService: offlineRequestService(schemaRequests),
		workspaceContext: {
			resolveRelativePath: (relativePath: string) => relativePath
		},
		// Minimal settings stand-in: the in-process service only reads
		// these fields optionally. Both remote stores are disabled so
		// no SchemaStore / CRD catalog lookup can start.
		yamlSettings: {
			schemaStoreEnabled: false,
			kubernetesCRDStoreEnabled: false
		} as unknown as YamlSettingsParam
	});
	ls.configure({
		validate: true,
		hover: true,
		completion: true,
		hoverAnchor: false,
		hoverSchemaSource: false,
		schemas: [
			{
				uri: SCHEMA_URI,
				fileMatch: ['**/workspace.yaml', '**/workspace.yml', '*.data.yaml', '*.data.yml'],
				schema: cloneWorkspaceSchema()
			}
		]
	});

	// Monotonic versions: the YAML service caches parses by URI and
	// only reparses when the document version changes, so recreating
	// documents at version 1 would silently serve the first parse.
	let version = 0;
	const makeDoc = (text: string, uri: string) => TextDocument.create(uri, 'yaml', ++version, text);

	return {
		format: 'yaml',
		schemaRequests,
		async validate(text, uri) {
			if (!withinSchemaLimit(text)) return [];
			try {
				const doc = makeDoc(text, uri);
				const diags = await ls.doValidation(doc, false);
				return toDiagnostics(diags as never[], doc);
			} catch {
				return [];
			}
		},
		async completions(text, uri, offset) {
			if (!withinSchemaLimit(text)) return [];
			try {
				const doc = makeDoc(text, uri);
				const result = await ls.doComplete(doc, doc.positionAt(offset), false);
				return (result?.items ?? []).map((item) => ({
					label: item.label,
					insertText: (item as { insertText?: string }).insertText ?? item.label,
					detail: item.detail,
					documentation: markupText(item.documentation)
				}));
			} catch {
				return [];
			}
		},
		async hover(text, uri, offset) {
			if (!withinSchemaLimit(text)) return null;
			try {
				const doc = makeDoc(text, uri);
				const result = await ls.doHover(doc, doc.positionAt(offset));
				return markupText(result?.contents) ?? null;
			} catch {
				return null;
			}
		}
	};
}

/** Both providers, created once per lazily-loaded service instance. */
export interface SchemaProviders {
	json: SchemaProvider;
	yaml: SchemaProvider;
}

/** Create the JSON and YAML providers sharing the offline schema. */
export function createSchemaProviders(): SchemaProviders {
	return { json: createJsonSchemaProvider(), yaml: createYamlSchemaProvider() };
}
