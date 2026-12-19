import { cleanup, fireEvent, render, screen, within } from '@testing-library/svelte';
import { axe } from 'vitest-axe';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import AiElementsRoute from '#lib/components/ai-elements/AiElementsRoute.svelte';
import CalendarRoute from '#lib/components/component-pages/CalendarRoute.svelte';
import ComponentsNav from '#lib/components/component-pages/ComponentsNav.svelte';
import { COMPONENT_PAGES, componentPageForPath } from '#lib/components/component-pages/nav.js';
import FormsRoute from '#lib/components/component-pages/FormsRoute.svelte';
import ListsRoute from '#lib/components/component-pages/ListsRoute.svelte';
import {
	filterEntries,
	sampleEntries,
	sortEntries
} from '#lib/components/component-pages/entries.js';

function allStoredValues(): string {
	let stored = '';
	for (let index = 0; index < localStorage.length; index += 1) {
		const key = localStorage.key(index);
		if (key !== null) stored += `${key} ${localStorage.getItem(key) ?? ''}`;
	}
	return stored;
}

describe('sample entry helpers', () => {
	it('filters by status and search without mutating the input', () => {
		const entries = sampleEntries();
		expect(filterEntries(entries, '', 'draft')).toHaveLength(3);
		expect(filterEntries(entries, 'harbour', 'all')).toHaveLength(2);
		expect(filterEntries(entries, 'maya chen', 'filed')[0]?.title).toBe('Ferry queue notes');
	});

	it('sorts by title and updated date in both directions', () => {
		const entries = sampleEntries();
		expect(sortEntries(entries, 'title', 'asc')[0].title).toBe('Ferry queue notes');
		expect(sortEntries(entries, 'updated', 'desc')[0].title).toBe('Harbour light at dusk');
		expect(sortEntries(entries, 'updated', 'asc')[0].title).toBe('Workshop shelf, winter list');
		// The source order is untouched (reset relies on a fresh copy).
		expect(entries[0].title).toBe('Harbour light at dusk');
	});
});

describe('forms component page', () => {
	beforeEach(() => {
		localStorage.clear();
	});
	afterEach(() => {
		cleanup();
		localStorage.clear();
		vi.restoreAllMocks();
		vi.unstubAllGlobals();
	});

	it('shows the labelled entry fields and states', async () => {
		render(FormsRoute);
		expect(screen.getByRole('heading', { name: 'Forms', level: 1 })).toBeTruthy();
		expect((screen.getByLabelText('Title') as HTMLInputElement).value).toBe(
			'Harbour light at dusk'
		);
		expect(screen.getByRole('combobox', { name: /Category:/ }).textContent).toContain('Field note');
		expect(screen.getByLabelText('Where')).toBeTruthy();
		expect(screen.getByLabelText('Notebook entry')).toBeTruthy();
		expect(screen.getByRole('radio', { name: /Draft/ })).toBeTruthy();
		const share = screen.getByRole('switch', { name: 'Share with the reading group' });
		expect(share.getAttribute('aria-checked')).toBe('false');
		// Sharing is preview-only; it never adds the entry to Lists.
		expect(screen.getByText(/shows it as shared in the preview only/)).toBeTruthy();
		expect(document.body.textContent).not.toContain('adds it to the group copy');
		await fireEvent.click(share);
		expect(share.getAttribute('aria-checked')).toBe('true');
		await fireEvent.click(screen.getByRole('button', { name: 'Preview entry' }));
		expect(screen.getByText('Shared (preview only)')).toBeTruthy();

		const code = screen.getByLabelText('Entry code') as HTMLInputElement;
		expect(code.readOnly).toBe(true);
		expect(code.value).toBe('FN-104');
		const archived = screen.getByLabelText('Archived entry title') as HTMLInputElement;
		expect(archived.disabled).toBe(true);
	});

	it('validates inline, focuses the first invalid field, and saves without storage', async () => {
		const fetchFn = vi.fn(async () => {
			throw new Error('component pages must not fetch');
		});
		vi.stubGlobal('fetch', fetchFn);
		render(FormsRoute);

		const title = screen.getByLabelText('Title') as HTMLInputElement;
		const body = screen.getByLabelText('Notebook entry') as HTMLTextAreaElement;
		await fireEvent.input(title, { target: { value: '   ' } });
		await fireEvent.input(body, { target: { value: 'too short' } });
		await fireEvent.click(screen.getByRole('button', { name: 'Save entry' }));

		expect(screen.getByText('Give the entry a title.')).toBeTruthy();
		expect(screen.getByText('Write at least 20 characters before saving.')).toBeTruthy();
		expect(title.getAttribute('aria-invalid')).toBe('true');
		expect(document.activeElement).toBe(title);

		await fireEvent.input(title, { target: { value: 'Evening harbour note' } });
		await fireEvent.input(body, {
			target: { value: 'A longer entry about the lamp, the boats, and the gulls on the rail.' }
		});
		await fireEvent.click(screen.getByRole('button', { name: 'Save entry' }));

		expect(
			screen.getByText('Saved on this page only. Nothing is stored or sent anywhere.')
		).toBeTruthy();
		expect(allStoredValues()).not.toContain('Evening harbour note');
		expect(fetchFn).not.toHaveBeenCalled();

		await fireEvent.click(screen.getByRole('button', { name: 'Preview entry' }));
		expect(screen.getByText('Evening harbour note')).toBeTruthy();
	});

	it('confirms reset, and keeps the theme picker bound to the shell', async () => {
		const onThemeChange = vi.fn();
		const { container } = render(FormsRoute, {
			props: { themeValue: 'system', onThemeChange }
		});
		const page = within(container);

		const title = screen.getByLabelText('Title') as HTMLInputElement;
		await fireEvent.input(title, { target: { value: 'Edited in the form' } });

		await fireEvent.click(page.getByRole('button', { name: 'Reset entry' }));
		const dialog = await screen.findByRole('alertdialog');
		expect(within(dialog).getByRole('heading', { name: 'Reset this entry?' })).toBeTruthy();
		await fireEvent.click(within(dialog).getByRole('button', { name: 'Keep editing' }));
		expect(title.value).toBe('Edited in the form');

		await fireEvent.click(page.getByRole('button', { name: 'Reset entry' }));
		const again = await screen.findByRole('alertdialog');
		await fireEvent.click(within(again).getByRole('button', { name: 'Reset entry' }));
		expect(title.value).toBe('Harbour light at dusk');

		await fireEvent.input(title, { target: { value: 'Kept across themes' } });
		await fireEvent.click(screen.getByRole('button', { name: /Appearance:/ }));
		await fireEvent.input(screen.getByLabelText('Search themes'), {
			target: { value: 'cobalt' }
		});
		await fireEvent.click(await screen.findByText('Midnight Cobalt'));
		// Staged only until Apply theme commits the one preference.
		expect(onThemeChange).not.toHaveBeenCalled();
		await fireEvent.click(screen.getByRole('button', { name: 'Apply theme' }));
		expect(onThemeChange).toHaveBeenCalledWith('midnight-cobalt');
		expect(title.value).toBe('Kept across themes');
	});

	it('has no axe violations', async () => {
		const { container } = render(FormsRoute);
		expect((await axe(container)).violations).toEqual([]);
	});
});

describe('lists component page', () => {
	beforeEach(() => {
		localStorage.clear();
	});
	afterEach(() => {
		cleanup();
		localStorage.clear();
		vi.restoreAllMocks();
		vi.unstubAllGlobals();
	});

	it('filters by search and tab, sorts by column, and shows status text', async () => {
		render(ListsRoute);
		expect(screen.getByRole('heading', { name: 'Lists & dialogs', level: 1 })).toBeTruthy();
		expect(screen.getByText('8 entries shown')).toBeTruthy();
		await fireEvent.input(screen.getByLabelText('Search entries'), {
			target: { value: 'harbour' }
		});
		expect(screen.getByText('2 entries shown')).toBeTruthy();
		await fireEvent.input(screen.getByLabelText('Search entries'), { target: { value: '' } });

		await fireEvent.click(screen.getByRole('button', { name: 'Sort by title' }));
		const firstView = screen.getAllByRole('button', { name: /^View / })[0];
		expect(firstView.getAttribute('aria-label')).toBe('View Ferry queue notes');

		await fireEvent.click(screen.getByRole('tab', { name: 'Drafts' }));
		expect(screen.getByRole('tab', { name: 'Drafts' }).getAttribute('aria-selected')).toBe('true');
		expect(screen.getByText('3 entries shown')).toBeTruthy();
		expect(screen.queryByRole('button', { name: 'View Ferry queue notes' })).toBeNull();
		expect(screen.getByRole('button', { name: 'View Market morning' })).toBeTruthy();
	});

	it('opens a detail sheet and changes filing status from the row menu', async () => {
		render(ListsRoute);
		await fireEvent.click(screen.getByRole('button', { name: 'View Orchard path after rain' }));

		const sheet = document.querySelector('[data-vael-part="component-entry-sheet"]');
		expect(sheet).toBeTruthy();
		const scoped = within(sheet as HTMLElement);
		expect(scoped.getByText(/Fallen apples along the fence line/)).toBeTruthy();
		expect(scoped.getByText('Ready to file')).toBeTruthy();
		await fireEvent.click(scoped.getByRole('button', { name: 'Move back to draft' }));
		expect(scoped.getByText('Draft', { selector: 'dd' })).toBeTruthy();
		await fireEvent.click(scoped.getByRole('button', { name: 'Close' }));
		await vi.waitFor(() => {
			expect(document.querySelector('[data-vael-part="component-entry-sheet"]')).toBeNull();
		});

		await fireEvent.click(screen.getByRole('button', { name: 'Actions for Market morning' }));
		await fireEvent.click(await screen.findByRole('menuitem', { name: 'Mark ready to file' }));
		expect(await screen.findByText('Entry marked ready to file.')).toBeTruthy();
		const row = screen.getByRole('button', { name: 'View Market morning' }).closest('tr');
		expect(row?.textContent).toContain('Ready to file');
	});

	it('deletes behind confirmation, shows the empty state, and resets', async () => {
		render(ListsRoute);

		await fireEvent.click(screen.getByRole('button', { name: 'Actions for Ferry queue notes' }));
		await fireEvent.click(await screen.findByRole('menuitem', { name: 'Delete entry' }));
		const dialog = await screen.findByRole('alertdialog');
		expect(within(dialog).getByRole('heading', { name: 'Delete this entry?' })).toBeTruthy();
		await fireEvent.click(within(dialog).getByRole('button', { name: 'Keep entry' }));
		expect(screen.getByRole('button', { name: 'View Ferry queue notes' })).toBeTruthy();

		await fireEvent.click(screen.getByRole('button', { name: 'Actions for Ferry queue notes' }));
		await fireEvent.click(await screen.findByRole('menuitem', { name: 'Delete entry' }));
		const again = await screen.findByRole('alertdialog');
		await fireEvent.click(within(again).getByRole('button', { name: 'Delete entry' }));
		expect(screen.queryByRole('button', { name: 'View Ferry queue notes' })).toBeNull();
		expect(screen.getByText('Entry removed from this index.')).toBeTruthy();

		await fireEvent.input(screen.getByLabelText('Search entries'), {
			target: { value: 'zzzznope' }
		});
		expect(screen.getByText('No entries match')).toBeTruthy();
		const empty = document.querySelector('[data-vael-part="component-empty"]');
		await fireEvent.click(
			within(empty as HTMLElement).getByRole('button', { name: 'Reset index' })
		);
		const resetDialog = await vi.waitFor(() => {
			const element = document.querySelector('[data-vael-part="component-reset-dialog"]');
			if (element === null) throw new Error('reset dialog has not opened');
			return element as HTMLElement;
		});
		expect(within(resetDialog).getByRole('heading', { name: 'Reset the index?' })).toBeTruthy();
		await fireEvent.click(within(resetDialog).getByRole('button', { name: 'Reset entries' }));
		expect(screen.getByRole('button', { name: 'View Ferry queue notes' })).toBeTruthy();
		expect(screen.getByText('Index reset to the sample entries.')).toBeTruthy();
	});

	it('keeps an edited entry across theme changes and makes no requests', async () => {
		const fetchFn = vi.fn(async () => {
			throw new Error('component pages must not fetch');
		});
		vi.stubGlobal('fetch', fetchFn);
		const onThemeChange = vi.fn();
		render(ListsRoute, { props: { themeValue: 'system', onThemeChange } });

		await fireEvent.click(screen.getByRole('button', { name: 'Actions for Market morning' }));
		await fireEvent.click(await screen.findByRole('menuitem', { name: 'Mark ready to file' }));
		expect(await screen.findByText('Entry marked ready to file.')).toBeTruthy();

		await fireEvent.click(screen.getByRole('button', { name: /Appearance:/ }));
		await fireEvent.input(screen.getByLabelText('Search themes'), {
			target: { value: 'cobalt' }
		});
		await fireEvent.click(await screen.findByText('Midnight Cobalt'));
		// Staged only until Apply theme commits the one preference.
		expect(onThemeChange).not.toHaveBeenCalled();
		await fireEvent.click(screen.getByRole('button', { name: 'Apply theme' }));
		expect(onThemeChange).toHaveBeenCalledWith('midnight-cobalt');
		const row = screen.getByRole('button', { name: 'View Market morning' }).closest('tr');
		expect(row?.textContent).toContain('Ready to file');
		expect(fetchFn).not.toHaveBeenCalled();
	});

	it('clears stale filing feedback when the filter changes', async () => {
		render(ListsRoute);
		await fireEvent.click(screen.getByRole('button', { name: 'Actions for Market morning' }));
		// One-line menu labels: the content is wide enough for the longest item.
		const menu = await screen.findByRole('menu');
		expect(menu.className).toContain('w-56');
		await fireEvent.click(within(menu).getByRole('menuitem', { name: 'Mark ready to file' }));
		expect(await screen.findByText('Entry marked ready to file.')).toBeTruthy();

		// Typing a new search clears the now-stale feedback.
		await fireEvent.input(screen.getByLabelText('Search entries'), {
			target: { value: 'harbour' }
		});
		expect(screen.queryByText('Entry marked ready to file.')).toBeNull();

		// Switching status tab also clears it.
		await fireEvent.input(screen.getByLabelText('Search entries'), { target: { value: '' } });
		await fireEvent.click(screen.getByRole('button', { name: 'Actions for Market morning' }));
		await fireEvent.click(await screen.findByRole('menuitem', { name: 'Move back to draft' }));
		expect(await screen.findByText('Entry moved back to draft.')).toBeTruthy();
		await fireEvent.click(screen.getByRole('tab', { name: 'Drafts' }));
		expect(screen.queryByText('Entry moved back to draft.')).toBeNull();
	});

	it('deletes from the detail sheet, behind the same confirmation', async () => {
		render(ListsRoute);
		await fireEvent.click(screen.getByRole('button', { name: 'View Market morning' }));
		const sheet = document.querySelector('[data-vael-part="component-entry-sheet"]');
		expect(sheet).toBeTruthy();
		await fireEvent.click(
			within(sheet as HTMLElement).getByRole('button', { name: 'Delete entry' })
		);
		const dialog = await screen.findByRole('alertdialog');
		expect(within(dialog).getByRole('heading', { name: 'Delete this entry?' })).toBeTruthy();
		await fireEvent.click(within(dialog).getByRole('button', { name: 'Delete entry' }));
		expect(screen.queryByRole('button', { name: 'View Market morning' })).toBeNull();
		expect(screen.getByText('Entry removed from this index.')).toBeTruthy();
		await vi.waitFor(() => {
			expect(document.querySelector('[data-vael-part="component-entry-sheet"]')).toBeNull();
		});
	});

	it('has no axe violations', async () => {
		const { container } = render(ListsRoute);
		expect((await axe(container)).violations).toEqual([]);
	});
});

describe('persistent component page navigation', () => {
	afterEach(() => {
		cleanup();
		localStorage.clear();
		vi.restoreAllMocks();
		vi.unstubAllGlobals();
	});

	function expectNav(pathname: string, currentName: string): void {
		render(ComponentsNav, { props: { pathname } });
		// Exactly one "Component pages" landmark: the layout owns the
		// nav, routes never render a second one.
		const navs = screen.getAllByRole('navigation', { name: 'Component pages' });
		expect(navs).toHaveLength(1);
		expect(navs[0]?.getAttribute('data-vael-part')).toBe('components-nav');
		// Same eleven links, same order, same hrefs on every page.
		const links = within(navs[0] as HTMLElement).getAllByRole('link');
		expect(links.map((link) => link.getAttribute('href'))).toEqual(
			COMPONENT_PAGES.map((entry) => entry.href)
		);
		for (const entry of COMPONENT_PAGES) {
			const link = screen.getByRole('link', { name: entry.label });
			expect(link.getAttribute('aria-current')).toBe(entry.label === currentName ? 'page' : null);
		}
		// The narrow-width picker is a fixed-width trigger naming the
		// current page, so its box cannot depend on the active label.
		const trigger = screen.getByRole('button', {
			name: `Component pages, current page: ${currentName}`
		});
		expect(trigger.className).toContain('w-56');
		expect(trigger.className).toContain('h-11');
		// Inline/picker switch keys on the nav's own container width,
		// not the viewport, so a narrowed content column (rail or
		// inspector open) falls back to the picker instead of overflowing.
		expect(navs[0]?.className).toContain('@container');
		expect(
			within(navs[0] as HTMLElement).getByRole('link', { name: 'Data grid' }).parentElement
				?.className
		).toContain('@min-[930px]:flex');
		expect(
			within(navs[0] as HTMLElement)
				.getByRole('link', { name: 'Data grid' })
				.getAttribute('href')
		).toBe('/components/data-grid');
	}

	it('resolves each pathname, trailing slash included, to its page', () => {
		for (const entry of COMPONENT_PAGES) {
			expect(componentPageForPath(entry.href)?.href).toBe(entry.href);
		}
		expect(componentPageForPath('/components/')?.id).toBe('index');
		expect(componentPageForPath('/componentsdata')).toBeUndefined();
	});

	it.each(COMPONENT_PAGES.map((entry) => [entry.href, entry.label] as const))(
		'marks %s current with all eleven links in order',
		(href, label) => {
			expectNav(href, label);
		}
	);

	it('opens the picker menu with the same links and current page', async () => {
		render(ComponentsNav, { props: { pathname: '/components/calendar' } });
		await fireEvent.click(
			screen.getByRole('button', { name: 'Component pages, current page: Calendar' })
		);
		const menu = await screen.findByRole('menu');
		const scoped = within(menu);
		for (const entry of COMPONENT_PAGES) {
			const item = scoped.getByRole('menuitem', { name: entry.label });
			expect(item.getAttribute('href')).toBe(entry.href);
			expect(item.getAttribute('aria-current')).toBe(entry.label === 'Calendar' ? 'page' : null);
		}
	});

	it('has no axe violations', async () => {
		const { container } = render(ComponentsNav, { props: { pathname: '/components/forms' } });
		expect((await axe(container)).violations).toEqual([]);
	});

	it('routes render no component-pages nav of their own', () => {
		// The nav lives in the components layout; a route rendered on
		// its own keeps only its heading, theme picker, and actions.
		render(FormsRoute);
		expect(screen.queryByRole('navigation', { name: 'Component pages' })).toBeNull();
		expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
		expect(screen.getByRole('button', { name: /Appearance:/ })).toBeTruthy();
		cleanup();
		render(CalendarRoute);
		expect(screen.queryByRole('navigation', { name: 'Component pages' })).toBeNull();
		expect(screen.getByRole('button', { name: 'Add event' })).toBeTruthy();
		expect(screen.getByText(/Local sample events only/)).toBeTruthy();
		cleanup();
		render(AiElementsRoute);
		expect(screen.queryByRole('navigation', { name: 'Component pages' })).toBeNull();
		expect(screen.getByText('Local demo · no model connected')).toBeTruthy();
	});
});
