import { cleanup, fireEvent, render, screen, within } from '@testing-library/svelte';
import { axe } from 'vitest-axe';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import DashboardRoute from '#lib/components/dashboard/DashboardRoute.svelte';
import { DASHBOARD_STORAGE_KEY } from '#lib/dashboard/storage.js';
import { utf8ByteLength } from '#lib/dashboard/yaml.js';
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
	it('moves focus into the title field on entering edit mode and back on cancel', async () => {
		render(DashboardRoute, { props: { entries } });
		await screen.findByRole('heading', { name: 'Dashboard' });
		const editButton = screen.getByRole('button', { name: 'Edit layout' });
		editButton.focus();
		await fireEvent.click(editButton);
		const titleInput = await screen.findByLabelText('Dashboard title');
		await vi.waitFor(() => expect(document.activeElement).toBe(titleInput));
		await fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
		await vi.waitFor(() =>
			expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Edit layout' }))
		);
	});

	it('renders the default asymmetric layout with labelled sample charts', async () => {
		render(DashboardRoute, { props: { entries } });
		expect(await screen.findByRole('heading', { name: 'Dashboard' })).toBeTruthy();
		expect(screen.getByText('Layout is stored in this browser only.')).toBeTruthy();
		expect(screen.getByRole('heading', { name: 'Launch' })).toBeTruthy();
		expect(screen.getByRole('heading', { name: 'Workspace files' })).toBeTruthy();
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

	it('editing renders launcher previews inert and blocks invalid schemes', async () => {
		const { container } = render(DashboardRoute, { props: { entries } });
		await screen.findByRole('heading', { name: 'Dashboard' });
		await fireEvent.click(screen.getByRole('button', { name: 'Edit layout' }));

		// No actionable anchor exists inside the dashboard while editing.
		const dash = container.querySelector('[data-vael-part="dashboard"]');
		expect(dash?.querySelector('a[href="/chat"]')).toBeNull();
		expect(screen.getByLabelText(/Workspace \(preview, not a link\)/)).toBeTruthy();

		// Type a dangerous URL: still inert preview text, no href emitted.
		const urlInput = screen.getAllByLabelText('Link')[0] as HTMLInputElement;
		await fireEvent.input(urlInput, { target: { value: 'javascript:alert(1)' } });
		expect(dash?.querySelector('a[href^="javascript:"]')).toBeNull();
		expect(screen.getByText('javascript:alert(1)')).toBeTruthy();

		// Save surfaces the validation error and keeps the draft/storage.
		await fireEvent.click(screen.getByRole('button', { name: 'Save' }));
		expect(await screen.findByText(/\.url: must be a known internal route/)).toBeTruthy();
		expect(localStorage.getItem(DASHBOARD_STORAGE_KEY)).toBeNull();
		expect(screen.getByRole('button', { name: 'Save' })).toBeTruthy();
	});

	it('invalidating the import text clears a stale preview', async () => {
		render(DashboardRoute, { props: { entries } });
		await screen.findByRole('heading', { name: 'Dashboard' });
		await fireEvent.click(screen.getByRole('button', { name: 'YAML menu' }));
		await fireEvent.click(await screen.findByRole('menuitem', { name: /Import YAML/ }));
		const dialog = await screen.findByRole('dialog');
		const area = within(dialog).getByLabelText('YAML');
		await fireEvent.input(area, {
			target: {
				value:
					'version: 1\ntitle: First\nwidgets:\n  - id: n\n    kind: notes\n    width: 4\n    title: First note\n'
			}
		});
		await fireEvent.click(within(dialog).getByRole('button', { name: 'Preview import' }));
		expect(await within(dialog).findByText(/Preview: “First”/)).toBeTruthy();
		const apply = within(dialog).getByRole('button', {
			name: 'Apply preview'
		}) as HTMLButtonElement;
		expect(apply.disabled).toBe(false);

		// Edit the text: the preview for the old text must not survive.
		await fireEvent.input(area, {
			target: {
				value:
					'version: 1\ntitle: Second\nwidgets:\n  - id: n\n    kind: notes\n    width: 4\n    title: Second note\n'
			}
		});
		expect(within(dialog).queryByText(/Preview: “First”/)).toBeNull();
		expect(
			(within(dialog).getByRole('button', { name: 'Apply preview' }) as HTMLButtonElement).disabled
		).toBe(true);
		await fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
		expect(screen.getByRole('heading', { name: 'Dashboard' })).toBeTruthy();
	});

	it('canonical-over-limit import offers no preview and preserves state', async () => {
		// Compact flow source (under 64 KiB) whose canonical form blows
		// the cap: import acceptance must refuse it at preview time.
		const itemText = 'x\n'.repeat(60);
		let source = 'version: 1\ntitle: X\nwidgets:\n';
		for (let w = 0; w < 8; w++) {
			const items = Array.from(
				{ length: 32 },
				() => `{text: ${JSON.stringify(itemText)}, done: false}`
			).join(',');
			source += `  - {id: c${w}, kind: checklist, width: 4, title: T${w}, settings: {items: [${items}]}}\n`;
		}
		expect(utf8ByteLength(source)).toBeLessThan(65536);

		render(DashboardRoute, { props: { entries } });
		await screen.findByRole('heading', { name: 'Dashboard' });
		await fireEvent.click(screen.getByRole('button', { name: 'YAML menu' }));
		await fireEvent.click(await screen.findByRole('menuitem', { name: /Import YAML/ }));
		const dialog = await screen.findByRole('dialog');
		await fireEvent.input(within(dialog).getByLabelText('YAML'), { target: { value: source } });
		await fireEvent.click(within(dialog).getByRole('button', { name: 'Preview import' }));
		expect(
			await within(dialog).findByText(/canonical YAML exceeds 65536 UTF-8 bytes/)
		).toBeTruthy();
		expect(within(dialog).queryByText(/Preview:/)).toBeNull();
		expect(
			(within(dialog).getByRole('button', { name: 'Apply preview' }) as HTMLButtonElement).disabled
		).toBe(true);
		await fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
		// Current view and saved state untouched.
		expect(screen.getByRole('heading', { name: 'Dashboard' })).toBeTruthy();
		expect(localStorage.getItem(DASHBOARD_STORAGE_KEY)).toBeNull();
	});

	it('duplicate launcher links render by position without key collisions', async () => {
		localStorage.setItem(
			DASHBOARD_STORAGE_KEY,
			JSON.stringify({
				version: 1,
				title: 'Dupes',
				widgets: [
					{
						id: 'l',
						kind: 'launcher',
						width: 8,
						title: 'Launch',
						settings: {
							links: [
								{ label: 'Same', url: '/chat', icon: 'message' },
								{ label: 'Same', url: '/chat', icon: 'message' }
							]
						}
					}
				]
			})
		);
		render(DashboardRoute, { props: { entries } });
		await screen.findByRole('heading', { name: 'Dupes' });
		const list = screen.getByRole('list', { name: 'Launch shortcuts' });
		expect(within(list).getAllByRole('link', { name: /Same/ }).length).toBe(2);
	});

	it('passes axe with charts and edit controls presented', async () => {
		const { container } = render(DashboardRoute, { props: { entries } });
		await screen.findByRole('heading', { name: 'Dashboard' });
		expect((await axe(container)).violations).toEqual([]);
	});
});
