/**
 * Configurable dashboard: domain types (YAML v1 contract).
 *
 * This is the user-facing contract documented in this package's README.
 * A dashboard document is data only: it names widget kinds, widths, titles
 * and per-kind settings. It never carries markup, scripts, embeds or
 * fetch targets, and importing one never renders or requests anything —
 * links are followed only by an explicit user navigation.
 *
 * Root keys are exactly `version`, `title` and `widgets`. `version` must
 * be the number `1`. Each widget has exactly `id`, `kind`, `width` and
 * `title`, plus optional `settings`; unknown keys anywhere are rejected.
 */

/** Widget kinds shipped in the registry. */
export type WidgetKind =
	'launcher' | 'checklist' | 'area-chart' | 'donut-chart' | 'notes' | 'recent-files';

/** Column span on the 12-column wide layout (`4`/`6`/`8`/`12` of 12). */
export type WidgetWidth = 4 | 6 | 8 | 12;

/** Icon names a launcher link may use; mapped to Lucide icons at render. */
export type LauncherIcon =
	| 'home'
	| 'message'
	| 'calendar'
	| 'chart'
	| 'sliders'
	| 'grid'
	| 'folder'
	| 'file'
	| 'list'
	| 'check'
	| 'note'
	| 'link';

/** One shortcut in a launcher widget. */
export interface LauncherLink {
	/** Visible label (max 40 characters). */
	label: string;
	/** Known internal route or absolute HTTPS URL without credentials. */
	url: string;
	/** Lucide icon name shown beside the label. */
	icon: LauncherIcon;
}

/** One checklist row. */
export interface ChecklistItem {
	/** Row text (max 120 characters). */
	text: string;
	/** Whether the row starts checked. */
	done: boolean;
}

/** Per-kind settings, keyed by widget kind (discriminated by `kind`). */
export interface WidgetSettingsByKind {
	launcher: { links: LauncherLink[] };
	checklist: { items: ChecklistItem[] };
	/** Area chart over the bundled sample files; no configurable keys. */
	'area-chart': Record<string, never>;
	/** Donut of sample lines by kind; no configurable keys. */
	'donut-chart': Record<string, never>;
	notes: { text: string };
	'recent-files': { limit: number };
}

/** Settings type for one widget kind. */
export type WidgetSettings<K extends WidgetKind> = WidgetSettingsByKind[K];

/** One placed widget of a specific kind. */
export interface WidgetFor<K extends WidgetKind> {
	/** Unique id matching `^[a-z][a-z0-9-]{0,47}$`. */
	id: string;
	/** Registry kind. */
	kind: K;
	/** Column span on the wide layout. */
	width: WidgetWidth;
	/** Widget heading (max 80 characters). */
	title: string;
	/** Settings with defaults materialised (see `schema.ts`). */
	settings: WidgetSettingsByKind[K];
}

/**
 * One placed widget: a discriminated union over `kind`, so `settings`
 * narrows with the kind. `DashboardWidget<'notes'>` picks one variant.
 */
export type DashboardWidget<K extends WidgetKind = WidgetKind> = K extends WidgetKind
	? WidgetFor<K>
	: never;

/** A whole dashboard document. */
export interface DashboardConfig {
	/** Schema version; always `1` in this contract. */
	version: 1;
	/** Dashboard title shown in the top bar (max 80 characters). */
	title: string;
	/** Widgets in reading order (0–32). */
	widgets: DashboardWidget[];
}

/** Hard bounds enforced by the schema (see `schema.ts`). */
export const DASHBOARD_LIMITS = {
	/** Maximum YAML document size in UTF-8 bytes (64 KiB). */
	maxYamlBytes: 64 * 1024,
	/** Maximum parsed nesting depth. */
	maxDepth: 8,
	/** Maximum number of widgets. */
	maxWidgets: 32,
	/** Maximum dashboard/widget title length. */
	maxTitleLength: 80,
	/** Maximum notes text length. */
	maxNotesLength: 2000,
	/** Maximum launcher links per widget. */
	maxLinks: 24,
	/** Maximum link label length. */
	maxLinkLabelLength: 40,
	/** Maximum checklist items per widget. */
	maxChecklistItems: 32,
	/** Maximum checklist item text length. */
	maxChecklistTextLength: 120,
	/** Bounds for the recent-files limit setting. */
	recentFilesLimit: { min: 1, max: 12, fallback: 6 }
} as const;
