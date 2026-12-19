import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import DashboardShortcutsHarness from './dashboard-shortcuts-harness.svelte';
import { DASHBOARD_STORAGE_KEY } from '#lib/dashboard/storage.js';
import { projectEntries } from '#lib/layouts/projects.js';

const entries = projectEntries().slice(0, 3);

vi.stubGlobal(
	'ResizeObserver',
	class {
		observe(): void {}
		unobserve(): void {}
		disconnect(): void {}
	}
);

beforeEach(() => {
	localStorage.clear();
});

afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
});

describe('dashboard save shortcut through shell routing (isolated harness)', () => {
	it('Ctrl+S from a widget editor saves once via the scope/action contract', async () => {
		const setSpy = vi.spyOn(Storage.prototype, 'setItem');
		render(DashboardShortcutsHarness, { props: { entries } });
		await screen.findByRole('heading', { name: 'Dashboard' });

		await fireEvent.click(screen.getByRole('button', { name: 'Edit layout' }));
		const titleInput = (await screen.findByLabelText('Dashboard title')) as HTMLInputElement;
		await fireEvent.input(titleInput, { target: { value: 'Routed save' } });
		titleInput.focus();

		await fireEvent.keyDown(titleInput, { key: 's', ctrlKey: true });
		expect(await screen.findByText('Layout saved in this browser.')).toBeTruthy();
		expect(screen.getByRole('heading', { name: 'Routed save' })).toBeTruthy();
		// Exactly one dashboard write: no double-save through a second handler.
		const dashboardWrites = setSpy.mock.calls.filter(([k]) => k === DASHBOARD_STORAGE_KEY);
		expect(dashboardWrites.length).toBe(1);
	});

	it('key repeats and IME composition never save', async () => {
		render(DashboardShortcutsHarness, { props: { entries } });
		await screen.findByRole('heading', { name: 'Dashboard' });
		await fireEvent.click(screen.getByRole('button', { name: 'Edit layout' }));
		const titleInput = (await screen.findByLabelText('Dashboard title')) as HTMLInputElement;
		await fireEvent.input(titleInput, { target: { value: 'Held chord' } });
		titleInput.focus();

		await fireEvent.keyDown(titleInput, { key: 's', ctrlKey: true, repeat: true });
		await fireEvent.keyDown(titleInput, { key: 's', ctrlKey: true, isComposing: true });
		expect(screen.queryByText('Layout saved in this browser.')).toBeNull();
		expect(localStorage.getItem(DASHBOARD_STORAGE_KEY)).toBeNull();
		// Still editing after the swallowed/no-op chords.
		expect(screen.getByLabelText('Dashboard title')).toBeTruthy();
	});

	it('outside edit mode the chord does not save or fall through', async () => {
		const setSpy = vi.spyOn(Storage.prototype, 'setItem');
		render(DashboardShortcutsHarness, { props: { entries } });
		await screen.findByRole('heading', { name: 'Dashboard' });
		const edit = screen.getByRole('button', { name: 'Edit layout' });
		edit.focus();
		await fireEvent.keyDown(edit, { key: 's', ctrlKey: true });
		const dashboardWrites = setSpy.mock.calls.filter(([k]) => k === DASHBOARD_STORAGE_KEY);
		expect(dashboardWrites.length).toBe(0);
		expect(localStorage.getItem(DASHBOARD_STORAGE_KEY)).toBeNull();
	});
});
