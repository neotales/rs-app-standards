/**
 * Strict, bounded validation for dashboard documents (YAML v1).
 *
 * Input is treated as `unknown` at this boundary and parsed once into
 * {@link DashboardConfig} with per-kind defaults materialised. Every
 * rejection is collected with a dotted path; unknown keys, unknown
 * versions and unsafe links are errors, never silently dropped.
 * Nothing here fetches, renders or navigates.
 */
import {
	DASHBOARD_LIMITS,
	type ChecklistItem,
	type DashboardConfig,
	type DashboardWidget,
	type LauncherIcon,
	type LauncherLink,
	type WidgetKind,
	type WidgetSettingsByKind,
	type WidgetWidth
} from './types.js';

const L = DASHBOARD_LIMITS;
const WIDTHS: readonly WidgetWidth[] = [4, 6, 8, 12];
const KINDS: readonly WidgetKind[] = [
	'launcher',
	'checklist',
	'area-chart',
	'donut-chart',
	'notes',
	'recent-files'
];
const ICONS: readonly LauncherIcon[] = [
	'home',
	'message',
	'calendar',
	'chart',
	'sliders',
	'grid',
	'folder',
	'file',
	'list',
	'check',
	'note',
	'link'
];

/** Known internal routes a launcher link may target (exact paths). */
export const KNOWN_INTERNAL_ROUTES: readonly string[] = [
	'/',
	'/chat',
	'/logs',
	'/diagnostics',
	'/appearance',
	'/sign-in',
	'/dashboard',
	'/components',
	'/layouts'
];

/** Validation outcome: a normalised config, or every problem found. */
export type ValidationResult =
	{ ok: true; config: DashboardConfig } | { ok: false; errors: string[] };

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Depth of a parsed value (`1` for a scalar), for the nesting bound.
 * Iterative (explicit stack) so adversarially deep values return a
 * large depth instead of overflowing the call stack; traversal stops
 * as soon as the depth exceeds the bound.
 */
export function valueDepth(value: unknown): number {
	let max = 1;
	const stack: { value: unknown; depth: number }[] = [{ value, depth: 1 }];
	while (stack.length > 0) {
		const { value: current, depth } = stack.pop() as { value: unknown; depth: number };
		if (depth > max) max = depth;
		if (max > DASHBOARD_LIMITS.maxDepth) return max;
		if (Array.isArray(current)) {
			for (const item of current) stack.push({ value: item, depth: depth + 1 });
		} else if (isRecord(current)) {
			for (const item of Object.values(current)) stack.push({ value: item, depth: depth + 1 });
		}
	}
	return max;
}

/**
 * Whether a launcher URL is safe to offer: a known internal route, or an
 * absolute `https:` URL with a valid host and no credentials. Anything
 * else (other schemes, protocol-relative, backslash tricks, credentials,
 * unknown internal paths) is rejected. Validation only — the link is
 * followed solely by explicit user navigation at render time.
 */
export function isSafeDashboardUrl(raw: string): boolean {
	if (raw !== raw.trim() || raw.length === 0 || raw.length > 512) return false;
	if (raw.includes('\\')) return false;
	if (raw.startsWith('/')) {
		if (raw.startsWith('//') || raw.includes('?') || raw.includes('#')) return false;
		if (!/^\/[a-z0-9\-/]*$/.test(raw)) return false;
		if (raw.split('/').includes('..')) return false;
		if (KNOWN_INTERNAL_ROUTES.includes(raw)) return true;
		// One level below the two index routes.
		return /^\/(components|layouts)\/[a-z][a-z0-9-]*$/.test(raw);
	}
	let url: URL;
	try {
		url = new URL(raw);
	} catch {
		return false;
	}
	if (url.protocol !== 'https:') return false;
	if (url.username !== '' || url.password !== '') return false;
	if (!/^[a-z0-9.-]+$/i.test(url.hostname)) return false;
	if (url.hostname.startsWith('.') || url.hostname.includes('..')) return false;
	return true;
}

/** Default launcher links used when a launcher widget omits `settings`. */
export function defaultLauncherLinks(): LauncherLink[] {
	return [
		{ label: 'Workspace', url: '/', icon: 'home' },
		{ label: 'Chat', url: '/chat', icon: 'message' },
		{ label: 'Appearance', url: '/appearance', icon: 'sliders' },
		{ label: 'Components', url: '/components', icon: 'grid' },
		{ label: 'Layouts', url: '/layouts/overview', icon: 'folder' },
		{ label: 'Diagnostics', url: '/diagnostics', icon: 'chart' }
	];
}

/** Default checklist items used when a checklist widget omits `settings`. */
export function defaultChecklistItems(): ChecklistItem[] {
	return [
		{ text: 'Review the sample workspace files', done: false },
		{ text: 'Try a different theme in Appearance', done: false },
		{ text: 'Export this dashboard as YAML', done: false }
	];
}

function rejectUnknownKeys(
	record: Record<string, unknown>,
	allowed: readonly string[],
	path: string,
	errors: string[]
): void {
	for (const key of Object.keys(record)) {
		if (!allowed.includes(key)) errors.push(`${path}.${key}: unknown key`);
	}
}

function readTitle(value: unknown, path: string, errors: string[]): string | null {
	if (typeof value !== 'string' || value.trim() === '') {
		errors.push(`${path}: must be a non-empty string`);
		return null;
	}
	if (value.length > L.maxTitleLength) {
		errors.push(`${path}: must be at most ${L.maxTitleLength} characters`);
		return null;
	}
	return value;
}

function readLink(value: unknown, path: string, errors: string[]): LauncherLink | null {
	if (!isRecord(value)) {
		errors.push(`${path}: must be a mapping`);
		return null;
	}
	rejectUnknownKeys(value, ['label', 'url', 'icon'], path, errors);
	const label = value.label;
	if (typeof label !== 'string' || label.trim() === '' || label.length > L.maxLinkLabelLength) {
		errors.push(`${path}.label: must be 1–${L.maxLinkLabelLength} characters`);
		return null;
	}
	const url = value.url;
	if (typeof url !== 'string' || !isSafeDashboardUrl(url)) {
		errors.push(
			`${path}.url: must be a known internal route or absolute HTTPS URL without credentials`
		);
		return null;
	}
	const icon = value.icon === undefined ? 'link' : value.icon;
	if (typeof icon !== 'string' || !(ICONS as readonly string[]).includes(icon)) {
		errors.push(`${path}.icon: unknown icon`);
		return null;
	}
	return { label, url, icon: icon as LauncherIcon };
}

function readChecklistItem(value: unknown, path: string, errors: string[]): ChecklistItem | null {
	if (!isRecord(value)) {
		errors.push(`${path}: must be a mapping`);
		return null;
	}
	rejectUnknownKeys(value, ['text', 'done'], path, errors);
	const text = value.text;
	if (typeof text !== 'string' || text.trim() === '' || text.length > L.maxChecklistTextLength) {
		errors.push(`${path}.text: must be 1–${L.maxChecklistTextLength} characters`);
		return null;
	}
	const done = value.done === undefined ? false : value.done;
	if (typeof done !== 'boolean') {
		errors.push(`${path}.done: must be true or false`);
		return null;
	}
	return { text, done };
}

/** Materialised defaults for one kind (fresh objects on every call). */
export function defaultSettingsFor<K extends WidgetKind>(kind: K): WidgetSettingsByKind[K] {
	switch (kind) {
		case 'launcher':
			return { links: defaultLauncherLinks() } as WidgetSettingsByKind[K];
		case 'checklist':
			return {
				items: defaultChecklistItems()
			} as WidgetSettingsByKind[K];
		case 'notes':
			return { text: '' } as WidgetSettingsByKind[K];
		case 'recent-files':
			return { limit: L.recentFilesLimit.fallback } as WidgetSettingsByKind[K];
		case 'area-chart':
		case 'donut-chart':
			return {} as WidgetSettingsByKind[K];
	}
}

function readSettings(
	kind: WidgetKind,
	value: unknown,
	path: string,
	errors: string[]
): DashboardWidget['settings'] | null {
	if (value === undefined) return defaultSettingsFor(kind);
	if (!isRecord(value)) {
		errors.push(`${path}: must be a mapping`);
		return null;
	}
	switch (kind) {
		case 'launcher': {
			rejectUnknownKeys(value, ['links'], path, errors);
			if (value.links === undefined) return { links: defaultLauncherLinks() };
			if (!Array.isArray(value.links) || value.links.length > L.maxLinks) {
				errors.push(`${path}.links: must be a list of at most ${L.maxLinks} links`);
				return null;
			}
			const links = value.links.map((link, i) => readLink(link, `${path}.links[${i}]`, errors));
			return links.every((link) => link !== null) ? { links: links as LauncherLink[] } : null;
		}
		case 'checklist': {
			rejectUnknownKeys(value, ['items'], path, errors);
			if (value.items === undefined) return { items: defaultChecklistItems() };
			if (!Array.isArray(value.items) || value.items.length > L.maxChecklistItems) {
				errors.push(`${path}.items: must be a list of at most ${L.maxChecklistItems} items`);
				return null;
			}
			const items = value.items.map((item, i) =>
				readChecklistItem(item, `${path}.items[${i}]`, errors)
			);
			return items.every((item) => item !== null) ? { items: items as ChecklistItem[] } : null;
		}
		case 'notes': {
			rejectUnknownKeys(value, ['text'], path, errors);
			const text = value.text === undefined ? '' : value.text;
			if (typeof text !== 'string' || text.length > L.maxNotesLength) {
				errors.push(`${path}.text: must be a string of at most ${L.maxNotesLength} characters`);
				return null;
			}
			return { text };
		}
		case 'recent-files': {
			rejectUnknownKeys(value, ['limit'], path, errors);
			const limit = value.limit === undefined ? L.recentFilesLimit.fallback : value.limit;
			if (
				typeof limit !== 'number' ||
				!Number.isInteger(limit) ||
				limit < L.recentFilesLimit.min ||
				limit > L.recentFilesLimit.max
			) {
				errors.push(
					`${path}.limit: must be an integer ${L.recentFilesLimit.min}–${L.recentFilesLimit.max}`
				);
				return null;
			}
			return { limit };
		}
		case 'area-chart':
		case 'donut-chart': {
			rejectUnknownKeys(value, [], path, errors);
			return {};
		}
	}
}

function readWidget(
	value: unknown,
	path: string,
	seenIds: Set<string>,
	errors: string[]
): DashboardWidget | null {
	if (!isRecord(value)) {
		errors.push(`${path}: must be a mapping`);
		return null;
	}
	rejectUnknownKeys(value, ['id', 'kind', 'width', 'title', 'settings'], path, errors);
	const id = value.id;
	if (typeof id !== 'string' || !/^[a-z][a-z0-9-]{0,47}$/.test(id)) {
		errors.push(`${path}.id: must match ^[a-z][a-z0-9-]{0,47}$`);
		return null;
	}
	if (seenIds.has(id)) {
		errors.push(`${path}.id: duplicate widget id "${id}"`);
		return null;
	}
	seenIds.add(id);
	const kind = value.kind;
	if (typeof kind !== 'string' || !(KINDS as readonly string[]).includes(kind)) {
		errors.push(`${path}.kind: unknown widget kind`);
		return null;
	}
	const k = kind as WidgetKind;
	const width = value.width;
	if (typeof width !== 'number' || !(WIDTHS as readonly number[]).includes(width)) {
		errors.push(`${path}.width: must be one of 4, 6, 8, 12`);
		return null;
	}
	const title = readTitle(value.title, `${path}.title`, errors);
	if (title === null) return null;
	const settings = readSettings(k, value.settings, `${path}.settings`, errors);
	if (settings === null) return null;
	return {
		id,
		kind: k,
		width: width as WidgetWidth,
		title,
		settings
	} as DashboardWidget;
}

/**
 * Validate an unknown parsed document into a normalised
 * {@link DashboardConfig}. Collects all errors; `version` must be the
 * number `1` and root keys are exactly `version`, `title`, `widgets`.
 */
export function validateDashboardConfig(input: unknown): ValidationResult {
	const errors: string[] = [];
	if (valueDepth(input) > L.maxDepth) {
		return { ok: false, errors: [`document: nesting exceeds ${L.maxDepth} levels`] };
	}
	if (!isRecord(input)) {
		return { ok: false, errors: ['document: must be a mapping'] };
	}
	rejectUnknownKeys(input, ['version', 'title', 'widgets'], 'document', errors);
	if (input.version !== 1) errors.push('document.version: must be 1');
	const title = readTitle(input.title, 'document.title', errors);
	if (!Array.isArray(input.widgets)) {
		errors.push('document.widgets: must be a list');
		return { ok: false, errors };
	}
	if (input.widgets.length > L.maxWidgets) {
		errors.push(`document.widgets: must contain at most ${L.maxWidgets} widgets`);
		return { ok: false, errors };
	}
	const seenIds = new Set<string>();
	const widgets = input.widgets.map((widget, i) =>
		readWidget(widget, `widgets[${i}]`, seenIds, errors)
	);
	if (errors.length > 0 || title === null || widgets.some((w) => w === null)) {
		return { ok: false, errors: errors.length > 0 ? errors : ['document: invalid'] };
	}
	return {
		ok: true,
		config: {
			version: 1,
			title,
			widgets: widgets as DashboardWidget[]
		}
	};
}
