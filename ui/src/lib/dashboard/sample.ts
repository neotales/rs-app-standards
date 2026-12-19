/**
 * The default dashboard layout.
 *
 * Asymmetric 12-column rhythm on wide screens: a broad launcher beside a
 * narrow note, a wide activity chart beside a narrow checklist, then the
 * category breakdown beside recent workspace files. On narrow screens the
 * same widgets stack in this reading order. Chart data is derived from
 * the bundled sample files at render time and labelled as sample data;
 * nothing here is a live metric.
 */
import { defaultSettingsFor } from './schema.js';
import type { DashboardConfig } from './types.js';

/** Default layout shown before any browser-local save exists. */
export const DEFAULT_DASHBOARD: DashboardConfig = {
	version: 1,
	title: 'Dashboard',
	widgets: [
		{
			id: 'launch',
			kind: 'launcher',
			width: 8,
			title: 'Launch',
			settings: defaultSettingsFor('launcher')
		},
		{
			id: 'note',
			kind: 'notes',
			width: 4,
			title: 'Notes',
			settings: {
				text: 'Layout ideas, links to keep, and things to try next — edit this note in the dashboard editor.'
			}
		},
		{ id: 'activity', kind: 'area-chart', width: 8, title: 'Activity', settings: {} },
		{
			id: 'today',
			kind: 'checklist',
			width: 4,
			title: 'Today',
			settings: defaultSettingsFor('checklist')
		},
		{ id: 'breakdown', kind: 'donut-chart', width: 4, title: 'By kind', settings: {} },
		{
			id: 'recent',
			kind: 'recent-files',
			width: 8,
			title: 'Recent workspace files',
			settings: { limit: 6 }
		}
	]
};

/** Deep copy of the default dashboard (safe to mutate as a draft). */
export function defaultDashboard(): DashboardConfig {
	return structuredClone(DEFAULT_DASHBOARD);
}
