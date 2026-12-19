/**
 * YAML v1 serialisation for dashboard documents.
 *
 * Parsing uses the maintained `yaml` package (eemeli/yaml, MIT) as a
 * direct dependency — the same parser `yaml-language-server` already
 * bundles transitively, now explicit so the dashboard does not depend on
 * another package's internals. The document is data only: exactly one
 * document, no duplicate keys, no tags, anchors, aliases or merge keys,
 * bounded to 64 KiB UTF-8 and nesting depth 8, then validated by
 * `schema.ts`. Importing never renders, fetches or follows links.
 *
 * Export is canonical: stable key order (`version`, `title`, `widgets`;
 * per widget `id`, `kind`, `width`, `title`, `settings`), so
 * `parse(export(config))` round-trips to the same normalised config.
 */
import { parseAllDocuments, stringify, type Node } from 'yaml';
import { validateDashboardConfig, type ValidationResult } from './schema.js';
import { DASHBOARD_LIMITS, type DashboardConfig } from './types.js';

/** The direct `yaml` dependency version this module is verified against. */
export const YAML_PARSER_PACKAGE = 'yaml@2.8.3 (MIT, eemeli/yaml)';

function firstLine(message: string): string {
	return message.split('\n')[0].replace(/:?\s*$/, '');
}

/** Reject aliases, anchors, explicit tags and merge keys anywhere in the AST. */
function astProblems(node: Node | null, path: string, problems: string[]): void {
	if (node === null || typeof node !== 'object') return;
	if (node.constructor.name === 'Alias') {
		problems.push(`${path}: aliases are not allowed`);
		return;
	}
	const tagged = node as Node & { anchor?: unknown; tag?: unknown };
	if (typeof tagged.anchor === 'string' && tagged.anchor !== '') {
		problems.push(`${path}: anchors are not allowed`);
	}
	if (typeof tagged.tag === 'string' && tagged.tag !== '') {
		problems.push(`${path}: tags are not allowed`);
	}
	const items = (node as { items?: unknown[] }).items;
	if (Array.isArray(items)) {
		items.forEach((item, i) => {
			const pair = item as { key?: Node | null; value?: Node | null };
			if (pair.key && pair.key.constructor.name === 'Scalar') {
				const keyValue = (pair.key as { value?: unknown }).value;
				if (keyValue === '<<') problems.push(`${path}: merge keys are not allowed`);
			}
			astProblems(pair.key ?? null, `${path}[${i}].key`, problems);
			astProblems(pair.value ?? (item as Node), `${path}[${i}]`, problems);
		});
	}
}

export type ImportResult = ValidationResult;

/**
 * Parse and validate a YAML v1 dashboard document. Returns every error
 * found; on success the normalised config (defaults materialised).
 * Pure and offline: no rendering, requests or navigation happen here.
 */
export function parseDashboardYaml(text: string): ImportResult {
	const bytes = new TextEncoder().encode(text).length;
	if (bytes > DASHBOARD_LIMITS.maxYamlBytes) {
		return {
			ok: false,
			errors: [`document: exceeds ${DASHBOARD_LIMITS.maxYamlBytes} bytes (UTF-8)`]
		};
	}
	let docs;
	try {
		docs = parseAllDocuments(text);
	} catch (error) {
		return {
			ok: false,
			errors: [`document: ${error instanceof Error ? firstLine(error.message) : 'parse failed'}`]
		};
	}
	if (docs.length !== 1) {
		return { ok: false, errors: ['document: must contain exactly one YAML document'] };
	}
	const doc = docs[0];
	const errors: string[] = doc.errors.map((e) => `document: ${firstLine(e.message)}`);
	const problems: string[] = [];
	astProblems(doc.contents ?? null, 'document', problems);
	errors.push(...problems);
	if (errors.length > 0) return { ok: false, errors };
	let value: unknown;
	try {
		value = doc.toJS() as unknown;
	} catch (error) {
		return {
			ok: false,
			errors: [`document: ${error instanceof Error ? firstLine(error.message) : 'parse failed'}`]
		};
	}
	return validateDashboardConfig(value);
}

function orderedWidget(widget: DashboardConfig['widgets'][number]): Record<string, unknown> {
	const base: Record<string, unknown> = {
		id: widget.id,
		kind: widget.kind,
		width: widget.width,
		title: widget.title
	};
	switch (widget.kind) {
		case 'launcher':
			base.settings = {
				links: widget.settings.links.map((link) => ({
					label: link.label,
					url: link.url,
					icon: link.icon
				}))
			};
			break;
		case 'checklist':
			base.settings = {
				items: widget.settings.items.map((item) => ({ text: item.text, done: item.done }))
			};
			break;
		case 'notes':
			base.settings = { text: widget.settings.text };
			break;
		case 'recent-files':
			base.settings = { limit: widget.settings.limit };
			break;
		case 'area-chart':
		case 'donut-chart':
			// No configurable keys: `settings` is omitted in canonical export.
			break;
	}
	return base;
}

/**
 * Serialise a (normalised) config to canonical YAML v1. The input is
 * re-validated first; invalid configs throw rather than emit a document
 * this module would refuse to import back.
 */
export function exportDashboardYaml(config: DashboardConfig): string {
	const result = validateDashboardConfig(config);
	if (!result.ok) {
		throw new Error(`Cannot export an invalid dashboard: ${result.errors.join('; ')}`);
	}
	const ordered = {
		version: 1,
		title: result.config.title,
		widgets: result.config.widgets.map(orderedWidget)
	};
	return stringify(ordered, { indent: 2, lineWidth: 0 });
}
