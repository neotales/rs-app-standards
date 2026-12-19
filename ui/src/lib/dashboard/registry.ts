/**
 * Typed widget registry: the premade widgets a user can add to a
 * dashboard. Each entry declares its kind, label, description, Lucide
 * icon, default width and a factory for fresh default settings, so the
 * chooser, the schema defaults and the renderer stay in one place.
 */
import { ChartArea, Donut, FileText, FolderOpen, LayoutGrid, SquareCheckBig } from '@lucide/svelte';
import { defaultSettingsFor } from './schema.js';
import type { DashboardWidget, WidgetKind, WidgetWidth } from './types.js';

/** One premade widget definition. */
export interface WidgetDefinition<K extends WidgetKind = WidgetKind> {
	/** Registry kind stored in the document. */
	kind: K;
	/** Chooser label. */
	label: string;
	/** One-line chooser description. */
	description: string;
	/** Lucide icon component for the chooser. */
	icon: typeof LayoutGrid;
	/** Column span a new widget of this kind starts with. */
	defaultWidth: WidgetWidth;
	/** Fresh default settings for a new widget. */
	defaultSettings: () => DashboardWidget<K>['settings'];
}

/** Registry icon component type (Lucide icons share this shape). */
export type RegistryIcon = typeof LayoutGrid;

/** All premade widgets, in chooser order. */
export const WIDGET_REGISTRY: readonly WidgetDefinition[] = [
	{
		kind: 'launcher',
		label: 'Launcher',
		description: 'Shortcuts with icons to internal routes or HTTPS sites.',
		icon: LayoutGrid as RegistryIcon,
		defaultWidth: 8,
		defaultSettings: () => defaultSettingsFor('launcher') as DashboardWidget<'launcher'>['settings']
	},
	{
		kind: 'notes',
		label: 'Notes',
		description: 'A short personal note kept with the layout.',
		icon: FileText as RegistryIcon,
		defaultWidth: 4,
		defaultSettings: () => defaultSettingsFor('notes') as DashboardWidget<'notes'>['settings']
	},
	{
		kind: 'checklist',
		label: 'Checklist',
		description: 'A short list of things to get through.',
		icon: SquareCheckBig as RegistryIcon,
		defaultWidth: 4,
		defaultSettings: () =>
			defaultSettingsFor('checklist') as DashboardWidget<'checklist'>['settings']
	},
	{
		kind: 'area-chart',
		label: 'Activity chart',
		description: 'Lines per bundled sample file (sample data, labelled; reflects local edits).',
		icon: ChartArea as RegistryIcon,
		defaultWidth: 8,
		defaultSettings: () =>
			defaultSettingsFor('area-chart') as DashboardWidget<'area-chart'>['settings']
	},
	{
		kind: 'donut-chart',
		label: 'Category breakdown',
		description: 'Line share by file kind (sample data, labelled; reflects local edits).',
		icon: Donut as RegistryIcon,
		defaultWidth: 4,
		defaultSettings: () =>
			defaultSettingsFor('donut-chart') as DashboardWidget<'donut-chart'>['settings']
	},
	{
		kind: 'recent-files',
		label: 'Workspace files',
		description: 'Bundled sample workspace files in navigator order, opened in the workspace.',
		icon: FolderOpen as RegistryIcon,
		defaultWidth: 8,
		defaultSettings: () =>
			defaultSettingsFor('recent-files') as DashboardWidget<'recent-files'>['settings']
	}
];

/** Look up a registry definition by kind. */
export function widgetDefinition(kind: WidgetKind): WidgetDefinition {
	const found = WIDGET_REGISTRY.find((def) => def.kind === kind);
	if (!found) throw new Error(`Unknown widget kind: ${kind}`);
	return found;
}

/** Create a fresh widget of a kind with a unique id derived from `id`. */
export function createWidget<K extends WidgetKind>(
	kind: K,
	id: string,
	title: string
): DashboardWidget<K> {
	const def = widgetDefinition(kind) as WidgetDefinition<K>;
	return {
		id,
		kind,
		width: def.defaultWidth,
		title,
		settings: def.defaultSettings()
	} as DashboardWidget<K>;
}
