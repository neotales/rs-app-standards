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
		vi.unstubAllGlobals();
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
		expect(part('account-trigger')).toBeTruthy();
		expect(part('skin-frieze')).toBeNull();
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

	it('shows a 44px top-right account trigger with a 32px local avatar', () => {
		render(Page);
		const trigger = screen.getByRole('button', { name: /Account menu for Local user/ });
		expect(trigger.getAttribute('data-vael-part')).toBe('account-trigger');
		const avatar = trigger.querySelector('[data-vael-avatar]');
		expect(avatar).toBeTruthy();
		const image = trigger.querySelector('img');
		expect(image?.getAttribute('width')).toBe('32');
		expect(image?.getAttribute('height')).toBe('32');
		expect(image?.getAttribute('src')).toMatch(/^\/avatars\/[a-z-]+\.svg$/);
	});

	it('edits the profile name and portrait and persists them', async () => {
		localStorage.setItem(
			'app-standards:sample-workspace:personal-settings:v1',
			JSON.stringify({
				version: 1,
				localId: 'local-test-id',
				displayName: 'Local user',
				avatarOverride: null,
				density: 'comfortable',
				motion: 'system'
			})
		);
		render(Page);
		await fireEvent.input(editor(), { target: { value: 'draft kept across profile\n' } });

		await fireEvent.click(screen.getByRole('button', { name: /Account menu for/ }));
		await fireEvent.click(await screen.findByRole('menuitem', { name: /Profile/ }));
		const dialog = document.querySelector('[data-vael-part="profile-dialog"]');
		expect(dialog).toBeTruthy();
		expect(screen.getByRole('heading', { name: 'Profile' })).toBeTruthy();

		await fireEvent.input(screen.getByLabelText('Display name'), {
			target: { value: 'Ada Lovelace' }
		});
		await fireEvent.click(screen.getByRole('button', { name: 'Save name' }));

		await fireEvent.click(screen.getByRole('button', { name: /Account menu for Ada Lovelace/ }));
		await fireEvent.click(await screen.findByRole('menuitem', { name: /Profile/ }));
		await fireEvent.click(screen.getByRole('button', { name: /Use portrait Ember Dragon/ }));

		const stored = JSON.parse(
			localStorage.getItem('app-standards:sample-workspace:personal-settings:v1') ?? '{}'
		) as Record<string, unknown>;
		expect(stored.displayName).toBe('Ada Lovelace');
		expect(stored.avatarOverride).toBe('ember-dragon');
		expect(editor().value).toBe('draft kept across profile\n');

		await fireEvent.click(screen.getByRole('button', { name: 'Reset to assigned portrait' }));
		const afterReset = JSON.parse(
			localStorage.getItem('app-standards:sample-workspace:personal-settings:v1') ?? '{}'
		) as Record<string, unknown>;
		expect(afterReset.avatarOverride).toBeNull();
	});

	it('opens personal settings and applies density without touching drafts', async () => {
		render(Page);
		await fireEvent.input(editor(), { target: { value: 'draft kept across settings\n' } });

		await fireEvent.click(screen.getByRole('button', { name: /Account menu for/ }));
		await fireEvent.click(await screen.findByRole('menuitem', { name: /Personal settings/ }));
		const sheet = document.querySelector('[data-vael-part="personal-settings"]');
		expect(sheet).toBeTruthy();
		expect(screen.getByRole('heading', { name: 'Personal settings' })).toBeTruthy();
		expect(screen.getByText('Appearance', { selector: 'h3' })).toBeTruthy();

		await fireEvent.click(screen.getByRole('radio', { name: 'Compact' }));
		expect(document.documentElement.getAttribute('data-vael-density')).toBe('compact');
		const stored = JSON.parse(
			localStorage.getItem('app-standards:sample-workspace:personal-settings:v1') ?? '{}'
		) as Record<string, unknown>;
		expect(stored.density).toBe('compact');
		expect(editor().value).toBe('draft kept across settings\n');
	});

	it('defaults to the professional skin with no skin art', () => {
		const { container } = render(Page);
		const shell = container.querySelector('[data-vael-part="shell"]');
		expect(shell?.getAttribute('data-vael-skin')).toBe('professional');
		expect(container.querySelector('img[src^="/skins/"]')).toBeNull();
	});

	it('chooses a skin independently of theme, loads only its art, and keeps drafts', async () => {
		const { container, unmount } = render(Page);
		await fireEvent.input(editor(), { target: { value: 'draft kept across skins\n' } });

		await fireEvent.click(screen.getByRole('button', { name: /Account menu for/ }));
		await fireEvent.click(await screen.findByRole('menuitem', { name: /Personal settings/ }));
		await fireEvent.click(await screen.findByRole('radio', { name: 'Winter Yuletide' }));
		await fireEvent.click(screen.getByRole('switch', { name: 'Allow skin motion' }));

		const shell = container.querySelector('[data-vael-part="shell"]');
		expect(shell?.getAttribute('data-vael-skin')).toBe('winter-yuletide');
		expect(document.documentElement.getAttribute('data-vael-skin')).toBe('winter-yuletide');
		expect(document.documentElement.getAttribute('data-vael-skin-motion')).toBe('allowed');
		const frieze = container.querySelector('[data-vael-part="skin-frieze"]');
		expect(frieze?.getAttribute('style')).toContain('/skins/winter-yuletide-frieze.svg');
		const vignettes = container.querySelectorAll('img[src="/skins/winter-yuletide-vignette.svg"]');
		expect(vignettes.length).toBeGreaterThan(0);
		// Only the selected skin's art is in the DOM (and therefore requested).
		expect(container.querySelector('img[src*="halloween"]')).toBeNull();
		expect(container.querySelector('img[src*="storybook"]')).toBeNull();
		expect(editor().value).toBe('draft kept across skins\n');

		const stored = JSON.parse(
			localStorage.getItem('app-standards:sample-workspace:personal-settings:v1') ?? '{}'
		) as Record<string, unknown>;
		expect(stored.skin).toBe('winter-yuletide');
		expect(stored.skinMotionAllowed).toBe(true);

		unmount();
		const again = render(Page);
		expect(
			again.container.querySelector('[data-vael-part="shell"]')?.getAttribute('data-vael-skin')
		).toBe('winter-yuletide');
	});

	it('suppresses skins entirely under a high-contrast theme', () => {
		localStorage.setItem(
			'app-standards:sample-workspace:theme-preference:v1',
			'high-contrast-dark'
		);
		localStorage.setItem(
			'app-standards:sample-workspace:personal-settings:v1',
			JSON.stringify({
				version: 1,
				localId: 'local-test-id',
				displayName: 'Local user',
				avatarOverride: null,
				density: 'comfortable',
				motion: 'system',
				skin: 'halloween',
				skinMotionAllowed: true
			})
		);
		const { container } = render(Page);
		expect(
			container.querySelector('[data-vael-part="shell"]')?.getAttribute('data-vael-skin')
		).toBe('professional');
		expect(container.querySelector('img[src^="/skins/"]')).toBeNull();
		expect(document.documentElement.getAttribute('data-vael-theme')).toBe('high-contrast-dark');
	});

	it('labels the application defaults preview as local-only with no permissions', async () => {
		render(Page);
		await fireEvent.click(screen.getByRole('button', { name: /Account menu for/ }));
		await fireEvent.click(await screen.findByRole('menuitem', { name: /Preview local defaults/ }));
		expect(document.querySelector('[data-vael-part="application-defaults-dialog"]')).toBeTruthy();
		expect(screen.getByRole('heading', { name: /Application defaults/ })).toBeTruthy();
		expect(screen.getByText(/grants no administrator access/)).toBeTruthy();
	});

	it('profile dialog has no axe violations when open', async () => {
		render(Page);
		await fireEvent.click(screen.getByRole('button', { name: /Account menu for/ }));
		await fireEvent.click(await screen.findByRole('menuitem', { name: /Profile/ }));
		expect(await screen.findByLabelText('Display name')).toBeTruthy();
		const dialog = document.querySelector('[data-vael-part="profile-dialog"]');
		expect(dialog).toBeTruthy();
		const results = await axe(dialog as HTMLElement);
		expect(results.violations).toEqual([]);
	});

	it('opens the log dock, explains a disabled server, keeps drafts, and returns focus', async () => {
		vi.stubGlobal(
			'fetch',
			vi.fn(async () => ({
				ok: false,
				status: 503,
				headers: new Headers(),
				body: null,
				json: async () => ({
					error: {
						code: 'obs_disabled',
						message: 'Log streaming is not enabled on this server.'
					}
				})
			}))
		);
		render(Page);
		await fireEvent.input(editor(), { target: { value: 'draft kept across logs\n' } });

		const toggle = screen.getByRole('button', { name: 'Logs' });
		expect(toggle.getAttribute('aria-expanded')).toBe('false');
		await fireEvent.click(toggle);

		expect(await screen.findByText('Log streaming is not enabled on this server.')).toBeTruthy();
		expect(screen.getByLabelText('Filter shown logs')).toBeTruthy();
		expect((screen.getByLabelText('Filter shown logs') as HTMLInputElement).disabled).toBe(true);
		expect(editor().value).toBe('draft kept across logs\n');

		await fireEvent.click(screen.getByRole('button', { name: 'Close logs' }));
		expect(screen.queryByText('Log streaming is not enabled on this server.')).toBeNull();
		expect(document.activeElement).toBe(toggle);
		expect(editor().value).toBe('draft kept across logs\n');
	});

	it('opens the diagnostics view, explains a disabled server, keeps drafts, and returns focus', async () => {
		vi.stubGlobal(
			'fetch',
			vi.fn(async () => ({
				ok: false,
				status: 503,
				headers: new Headers(),
				body: null,
				json: async () => ({
					error: {
						code: 'obs_disabled',
						message: 'Log streaming is not enabled on this server.'
					}
				})
			}))
		);
		render(Page);
		await fireEvent.input(editor(), { target: { value: 'draft kept across metrics\n' } });

		const toggle = screen.getByRole('button', { name: 'Diagnostics' });
		expect(toggle.getAttribute('aria-expanded')).toBe('false');
		await fireEvent.click(toggle);

		expect(await screen.findByText('Log streaming is not enabled on this server.')).toBeTruthy();
		expect(screen.getByLabelText('Range')).toBeTruthy();
		expect(screen.queryByLabelText(/Editing /)).toBeNull();

		await fireEvent.click(screen.getByRole('button', { name: /Back/ }));
		expect(screen.queryByLabelText('Range')).toBeNull();
		expect(document.activeElement).toBe(toggle);
		expect(editor().value).toBe('draft kept across metrics\n');
	});

	it('chooses an editor palette in personal settings and keeps drafts, theme, and skin', async () => {
		const { container, unmount } = render(Page);
		await fireEvent.input(editor(), { target: { value: 'draft kept across editor palettes\n' } });

		await fireEvent.click(screen.getByRole('button', { name: /Account menu for/ }));
		await fireEvent.click(await screen.findByRole('menuitem', { name: /Personal settings/ }));
		const sheet = document.querySelector('[data-vael-part="personal-settings"]');
		expect(sheet).toBeTruthy();
		expect(screen.getByText('Editor palette', { selector: 'h3' })).toBeTruthy();
		const sample = document.querySelector('[data-vael-part="editor-palette-sample"]');
		expect(sample).toBeTruthy();
		expect(sample?.querySelector('[data-editor-token="string"]')).toBeTruthy();

		await fireEvent.click(screen.getByRole('button', { name: /Editor palette:/ }));
		const dialog = document.querySelector('[data-vael-part="editor-palette-dialog"]');
		expect(dialog).toBeTruthy();
		await fireEvent.input(screen.getByLabelText('Search editor palettes'), {
			target: { value: 'dracula' }
		});
		const attribution = document.querySelector('[data-vael-part="editor-palette-attribution"]');
		expect(attribution?.textContent).toContain('Dracula Theme');
		await fireEvent.click(await screen.findByText('Dracula', { selector: 'span' }));

		expect(localStorage.getItem('app-standards:sample-workspace:editor-palette:v1')).toBe(
			'dracula'
		);
		await vi.waitFor(() => {
			expect(
				container.querySelector('[data-editor-palette="dracula"]'),
				'editor surface follows the chosen palette'
			).toBeTruthy();
		});
		// Dracula string colour, straight from the registry token.
		const stringSpan = document.querySelector(
			'[data-vael-part="editor-palette-sample"] [data-editor-token="string"]'
		) as HTMLElement | null;
		expect(stringSpan?.style.color).toBe('rgb(241, 250, 140)');
		// Draft, app theme, and skin are untouched by the palette change.
		expect(editor().value).toBe('draft kept across editor palettes\n');
		expect(document.documentElement.hasAttribute('data-vael-theme')).toBe(false);
		expect(document.documentElement.getAttribute('data-vael-skin')).toBe('professional');

		unmount();
		const again = render(Page);
		await vi.waitFor(() => {
			expect(
				again.container.querySelector('[data-editor-palette="dracula"]'),
				'palette preference persists across renders'
			).toBeTruthy();
		});
	});

	it('forces application editor colours under a high-contrast theme but keeps the choice', async () => {
		localStorage.setItem(
			'app-standards:sample-workspace:theme-preference:v1',
			'high-contrast-dark'
		);
		localStorage.setItem('app-standards:sample-workspace:editor-palette:v1', 'dracula');
		const { container } = render(Page);
		await vi.waitFor(() => {
			expect(
				container.querySelector('[data-editor-palette="follow"]'),
				'high-contrast forces the application editor colours'
			).toBeTruthy();
		});
		// The stored choice itself is not rewritten.
		expect(localStorage.getItem('app-standards:sample-workspace:editor-palette:v1')).toBe(
			'dracula'
		);

		await fireEvent.click(screen.getByRole('button', { name: /Account menu for/ }));
		await fireEvent.click(await screen.findByRole('menuitem', { name: /Personal settings/ }));
		expect(screen.getByText(/high-contrast app theme is in use/i)).toBeTruthy();
		const stringSpan = document.querySelector(
			'[data-vael-part="editor-palette-sample"] [data-editor-token="string"]'
		) as HTMLElement | null;
		// The sample shows the application colours, not the overridden palette.
		expect(stringSpan?.style.color).not.toBe('rgb(241, 250, 140)');
	});

	it('editor palette picker has no axe violations when open', async () => {
		render(Page);
		await fireEvent.click(screen.getByRole('button', { name: /Account menu for/ }));
		await fireEvent.click(await screen.findByRole('menuitem', { name: /Personal settings/ }));
		await fireEvent.click(screen.getByRole('button', { name: /Editor palette:/ }));
		expect(await screen.findByLabelText('Search editor palettes')).toBeTruthy();
		const dialog = document.querySelector('[data-vael-part="editor-palette-dialog"]');
		expect(dialog).toBeTruthy();
		const results = await axe(dialog as HTMLElement);
		expect(results.violations).toEqual([]);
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
