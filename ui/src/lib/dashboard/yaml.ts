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

/**
 * Walk the AST iteratively (explicit stack, no recursion) rejecting
 * aliases, anchors, explicit tags, merge keys — and enforcing the
 * nesting bound *during* traversal, before any recursive conversion
 * (`toJS`) can overflow the stack on a deeply nested document.
 * Container depth counts maps/sequences only: parsed value depth is
 * container depth + 1 (a scalar leaf), so containers may nest at most
 * `maxDepth - 1` levels.
 */
function astProblems(root: Node | null): string[] {
	const problems: string[] = [];
	const maxContainers = DASHBOARD_LIMITS.maxDepth - 1;
	type Frame = { node: Node; path: string; containers: number };
	const stack: Frame[] = root === null ? [] : [{ node: root, path: 'document', containers: 0 }];
	let depthReported = false;
	while (stack.length > 0) {
		const frame = stack.pop() as Frame;
		const { node, path, containers } = frame;
		if (node.constructor.name === 'Alias') {
			problems.push(`${path}: aliases are not allowed`);
			continue;
		}
		const tagged = node as Node & { anchor?: unknown; tag?: unknown };
		if (typeof tagged.anchor === 'string' && tagged.anchor !== '') {
			problems.push(`${path}: anchors are not allowed`);
		}
		if (typeof tagged.tag === 'string' && tagged.tag !== '') {
			problems.push(`${path}: tags are not allowed`);
		}
		const items = (node as { items?: unknown[] }).items;
		if (!Array.isArray(items)) continue;
		const nextContainers = containers + 1;
		if (nextContainers > maxContainers) {
			if (!depthReported) {
				problems.push(`document: nesting exceeds ${DASHBOARD_LIMITS.maxDepth} levels`);
				depthReported = true;
			}
			continue;
		}
		// Push children in reverse so traversal order stays document order.
		for (let i = items.length - 1; i >= 0; i -= 1) {
			const pair = items[i] as { key?: Node | null; value?: Node | null };
			const value = (pair.value ?? (items[i] as Node)) as Node;
			if (pair.key && pair.key.constructor.name === 'Scalar') {
				const keyValue = (pair.key as { value?: unknown }).value;
				if (keyValue === '<<') problems.push(`${path}: merge keys are not allowed`);
			}
			stack.push({ node: value, path: `${path}[${i}]`, containers: nextContainers });
			if (pair.key) {
				stack.push({ node: pair.key, path: `${path}[${i}].key`, containers: nextContainers });
			}
		}
	}
	return problems;
}

/** UTF-8 byte length of a string. */
export function utf8ByteLength(text: string): number {
	return new TextEncoder().encode(text).length;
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
	try {
		errors.push(...astProblems(doc.contents ?? null));
	} catch (error) {
		errors.push(`document: ${error instanceof Error ? firstLine(error.message) : 'parse failed'}`);
	}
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
	const result = validateDashboardConfig(value);
	if (!result.ok) return result;
	// Canonical cap at import acceptance: normalization (materialized
	// defaults, canonical block formatting) can grow a compact valid
	// document past the byte limit even when the input itself fits.
	// Refuse here — before preview/apply — rather than at Save time.
	if (!withinCanonicalByteCap(result.config)) {
		return {
			ok: false,
			errors: [
				`document: canonical YAML exceeds ${DASHBOARD_LIMITS.maxYamlBytes} UTF-8 bytes after normalization (compact input expands on canonical export); reduce or shorten content and try again`
			]
		};
	}
	return result;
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
 * this module would refuse to import back. The canonical form must also
 * fit the import byte cap — schema-valid configs can exceed it (e.g.
 * many multibyte notes), and those throw here instead of exporting a
 * document this module would reject on re-import.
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
	const text = stringify(ordered, { indent: 2, lineWidth: 0 });
	if (utf8ByteLength(text) > DASHBOARD_LIMITS.maxYamlBytes) {
		throw new Error(
			`Canonical YAML exceeds ${DASHBOARD_LIMITS.maxYamlBytes} UTF-8 bytes; it would not re-import`
		);
	}
	return text;
}

/**
 * Whether a config's canonical YAML fits the import byte cap. Used at
 * every acceptance point (save, load) so no path can persist a config
 * whose export could not be imported back.
 */
export function withinCanonicalByteCap(config: DashboardConfig): boolean {
	try {
		return utf8ByteLength(exportDashboardYaml(config)) <= DASHBOARD_LIMITS.maxYamlBytes;
	} catch {
		return false;
	}
}
