import { CompletionContext } from '@codemirror/autocomplete';
import { json as cmJson } from '@codemirror/lang-json';
import { yaml as cmYaml } from '@codemirror/lang-yaml';
import { EditorState } from '@codemirror/state';
import { describe, expect, it } from 'vitest';
import {
	codemirrorSchemaExtensions,
	hoverTextAt,
	lintEditorState,
	schemaCompletionSource
} from '#lib/editor/codemirror-adapter.js';
import {
	bindMonacoValidation,
	refreshMonacoMarkers,
	registerMonacoSchemaProviders,
	type MonacoLike
} from '#lib/editor/monaco-adapter.js';
import {
	SCHEMA_URI,
	documentUriForPath,
	schemaFormatForPath,
	workspaceSchema
} from '#lib/editor/schema.js';
import {
	MAX_SCHEMA_INPUT_CHARS,
	createSchemaProviders,
	type SchemaProvider,
	type SchemaProviders
} from '#lib/editor/schema-service.js';
import { SAMPLE_FILES } from '#lib/workspace/files.js';

const JSON_URI = documentUriForPath('config/workspace.json');
const YAML_URI = documentUriForPath('config/workspace.yaml');
const JSON_PROBE_URI = documentUriForPath('probe.data.json');
const YAML_PROBE_URI = documentUriForPath('probe.data.yaml');

const JSON_VALID = `{\n\t"notebook": "fieldnotes",\n\t"folders": ["notes"],\n\t"search": { "literal": true, "mode": "exact" },\n\t"editor": { "tabSize": 2 }\n}`;
const YAML_VALID = `notebook: fieldnotes\nfolders:\n  - notes\nsearch:\n  literal: true\n  mode: exact\neditor:\n  tabSize: 2\n`;

const norm = (label: string) => label.replace(/^["']|["']$/g, '');
const labels = (items: { label: string }[]) => items.map((i) => norm(i.label));
const offsetOf = (text: string, needle: string) => {
	const at = text.indexOf(needle);
	if (at < 0) throw new Error(`needle not found: ${needle}`);
	return at + Math.floor(needle.length / 2);
};

function docsFor(format: 'json' | 'yaml') {
	return format === 'json'
		? {
				valid: JSON_VALID,
				wrongType: `{"notebook":"x","folders":[],"search":{"literal":true,"mode":"exact"},"editor":{"tabSize":"two"}}`,
				badEnum: `{"notebook":"x","folders":[],"search":{"literal":true,"mode":"fuzzy"}}`,
				missingRequired: `{"folders":[],"search":{"literal":true,"mode":"exact"}}`,
				nestedMissing: `{"notebook":"x","folders":[],"search":{"literal":true}}`,
				additional: `{"notebook":"x","folders":[],"search":{"literal":true,"mode":"exact"},"bogus":1}`,
				syntax: `{"notebook": "x" "folders": []}`,
				keyText: `{\n\t"notebook": "fieldnotes",\n\t"sea`,
				enumText: `{"notebook":"x","folders":[],"search":{"literal":true,"mode":"ex`,
				nestedText: `{"notebook":"x","folders":[],"search":{"li`
			}
		: {
				valid: YAML_VALID,
				wrongType: `notebook: x\nfolders: []\nsearch:\n  literal: true\n  mode: exact\neditor:\n  tabSize: two\n`,
				badEnum: `notebook: x\nfolders: []\nsearch:\n  literal: true\n  mode: fuzzy\n`,
				missingRequired: `folders: []\nsearch:\n  literal: true\n  mode: exact\n`,
				nestedMissing: `notebook: x\nfolders: []\nsearch:\n  literal: true\n`,
				additional: `notebook: x\nfolders: []\nsearch:\n  literal: true\n  mode: exact\nbogus: 1\n`,
				syntax: `notebook: "x\nfolders: []\n`,
				keyText: `notebook: fieldnotes\nsea`,
				enumText: `notebook: x\nfolders: []\nsearch:\n  literal: true\n  mode: ex`,
				nestedText: `notebook: x\nfolders: []\nsearch:\n  li`
			};
}

async function serviceMatrix(svc: SchemaProvider, uri: string, format: 'json' | 'yaml') {
	const docs = docsFor(format);
	const msgs = async (text: string) => (await svc.validate(text, uri)).map((d) => d.message);

	expect(await svc.validate(docs.valid, uri), `${format} valid`).toEqual([]);

	expect((await msgs(docs.wrongType)).join(' '), format).toMatch(/integer/i);
	expect((await msgs(docs.badEnum)).join(' '), format).toMatch(/not accepted|not one of|exact/i);
	expect((await msgs(docs.missingRequired)).join(' '), format).toMatch(/notebook/i);
	expect((await msgs(docs.nestedMissing)).join(' '), format).toMatch(/mode/i);
	expect((await msgs(docs.additional)).join(' '), format).toMatch(/bogus|not allowed/i);
	expect(await svc.validate(docs.syntax, uri), format).not.toEqual([]);

	expect(labels(await svc.completions(docs.keyText, uri, docs.keyText.length)), format).toContain(
		'search'
	);
	expect(labels(await svc.completions(docs.enumText, uri, docs.enumText.length)), format).toContain(
		'exact'
	);
	expect(
		labels(await svc.completions(docs.nestedText, uri, docs.nestedText.length)),
		format
	).toContain('literal');

	const hoverName = await svc.hover(docs.valid, uri, offsetOf(docs.valid, 'notebook'));
	expect(hoverName, format).toMatch(/Notebook name/);
	const hoverMode = await svc.hover(docs.valid, uri, offsetOf(docs.valid, 'mode'));
	expect(hoverMode, format).toMatch(/How the query is matched/);
}

describe('shared offline schema services', () => {
	it('drives both formats from one schema', async () => {
		const providers = createSchemaProviders();
		await serviceMatrix(providers.json, JSON_URI, 'json');
		await serviceMatrix(providers.yaml, YAML_URI, 'yaml');
	});

	it('validates the shipped workspace examples cleanly', async () => {
		const providers = createSchemaProviders();
		for (const file of SAMPLE_FILES) {
			const format = schemaFormatForPath(file.path);
			if (format === 'json') {
				expect(
					await providers.json.validate(file.content, documentUriForPath(file.path)),
					file.path
				).toEqual([]);
			} else if (format === 'yaml') {
				expect(
					await providers.yaml.validate(file.content, documentUriForPath(file.path)),
					file.path
				).toEqual([]);
			}
		}
	});

	it('matches the shipped JSON and YAML examples by shape', () => {
		const json = SAMPLE_FILES.find((f) => f.path.endsWith('workspace.json'));
		const yaml = SAMPLE_FILES.find((f) => f.path.endsWith('workspace.yaml'));
		expect(json).toBeDefined();
		expect(yaml).toBeDefined();
		const parsed = JSON.parse(json?.content ?? '{}') as Record<string, unknown>;
		expect(Object.keys(parsed)).toEqual(['notebook', 'folders', 'search', 'editor']);
		expect(yaml?.content).toContain('notebook: fieldnotes');
		expect(yaml?.content).toContain('mode: exact');
	});

	it('never requests an external schema', async () => {
		const providers = createSchemaProviders();
		await serviceMatrix(providers.json, JSON_URI, 'json');
		await serviceMatrix(providers.yaml, YAML_URI, 'yaml');
		for (const provider of [providers.json, providers.yaml]) {
			for (const requested of provider.schemaRequests) {
				expect(requested).toBe(SCHEMA_URI);
			}
		}
	});

	it('degrades to plain editing for a document naming an external $schema', async () => {
		const providers = createSchemaProviders();
		const hostileUrl = 'https://example.invalid/evil.schema.json';
		const hostile = `{"$schema":"${hostileUrl}","notebook":"x","folders":[],"search":{"literal":true,"mode":"exact"}}`;
		// The service may *attempt* the named schema through the
		// request handler; the handler refuses everything except the
		// in-memory schema URI. Verified behaviour: the refusal
		// surfaces as one warning diagnostic, nothing is fetched, and
		// validation of the document itself continues.
		const diags = await providers.json.validate(hostile, JSON_URI);
		expect(diags).toHaveLength(1);
		expect(diags[0]?.severity).toBe('warning');
		expect(diags[0]?.message).toMatch(/Unable to load schema/);
		for (const requested of providers.json.schemaRequests) {
			expect([SCHEMA_URI, hostileUrl]).toContain(requested);
		}
	});

	it('reparses YAML after edits (monotonic document versions)', async () => {
		const providers = createSchemaProviders();
		const bad = docsFor('yaml').wrongType;
		expect(await providers.yaml.validate(bad, YAML_URI)).not.toEqual([]);
		expect(await providers.yaml.validate(YAML_VALID, YAML_URI)).toEqual([]);
		expect(await providers.yaml.validate(bad, YAML_URI)).not.toEqual([]);
	});

	it('skips schema features above the input bound', async () => {
		const providers = createSchemaProviders();
		const huge = 'x'.repeat(MAX_SCHEMA_INPUT_CHARS + 1);
		expect(await providers.json.validate(huge, JSON_URI)).toEqual([]);
		expect(await providers.yaml.validate(huge, YAML_URI)).toEqual([]);
		expect(await providers.json.completions(huge, JSON_URI, 0)).toEqual([]);
		expect(await providers.yaml.hover(huge, YAML_URI, 0)).toBeNull();
	});
});

describe('schema registry hygiene', () => {
	it('contains no external $ref anywhere', () => {
		const refs: string[] = [];
		const walk = (node: unknown): void => {
			if (Array.isArray(node)) {
				for (const item of node) walk(item);
			} else if (node !== null && typeof node === 'object') {
				for (const [key, value] of Object.entries(node)) {
					if (key === '$ref' && typeof value === 'string') refs.push(value);
					walk(value);
				}
			}
		};
		walk(workspaceSchema);
		for (const ref of refs) expect(ref.startsWith('#')).toBe(true);
	});

	it('associates the schema with the workspace config basenames only', () => {
		expect(schemaFormatForPath('config/workspace.json')).toBe('json');
		expect(schemaFormatForPath('config/workspace.yaml')).toBe('yaml');
		expect(schemaFormatForPath('config/workspace.yml')).toBe('yaml');
		expect(schemaFormatForPath('config/notes.json')).toBeNull();
		expect(schemaFormatForPath('src/main.ts')).toBeNull();
		expect(schemaFormatForPath('README.md')).toBeNull();
	});
});

// ---------- CodeMirror adapter (state-level, no DOM) ----------

describe('codemirror adapter helpers', () => {
	it('JSON: completions, lint, and hover over EditorState', async () => {
		const providers: SchemaProviders = createSchemaProviders();
		const keyText = docsFor('json').keyText;
		const state = EditorState.create({
			doc: keyText,
			extensions: codemirrorSchemaExtensions(providers.json, JSON_URI, cmJson(), {
				activateOnTyping: true
			})
		});
		const source = schemaCompletionSource(providers.json, JSON_URI) as unknown as (
			ctx: CompletionContext
		) => Promise<{ options: { label: string }[] } | null>;
		const result = await source(new CompletionContext(state, keyText.length, true));
		expect(labels(result?.options ?? [])).toContain('search');

		const badState = EditorState.create({ doc: docsFor('json').wrongType });
		const diags = await lintEditorState(badState, providers.json, JSON_URI);
		expect(diags.some((d) => /integer/i.test(d.message) && d.to > d.from)).toBe(true);

		const hover = await hoverTextAt(
			badState,
			offsetOf(badState.doc.toString(), 'notebook'),
			providers.json,
			JSON_URI
		);
		expect(hover).toMatch(/Notebook name/);
	});

	it('YAML: completions, lint, and hover over EditorState', async () => {
		const providers = createSchemaProviders();
		const keyText = docsFor('yaml').keyText;
		const state = EditorState.create({
			doc: keyText,
			extensions: codemirrorSchemaExtensions(providers.yaml, YAML_URI, cmYaml(), {
				activateOnTyping: false
			})
		});
		expect(state).toBeDefined();
		const source = schemaCompletionSource(providers.yaml, YAML_URI) as unknown as (
			ctx: CompletionContext
		) => Promise<{ options: { label: string }[] } | null>;
		const result = await source(new CompletionContext(state, keyText.length, true));
		expect(labels(result?.options ?? [])).toContain('search');

		const badState = EditorState.create({ doc: docsFor('yaml').badEnum });
		const diags = await lintEditorState(badState, providers.yaml, YAML_URI);
		expect(diags.some((d) => /not accepted|not one of|exact/i.test(d.message))).toBe(true);

		const hover = await hoverTextAt(
			badState,
			offsetOf(badState.doc.toString(), 'mode'),
			providers.yaml,
			YAML_URI
		);
		expect(hover).toMatch(/How the query is matched/);
	});

	it('probe URIs (*.data.json / *.data.yaml) also resolve the schema', async () => {
		const providers = createSchemaProviders();
		await serviceMatrix(providers.json, JSON_PROBE_URI, 'json');
		await serviceMatrix(providers.yaml, YAML_PROBE_URI, 'yaml');
	});
});

// ---------- Monaco adapter (structural fake, real provider shapes) ----------

class FakeRange {
	constructor(
		public startLineNumber: number,
		public startColumn: number,
		public endLineNumber: number,
		public endColumn: number
	) {}
}

class FakeModel {
	languageId: string;
	#callbacks: (() => void)[] = [];
	constructor(
		private text: string,
		languageId: string,
		private uriString: string
	) {
		this.languageId = languageId;
	}
	get uri() {
		return { toString: () => this.uriString };
	}
	getValue() {
		return this.text;
	}
	setValue(t: string) {
		this.text = t;
		for (const cb of this.#callbacks) cb();
	}
	getOffsetAt(pos: { lineNumber: number; column: number }) {
		const lines = this.text.split('\n');
		let off = 0;
		for (let i = 0; i < pos.lineNumber - 1; i++) off += (lines[i]?.length ?? 0) + 1;
		return off + pos.column - 1;
	}
	positionAt(offset: number) {
		const before = this.text.slice(0, offset);
		const lines = before.split('\n');
		return { lineNumber: lines.length, column: (lines[lines.length - 1]?.length ?? 0) + 1 };
	}
	getWordUntilPosition(pos: { lineNumber: number; column: number }) {
		const line = this.text.split('\n')[pos.lineNumber - 1] ?? '';
		const end = pos.column - 1;
		let start = end;
		while (start > 0 && /[\w"']/.test(line[start - 1] ?? '')) start--;
		let e = end;
		while (e < line.length && /[\w"']/.test(line[e] ?? '')) e++;
		return { word: line.slice(start, e), startColumn: start + 1, endColumn: e + 1 };
	}
	onDidChangeContent(cb: () => void) {
		this.#callbacks.push(cb);
		return { dispose: () => (this.#callbacks = this.#callbacks.filter((c) => c !== cb)) };
	}
}

function fakeMonaco(markers: Map<string, unknown[]>) {
	return {
		languages: {
			CompletionItemKind: { Property: 20, Value: 21 },
			registerCompletionItemProvider: () => ({ dispose() {} }),
			registerHoverProvider: () => ({ dispose() {} })
		},
		editor: {
			setModelMarkers: (_model: unknown, owner: string, m: unknown[]) => {
				markers.set(owner, m);
			}
		},
		MarkerSeverity: { Error: 8, Warning: 4, Info: 2, Hint: 1 },
		Range: FakeRange
	} as unknown as MonacoLike;
}

describe('monaco adapter over a structural fake', () => {
	it('registers providers and serves completions + hover for both formats', async () => {
		const providers = createSchemaProviders();
		const markers = new Map<string, unknown[]>();
		const completionProviders = new Map<string, unknown>();
		const hoverProviders = new Map<string, unknown>();
		const fake = {
			languages: {
				CompletionItemKind: { Property: 20, Value: 21 },
				registerCompletionItemProvider: (id: string, p: unknown) => {
					completionProviders.set(id, p);
					return { dispose() {} };
				},
				registerHoverProvider: (id: string, p: unknown) => {
					hoverProviders.set(id, p);
					return { dispose() {} };
				}
			},
			editor: {
				setModelMarkers: (_model: unknown, owner: string, m: unknown[]) => {
					markers.set(owner, m);
				}
			},
			MarkerSeverity: { Error: 8, Warning: 4, Info: 2, Hint: 1 },
			Range: FakeRange
		} as unknown as MonacoLike;

		registerMonacoSchemaProviders(fake, 'json', providers.json);
		registerMonacoSchemaProviders(fake, 'yaml', providers.yaml);
		expect(completionProviders.has('json')).toBe(true);
		expect(completionProviders.has('yaml')).toBe(true);

		for (const [lang, uri, keyText, validText] of [
			['json', JSON_URI, docsFor('json').keyText, JSON_VALID],
			['yaml', YAML_URI, docsFor('yaml').keyText, YAML_VALID]
		] as const) {
			const model = new FakeModel(keyText, lang, uri);
			const provider = completionProviders.get(lang) as {
				provideCompletionItems(
					m: unknown,
					p: unknown
				): Promise<{ suggestions: { label: string }[] }>;
			};
			const res = await provider.provideCompletionItems(
				model as never,
				model.positionAt(keyText.length)
			);
			expect(labels(res.suggestions), lang).toContain('search');

			const hModel = new FakeModel(validText, lang, uri);
			const hoverProvider = hoverProviders.get(lang) as {
				provideHover(m: unknown, p: unknown): Promise<{ contents: { value: string }[] } | null>;
			};
			const hover = await hoverProvider.provideHover(
				hModel as never,
				hModel.positionAt(offsetOf(validText, 'notebook'))
			);
			expect(hover?.contents?.[0]?.value ?? '', lang).toMatch(/Notebook name/);
		}
	});

	it('publishes markers and clears them after a fix (debounced binding)', async () => {
		const providers = createSchemaProviders();
		const markers = new Map<string, unknown[]>();
		const fake = fakeMonaco(markers);
		const model = new FakeModel(docsFor('json').wrongType, 'json', JSON_URI);
		const binding = bindMonacoValidation(
			fake,
			model as never,
			providers.json,
			'workspace-schema',
			0
		);
		await new Promise((r) => setTimeout(r, 30));
		const bad = (markers.get('workspace-schema') ?? []) as { message: string }[];
		expect(bad.some((m) => /integer/i.test(m.message))).toBe(true);

		model.setValue(JSON_VALID);
		await new Promise((r) => setTimeout(r, 30));
		expect(markers.get('workspace-schema') ?? []).toEqual([]);
		binding.dispose();
	});

	it('publishes YAML enum markers directly', async () => {
		const providers = createSchemaProviders();
		const markers = new Map<string, unknown[]>();
		const fake = fakeMonaco(markers);
		const model = new FakeModel(docsFor('yaml').badEnum, 'yaml', YAML_URI);
		await refreshMonacoMarkers(fake, model as never, providers.yaml);
		const found = (markers.get('workspace-schema') ?? []) as { message: string }[];
		expect(found.some((m) => /not accepted|not one of|exact/i.test(m.message))).toBe(true);
	});
});
