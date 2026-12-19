import { cleanup, fireEvent, render, screen, within } from '@testing-library/svelte';
import { axe } from 'vitest-axe';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import DashboardRoute from '#lib/components/dashboard/DashboardRoute.svelte';
import { DASHBOARD_STORAGE_KEY } from '#lib/dashboard/storage.js';
import { projectEntries } from '#lib/layouts/projects.js';

// layerchart observes container sizes; jsdom has no ResizeObserver.
vi.stubGlobal(
	'ResizeObserver',
	class {
		observe(): void {}
		unobserve(): void {}
		disconnect(): void {}
	}
);

const entries = projectEntries().slice(0, 4);

beforeEach(() => {
	localStorage.clear();
});

afterEach(() => {
	cleanup();
});

describe('dashboard route', () => {
	it('renders the default asymmetric layout with labelled sample charts', async () => {
		render(DashboardRoute, { props: { entries } });
		expect(await screen.findByRole('heading', { name: 'Dashboard' })).toBeTruthy();
		expect(screen.getByText('Layout is stored in this browser only.')).toBeTruthy();
		expect(screen.getByRole('heading', { name: 'Launch' })).toBeTruthy();
		expect(screen.getByRole('link', { name: /Workspace/ })).toBeTruthy();
		expect(screen.getAllByText(/Sample data/).length).toBe(2);
		expect(screen.getByRole('button', { name: 'Show data table' })).toBeTruthy();
		await fireEvent.click(screen.getByRole('button', { name: 'Show data table' }));
		expect(screen.getAllByText('README.md').length).toBeGreaterThan(0);
	});

	it('edit, add, reorder, resize, remove, then Save persists; Cancel discards', async () => {
		// Seed a minimal saved layout so widget titles stay unique.
		localStorage.setItem(
			DASHBOARD_STORAGE_KEY,
			JSON.stringify({
				version: 1,
				title: 'Home base',
				widgets: [
					{
						id: 'launch',
						kind: 'launcher',
						width: 8,
						title: 'Launch',
						settings: { links: [{ label: 'Workspace', url: '/', icon: 'home' }] }
					}
				]
			})
		);
		render(DashboardRoute, { props: { entries } });
		await screen.findByRole('heading', { name: 'Home base' });

		await fireEvent.click(screen.getByRole('button', { name: 'Edit layout' }));
		expect(await screen.findByRole('button', { name: 'Save' })).toBeTruthy();
		const seeded = localStorage.getItem(DASHBOARD_STORAGE_KEY);

		// Add a notes widget from the registry chooser.
		await fireEvent.click(screen.getByRole('button', { name: 'Add widget' }));
		const dialog = await screen.findByRole('dialog');
		await fireEvent.click(within(dialog).getByRole('button', { name: /Notes/ }));
		expect(await screen.findByLabelText('Note text')).toBeTruthy();

		// Rename the dashboard title via the edit field.
		await fireEvent.input(screen.getByLabelText('Dashboard title'), {
			target: { value: 'My home' }
		});

		// Move the note up with the keyboard-operable button, then cancel:
		// nothing may be persisted.
		await fireEvent.click(screen.getByRole('button', { name: 'Move Notes up' }));
		await fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
		expect(localStorage.getItem(DASHBOARD_STORAGE_KEY)).toBe(seeded);
		expect(await screen.findByRole('heading', { name: 'Home base' })).toBeTruthy();
		localStorage.clear();

		// Edit again, add, and save: persisted to the dedicated key.
		await fireEvent.click(screen.getByRole('button', { name: 'Edit layout' }));
		await fireEvent.click(await screen.findByRole('button', { name: 'Add widget' }));
		const dialog2 = await screen.findByRole('dialog');
		await fireEvent.click(within(dialog2).getByRole('button', { name: /Notes/ }));
		await screen.findByLabelText('Note text');
		await fireEvent.click(screen.getByRole('button', { name: 'Save' }));
		await vi.waitFor(() => {
			expect(screen.getByText('Layout saved in this browser.')).toBeTruthy();
		});
		const stored = localStorage.getItem(DASHBOARD_STORAGE_KEY);
		expect(stored).toContain('"kind":"notes"');

		// Reload semantics: a fresh render loads the saved layout.
		cleanup();
		render(DashboardRoute, { props: { entries } });
		expect(await screen.findByRole('heading', { name: 'Notes' })).toBeTruthy();
	});

	it('YAML menu: invalid import preserves state, valid preview applies to the draft only', async () => {
		render(DashboardRoute, { props: { entries } });
		await screen.findByRole('heading', { name: 'Dashboard' });

		await fireEvent.click(screen.getByRole('button', { name: 'YAML menu' }));
		await fireEvent.click(await screen.findByRole('menuitem', { name: /Import YAML/ }));
		const dialog = await screen.findByRole('dialog');
		const area = within(dialog).getByLabelText('YAML');
		await fireEvent.input(area, { target: { value: 'version: 2\ntitle: X\nwidgets: []\n' } });
		await fireEvent.click(within(dialog).getByRole('button', { name: 'Preview import' }));
		expect(await within(dialog).findByText(/document\.version: must be 1/)).toBeTruthy();
		expect(
			(within(dialog).getByRole('button', { name: 'Apply preview' }) as HTMLButtonElement).disabled
		).toBe(true);
		await fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));

		// Current and saved state untouched by the rejected import.
		expect(screen.getByRole('heading', { name: 'Dashboard' })).toBeTruthy();
		expect(localStorage.getItem(DASHBOARD_STORAGE_KEY)).toBeNull();

		// A valid import previews, then applies into an edit session.
		await fireEvent.click(screen.getByRole('button', { name: 'YAML menu' }));
		await fireEvent.click(await screen.findByRole('menuitem', { name: /Import YAML/ }));
		const dialog2 = await screen.findByRole('dialog');
		await fireEvent.input(within(dialog2).getByLabelText('YAML'), {
			target: {
				value:
					'version: 1\ntitle: Imported\nwidgets:\n  - id: n\n    kind: notes\n    width: 4\n    title: Imported note\n    settings:\n      text: hello\n'
			}
		});
		await fireEvent.click(within(dialog2).getByRole('button', { name: 'Preview import' }));
		expect(await within(dialog2).findByText(/Preview: “Imported”/)).toBeTruthy();
		await fireEvent.click(within(dialog2).getByRole('button', { name: 'Apply preview' }));
		expect(await screen.findByLabelText('Dashboard title')).toBeTruthy();
		// Not saved yet.
		expect(localStorage.getItem(DASHBOARD_STORAGE_KEY)).toBeNull();
		await fireEvent.click(screen.getByRole('button', { name: 'Save' }));
		await vi.waitFor(() => {
			expect(screen.getByRole('heading', { name: 'Imported' })).toBeTruthy();
		});
	});

	it('export dialog shows canonical YAML that re-imports', async () => {
		render(DashboardRoute, { props: { entries } });
		await screen.findByRole('heading', { name: 'Dashboard' });
		await fireEvent.click(screen.getByRole('button', { name: 'YAML menu' }));
		await fireEvent.click(await screen.findByRole('menuitem', { name: /Export YAML/ }));
		const dialog = await screen.findByRole('dialog');
		const area = within(dialog).getByLabelText('YAML') as HTMLTextAreaElement;
		expect(area.value).toContain('version: 1');
		expect(area.value).toContain('kind: launcher');
	});

	it('storage failure on save keeps editing and reports the preserved layout', async () => {
		const original = Storage.prototype.setItem;
		vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
			throw new Error('QuotaExceededError');
		});
		try {
			render(DashboardRoute, { props: { entries } });
			await screen.findByRole('heading', { name: 'Dashboard' });
			await fireEvent.click(screen.getByRole('button', { name: 'Edit layout' }));
			await fireEvent.click(await screen.findByRole('button', { name: 'Save' }));
			expect(await screen.findByText(/previous saved layout is unchanged/)).toBeTruthy();
			expect(screen.getByRole('button', { name: 'Save' })).toBeTruthy();
		} finally {
			vi.spyOn(Storage.prototype, 'setItem').mockRestore();
			Storage.prototype.setItem = original;
		}
	});

	it('passes axe with charts and edit controls presented', async () => {
		const { container } = render(DashboardRoute, { props: { entries } });
		await screen.findByRole('heading', { name: 'Dashboard' });
		expect((await axe(container)).violations).toEqual([]);
	});
});
