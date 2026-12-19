/**
 * Shared definitions for the component demo pages.
 *
 * One ordered list drives the persistent component navigation in
 * `ComponentsNav.svelte` (rendered by the components layout, so the
 * nav keeps one slot, order, and measurement on every page). New
 * pages append their entry here rather than duplicating link markup
 * per page.
 */
export const COMPONENT_PAGES = [
	{ id: 'index', label: 'Index', href: '/components' },
	{ id: 'forms', label: 'Forms', href: '/components/forms' },
	{
		id: 'lists',
		label: 'Lists & dialogs',
		href: '/components/lists'
	},
	{ id: 'ai', label: 'AI elements', href: '/components/ai' },
	{ id: 'inputs', label: 'Inputs', href: '/components/inputs' },
	{
		id: 'validation',
		label: 'Validation',
		href: '/components/validation'
	},
	{
		id: 'feedback',
		label: 'Feedback',
		href: '/components/feedback'
	},
	{
		id: 'navigation',
		label: 'Navigation',
		href: '/components/navigation'
	},
	{ id: 'charts', label: 'Charts', href: '/components/charts' },
	{
		id: 'calendar',
		label: 'Calendar',
		href: '/components/calendar'
	},
	{ id: 'data-grid', label: 'Data grid', href: '/components/data-grid' }
] as const;

/** One component demo page: stable id, link label, and route. */
export type ComponentPage = (typeof COMPONENT_PAGES)[number];

/** Stable identifier for a component demo page. */
export type ComponentPageId = ComponentPage['id'];

/** Route of a component demo page. */
export type ComponentPageHref = ComponentPage['href'];

/**
 * Resolve a pathname to its component page, ignoring a trailing slash
 * (`/components/` is the Index page). Returns `undefined` outside the
 * component pages.
 */
export function componentPageForPath(pathname: string): ComponentPage | undefined {
	const normalized =
		pathname.length > 1 && pathname.endsWith('/') ? pathname.slice(0, -1) : pathname;
	return COMPONENT_PAGES.find((page) => page.href === normalized);
}
