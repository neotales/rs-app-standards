import { cleanup, fireEvent, render, screen, within } from '@testing-library/svelte';
import { axe } from 'vitest-axe';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Page from '../src/routes/+page.svelte';

const SAVED_KEY = 'app-standards:sample-workspace:saved-files:v1';

function editor(): HTMLTextAreaElement {
	return screen.getByLabelText(/Editing /) as HTMLTextAreaElement;
}

describe('sample workspace page', () => {
	beforeEach(() => {
		// jsdom cannot measure layout for the rich editors; pin the
		// textarea engine, which serves the same handle contract.
		localStorage.setItem('app-standards:sample-workspace:editor-engine:v1', 'textarea');
	});

	afterEach(() => {
		cleanup();
		localStorage.clear();
		vi.restoreAllMocks();
	});

	it('opens the bundled README in the editor', () => {
		render(Page);
		expect(editor().getAttribute('aria-label')).toBe('Editing README.md');
		expect(editor().value).toContain('# fieldnotes');
		expect(
			screen.getByText(
				'Editor saves stay in this browser. Chat goes to the local server — files are not shared.'
			)
		).toBeTruthy();
	});

	it('has no axe violations', async () => {
		const { container } = render(Page);
		const results = await axe(container);
		expect(results.violations).toEqual([]);
	});

	it('switches files and keeps per-file drafts', async () => {
		render(Page);
		await fireEvent.click(screen.getByRole('button', { name: 'src/lib/search.ts' }));
		expect(editor().getAttribute('aria-label')).toBe('Editing src/lib/search.ts');

		await fireEvent.input(editor(), { target: { value: '// edited draft\n' } });
		expect(screen.getAllByText('Unsaved').length).toBeGreaterThan(0);

		await fireEvent.click(screen.getByRole('button', { name: 'README.md' }));
		await fireEvent.click(screen.getByRole('button', { name: /src\/lib\/search\.ts/ }));
		expect(editor().value).toBe('// edited draft\n');
	});

	it('saves edits to browser storage and clears the dirty state', async () => {
		render(Page);
		await fireEvent.input(editor(), { target: { value: 'saved text\n' } });
		await fireEvent.click(screen.getByRole('button', { name: 'Save' }));

		const saved = JSON.parse(localStorage.getItem(SAVED_KEY) ?? '{}') as Record<string, string>;
		expect(saved['README.md']).toBe('saved text\n');
		expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true);
	});

	it('saves with Ctrl+S', async () => {
		render(Page);
		await fireEvent.input(editor(), { target: { value: 'shortcut save\n' } });
		await fireEvent.keyDown(window, { key: 's', ctrlKey: true });

		const saved = JSON.parse(localStorage.getItem(SAVED_KEY) ?? '{}') as Record<string, string>;
		expect(saved['README.md']).toBe('shortcut save\n');
	});

	it('surfaces storage failures and keeps the draft', async () => {
		vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
			throw new Error('quota exceeded');
		});
		render(Page);
		await fireEvent.input(editor(), { target: { value: 'unsavable\n' } });
		await fireEvent.click(screen.getByRole('button', { name: 'Save' }));

		expect(screen.getByRole('alert').textContent).toMatch(/Could not save README\.md/);
		expect(editor().value).toBe('unsavable\n');
	});

	it('searches literally and jumps to the match', async () => {
		render(Page);
		await fireEvent.click(screen.getByRole('tab', { name: 'Search' }));
		await fireEvent.input(screen.getByLabelText('Search workspace files'), {
			target: { value: 'literal' }
		});

		expect(screen.getByText(/matches in/)).toBeTruthy();
		const results = screen.getByRole('list', { name: 'Search results' });
		const first = within(results).getAllByRole('button')[0];
		await fireEvent.click(first);

		expect(editor().getAttribute('aria-label')).toMatch(/Editing /);
		expect(editor().selectionStart).toBeGreaterThan(0);
	});

	it('marks shell regions with stable data-vael-part hooks', async () => {
		const { container } = render(Page);
		const part = (name: string) => container.querySelector(`[data-vael-part="${name}"]`);
		expect(part('shell')).toBeTruthy();
		expect(part('app-header')).toBeTruthy();
		expect(part('navigator')).toBeTruthy();
		expect(part('editor')?.contains(editor())).toBe(true);
		expect(part('status')?.textContent).toContain('Ln 1');
		expect(part('appearance-dialog')).toBeNull();
	});

	it('searches the appearance picker, applies a theme, and keeps the draft', async () => {
		render(Page);
		await fireEvent.input(editor(), { target: { value: 'draft kept across themes\n' } });

		await fireEvent.click(screen.getByRole('button', { name: /Appearance:/ }));
		const dialog = document.querySelector('[data-vael-part="appearance-dialog"]');
		expect(dialog).toBeTruthy();
		expect(screen.getByRole('heading', { name: 'Appearance' })).toBeTruthy();

		await fireEvent.input(screen.getByLabelText('Search themes'), {
			target: { value: 'cobalt' }
		});
		const cobalt = await screen.findByText('Midnight Cobalt');
		expect(screen.queryByText('Shades of Jade')).toBeNull();

		await fireEvent.click(cobalt);
		expect(document.documentElement.getAttribute('data-vael-theme')).toBe('midnight-cobalt');
		expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
		expect(localStorage.getItem('app-standards:sample-workspace:theme-preference:v1')).toBe(
			'midnight-cobalt'
		);
		expect(editor().value).toBe('draft kept across themes\n');
	});

	it('appearance picker has no axe violations when open', async () => {
		render(Page);
		await fireEvent.click(screen.getByRole('button', { name: /Appearance:/ }));
		expect(await screen.findByLabelText('Search themes')).toBeTruthy();
		const results = await axe(document.body);
		expect(results.violations).toEqual([]);
	});

	it('shows the labelled editor picker with the active engine', () => {
		render(Page);
		const picker = screen.getByRole('combobox', { name: /Editor engine:/ });
		expect(picker.textContent).toContain('Plain text');
		expect(screen.getByText('Editor', { selector: 'label' })).toBeTruthy();
	});

	it('asks before discarding unsaved edits on reset', async () => {
		render(Page);
		await fireEvent.input(editor(), { target: { value: 'discard me\n' } });
		await fireEvent.click(screen.getByRole('button', { name: 'Reset' }));

		expect(screen.getByRole('heading', { name: 'Discard unsaved changes?' })).toBeTruthy();
		await fireEvent.click(screen.getByRole('button', { name: 'Discard changes' }));
		expect(editor().value).toContain('# fieldnotes');
	});
});
