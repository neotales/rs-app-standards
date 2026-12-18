import { cleanup, fireEvent, render, screen, within } from '@testing-library/svelte';
import { axe } from 'vitest-axe';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import AiElementsRoute from '#lib/components/ai-elements/AiElementsRoute.svelte';
import CalendarRoute from '#lib/components/component-pages/CalendarRoute.svelte';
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

	it('shows the labelled entry fields, states, and sibling link', async () => {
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

		const listsLink = screen.getByRole('link', { name: 'Lists & dialogs' });
		expect(listsLink.getAttribute('href')).toBe('/components/lists');
		expect(screen.getByRole('link', { name: 'Forms' }).getAttribute('aria-current')).toBe('page');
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
		expect(screen.getByRole('link', { name: 'Forms' }).getAttribute('href')).toBe(
			'/components/forms'
		);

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

describe('component page sibling navigation', () => {
	afterEach(() => {
		cleanup();
		localStorage.clear();
		vi.restoreAllMocks();
		vi.unstubAllGlobals();
	});

	const siblings: Array<{ name: string; href: string }> = [
		{ name: 'Index', href: '/components' },
		{ name: 'Forms', href: '/components/forms' },
		{ name: 'Lists & dialogs', href: '/components/lists' },
		{ name: 'AI elements', href: '/components/ai' },
		{ name: 'Inputs', href: '/components/inputs' },
		{ name: 'Validation', href: '/components/validation' },
		{ name: 'Feedback', href: '/components/feedback' },
		{ name: 'Navigation', href: '/components/navigation' },
		{ name: 'Charts', href: '/components/charts' },
		{ name: 'Calendar', href: '/components/calendar' }
	];

	function expectSiblingNav(currentName: string): void {
		// One page heading only (shared header, no duplicate page header)
		// and the shared theme picker on every component page.
		expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
		expect(screen.getByRole('button', { name: /Appearance:/ })).toBeTruthy();
		for (const sibling of siblings) {
			const link = screen.getByRole('link', { name: sibling.name });
			expect(link.getAttribute('href')).toBe(sibling.href);
			expect(link.getAttribute('aria-current')).toBe(sibling.name === currentName ? 'page' : null);
		}
	}

	it('links Forms to Lists and AI with Forms current', () => {
		render(FormsRoute);
		expectSiblingNav('Forms');
	});

	it('links Lists to Forms and AI with Lists current', () => {
		render(ListsRoute);
		expectSiblingNav('Lists & dialogs');
	});

	it('links AI elements to Forms and Lists with AI current and the local-demo label', () => {
		render(AiElementsRoute);
		expectSiblingNav('AI elements');
		expect(screen.getByText('Local demo · no model connected')).toBeTruthy();
	});

	it('links Calendar with Calendar current, one heading, and the Index return path', () => {
		render(CalendarRoute);
		expectSiblingNav('Calendar');
		expect(screen.getByText(/Local sample events only/)).toBeTruthy();
		expect(screen.getByRole('link', { name: 'Index' }).getAttribute('href')).toBe('/components');
	});
});
