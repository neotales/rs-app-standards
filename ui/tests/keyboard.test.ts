import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { axe } from 'vitest-axe';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import AppShell from '#lib/components/app/AppShell.svelte';
import KeyboardHarness from './keyboard-harness.svelte';
import {
	commandPaletteAriaKeyShortcuts,
	commandPaletteShortcutLabel,
	isComposingEvent,
	matchesCommandPalette,
	matchesSave,
	saveShortcutLabel
} from '#lib/keyboard/shortcuts.js';

/**
 * Shell keyboard routing: palette chord, scoped save chord, IME/repeat
 * handling, and focus return. The shell's capture-phase listener is
 * exercised with real dispatched events targeted at the focused
 * element, exactly as a browser delivers them.
 */
const SAVED_KEY = 'app-standards:sample-workspace:saved-files:v1';

function dispatchKey(
	target: Element,
	init: KeyboardEventInit & { isComposing?: boolean }
): KeyboardEvent {
	const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
	if (init.isComposing !== undefined) {
		Object.defineProperty(event, 'isComposing', { value: init.isComposing });
	}
	target.dispatchEvent(event);
	return event;
}

function saveChord(target: Element, extra: KeyboardEventInit & { isComposing?: boolean } = {}) {
	return dispatchKey(target, { key: 's', ctrlKey: true, ...extra });
}

function paletteChord(target: Element, extra: KeyboardEventInit & { isComposing?: boolean } = {}) {
	return dispatchKey(target, { key: 'P', ctrlKey: true, shiftKey: true, ...extra });
}

function editor(): HTMLTextAreaElement {
	return screen.getByLabelText(/Editing /) as HTMLTextAreaElement;
}

describe('shortcut matching (pure)', () => {
	it('matches Ctrl+Shift+P and Cmd+Shift+P, not Ctrl+P or Alt combos', () => {
		expect(
			matchesCommandPalette({
				key: 'p',
				ctrlKey: true,
				metaKey: false,
				shiftKey: true,
				altKey: false
			})
		).toBe(true);
		expect(
			matchesCommandPalette({
				key: 'P',
				ctrlKey: false,
				metaKey: true,
				shiftKey: true,
				altKey: false
			})
		).toBe(true);
		expect(
			matchesCommandPalette({
				key: 'p',
				ctrlKey: true,
				metaKey: false,
				shiftKey: false,
				altKey: false
			})
		).toBe(false);
		expect(
			matchesCommandPalette({
				key: 'p',
				ctrlKey: true,
				metaKey: false,
				shiftKey: true,
				altKey: true
			})
		).toBe(false);
		expect(
			matchesCommandPalette({
				key: 'p',
				ctrlKey: true,
				metaKey: false,
				shiftKey: true,
				altKey: false,
				isComposing: true
			})
		).toBe(false);
	});

	it('matches Ctrl+S / Cmd+S, rejects AltGr and composing keystrokes', () => {
		expect(
			matchesSave({ key: 's', ctrlKey: true, metaKey: false, shiftKey: false, altKey: false })
		).toBe(true);
		expect(
			matchesSave({ key: 'S', ctrlKey: false, metaKey: true, shiftKey: false, altKey: false })
		).toBe(true);
		expect(
			matchesSave({ key: 's', ctrlKey: true, metaKey: false, shiftKey: false, altKey: true })
		).toBe(false);
		expect(
			matchesSave({ key: 's', ctrlKey: false, metaKey: false, shiftKey: false, altKey: false })
		).toBe(false);
		expect(
			isComposingEvent({
				key: 's',
				ctrlKey: true,
				metaKey: false,
				shiftKey: false,
				altKey: false,
				keyCode: 229
			})
		).toBe(true);
	});

	it('labels chords for the current platform', () => {
		// jsdom reports no Mac platform, so the Ctrl labels apply.
		expect(saveShortcutLabel()).toBe('Ctrl+S');
		expect(commandPaletteShortcutLabel()).toBe('Ctrl+Shift+P');
		expect(commandPaletteAriaKeyShortcuts()).toBe('Control+Shift+P');
	});
});

describe('shell keyboard routing', () => {
	beforeEach(() => {
		localStorage.setItem('app-standards:sample-workspace:editor-engine:v1', 'textarea');
	});

	afterEach(() => {
		cleanup();
		localStorage.clear();
		vi.restoreAllMocks();
	});

	it('shows a visible palette trigger with a shortcut hint', async () => {
		render(AppShell, { props: { pathname: '/' } });
		const trigger = screen.getByRole('button', { name: 'Open command palette' });
		expect(trigger.getAttribute('aria-keyshortcuts')).toBe('Control+Shift+P');
		expect(trigger.getAttribute('aria-haspopup')).toBe('dialog');
		expect(trigger.textContent).toContain('Ctrl+Shift+P');
		const results = await axe(trigger.closest('div')?.parentElement ?? trigger);
		expect(results.violations).toEqual([]);
	});

	it('opens the palette with Ctrl+Shift+P, searches grouped commands, and returns focus on Escape', async () => {
		render(AppShell, { props: { pathname: '/' } });
		const trigger = screen.getByRole('button', { name: 'Open command palette' });
		trigger.focus();
		const event = paletteChord(trigger);
		expect(event.defaultPrevented).toBe(true);

		const input = await screen.findByLabelText('Search commands');
		expect(screen.getByText('Go to')).toBeTruthy();
		expect(screen.getByText('Workspace files')).toBeTruthy();
		expect(screen.getByText('Actions')).toBeTruthy();
		await waitFor(() => expect(document.activeElement).toBe(input), { timeout: 3000 });

		await fireEvent.input(input, { target: { value: 'diagnostics dock — traces' } });
		expect(screen.queryByText('Open diagnostics dock — Logs')).toBeNull();
		await fireEvent.input(input, { target: { value: '' } });

		await fireEvent.keyDown(input, { key: 'Escape' });
		await waitFor(() => expect(screen.queryByLabelText('Search commands')).toBeNull());
		expect(document.activeElement).toBe(trigger);
	});

	it('opens a workspace file from the palette without losing drafts', async () => {
		render(AppShell, { props: { pathname: '/' } });
		await fireEvent.input(editor(), { target: { value: 'draft kept\n' } });

		paletteChord(editor());
		const input = await screen.findByLabelText('Search commands');
		await fireEvent.input(input, { target: { value: 'src/lib/search.ts' } });
		const palette = within(screen.getByRole('dialog'));
		await fireEvent.click(await palette.findByText('src/lib/search.ts'));

		await waitFor(() =>
			expect(editor().getAttribute('aria-label')).toBe('Editing src/lib/search.ts')
		);
		await waitFor(() => expect(screen.queryByLabelText('Search commands')).toBeNull());
		// The README draft survives the file switch.
		// (hidden: jsdom never ends the dialog's exit animation, so Bits
		// leaves the background aria-hidden; real browsers clean up on
		// animationend — verified in Chromium. The draft is the point.)
		const backToReadme = screen.getByRole('button', { name: /README\.md/, hidden: true });
		await fireEvent.click(backToReadme);
		expect(editor().value).toBe('draft kept\n');
		// Nothing was saved to storage by merely switching files.
		expect(localStorage.getItem(SAVED_KEY)).toBeNull();
	});

	it('runs the diagnostics dock action from the palette', async () => {
		render(AppShell, { props: { pathname: '/' } });
		paletteChord(editor());
		await screen.findByLabelText('Search commands');
		const palette = within(screen.getByRole('dialog'));
		await fireEvent.click(palette.getByText('Open diagnostics dock — Metrics'));
		const heading = await screen.findByRole('heading', { name: /diagnostics/i }, { timeout: 5000 });
		expect(heading).toBeTruthy();
		expect(screen.queryByLabelText('Search commands')).toBeNull();
	});

	it('saves the editor file once per chord press (Cmd equivalent, no repeat double-save)', async () => {
		const setItem = vi.spyOn(Storage.prototype, 'setItem');
		render(AppShell, { props: { pathname: '/' } });
		await fireEvent.input(editor(), { target: { value: 'once only\n' } });

		saveChord(editor(), { metaKey: true, ctrlKey: false });
		const afterFirst = JSON.parse(localStorage.getItem(SAVED_KEY) ?? '{}') as Record<
			string,
			string
		>;
		expect(afterFirst['README.md']).toBe('once only\n');
		const writes = setItem.mock.calls.filter(([k]) => k === SAVED_KEY).length;

		// A held chord repeats: swallowed, never re-saves.
		await fireEvent.input(editor(), { target: { value: 'repeat edit\n' } });
		saveChord(editor(), { repeat: true });
		expect(setItem.mock.calls.filter(([k]) => k === SAVED_KEY).length).toBe(writes);
	});

	it('does not route a save while composing (IME)', async () => {
		render(AppShell, { props: { pathname: '/' } });
		await fireEvent.input(editor(), { target: { value: 'composing\n' } });
		const event = saveChord(editor(), { isComposing: true });
		expect(event.defaultPrevented).toBe(false);
		expect(localStorage.getItem(SAVED_KEY)).toBeNull();
	});

	it('submits the opted-in FormsRoute form via Ctrl+S and preserves validation focus', async () => {
		render(KeyboardHarness, { props: { surface: 'forms', pathname: '/components/forms' } });
		const title = screen.getByLabelText('Title') as HTMLInputElement;
		await fireEvent.input(title, { target: { value: '' } });
		title.focus();

		saveChord(title);
		// Validation runs, status updates, and focus moves to the first invalid field.
		expect(await screen.findByText('Give the entry a title.')).toBeTruthy();
		await waitFor(() => expect(document.activeElement).toBe(title));
		// The background editor file was not saved by the form chord.
		expect(localStorage.getItem(SAVED_KEY)).toBeNull();

		await fireEvent.input(title, { target: { value: 'A saved entry title' } });
		saveChord(title);
		expect(await screen.findByText(/Saved on this page only/)).toBeTruthy();
	});

	it('submits the Validation demo via Ctrl+S and shows its status', async () => {
		render(KeyboardHarness, {
			props: { surface: 'validation', pathname: '/components/validation' }
		});
		const name = screen.getByLabelText(/Display name/) as HTMLInputElement;
		await fireEvent.input(name, { target: { value: 'Ada Lovelace' } });
		await fireEvent.input(screen.getByLabelText('Email'), { target: { value: 'ada@example.com' } });
		name.focus();
		saveChord(name);
		expect(await screen.findByText(/Nothing was sent anywhere/)).toBeTruthy();
	});

	it('scopes Ctrl+S to the form inside an open dialog (calendar EventForm)', async () => {
		render(KeyboardHarness, {
			props: { surface: 'event-dialog', pathname: '/components/calendar' }
		});
		await fireEvent.click(screen.getByRole('button', { name: 'Open event form' }));
		const title = (await screen.findByLabelText('Title')) as HTMLInputElement;

		// Empty title: submit runs validation and focuses the field.
		title.focus();
		saveChord(title);
		await waitFor(() => expect(document.activeElement).toBe(title));
		expect(screen.queryByText(/Submitted:/)).toBeNull();

		await fireEvent.input(title, { target: { value: 'Harbour walk' } });
		saveChord(title);
		expect(await screen.findByText('Submitted: Harbour walk')).toBeTruthy();
	});

	it('never submits a non-opted send form and never falls through to the editor', async () => {
		render(KeyboardHarness, { props: { surface: 'send-form', pathname: '/chat' } });
		const draft = screen.getByLabelText('Message') as HTMLInputElement;
		await fireEvent.input(draft, { target: { value: 'hello' } });
		draft.focus();
		const event = saveChord(draft);
		// Swallowed (no browser Save dialog) but no send, no editor save.
		expect(event.defaultPrevented).toBe(true);
		expect(screen.queryByText('Sent')).toBeNull();
		expect(localStorage.getItem(SAVED_KEY)).toBeNull();
	});

	it('saves the profile name from inside its dialog, then restores focus with nested Escape', async () => {
		render(KeyboardHarness, { props: { surface: 'profile-dialog', pathname: '/appearance' } });
		await fireEvent.click(screen.getByRole('button', { name: 'Open profile' }));
		const nameInput = (await screen.findByLabelText('Display name')) as HTMLInputElement;
		const current = nameInput.value;
		await fireEvent.input(nameInput, { target: { value: `${current} Keys` } });
		nameInput.focus();

		// Palette opens over the dialog; Escape closes only the palette.
		paletteChord(nameInput);
		const paletteInput = await screen.findByLabelText('Search commands');
		await fireEvent.keyDown(paletteInput, { key: 'Escape' });
		await waitFor(() => expect(screen.queryByLabelText('Search commands')).toBeNull());
		expect(screen.getByLabelText('Display name')).toBeTruthy();
		await waitFor(() => expect(document.activeElement).toBe(nameInput), { timeout: 3000 });

		// Ctrl+S inside the dialog runs its real Save name action.
		saveChord(nameInput);
		await waitFor(() => expect(screen.queryByLabelText('Display name')).toBeNull());
		expect(screen.getByRole('button', { name: /account/i })?.textContent ?? '').toBeTruthy();
	});

	it('does not save the background editor while a modal dialog is active', async () => {
		render(KeyboardHarness, { props: { surface: 'profile-dialog', pathname: '/appearance' } });
		const area = document.querySelector<HTMLTextAreaElement>('textarea[aria-label^="Editing"]')!;
		await fireEvent.input(area, { target: { value: 'background draft\n' } });
		await fireEvent.click(screen.getByRole('button', { name: 'Open profile' }));
		// Focus lands in the dialog; its name is unchanged, so its save
		// action is disabled and the chord must not reach the editor.
		const portrait = (await screen.findAllByRole('button')).find((b) =>
			(b.getAttribute('aria-label') ?? '').startsWith('Use portrait')
		) as HTMLButtonElement;
		portrait.focus();
		saveChord(portrait);
		expect(localStorage.getItem(SAVED_KEY)).toBeNull();
		expect(area.value).toBe('background draft\n');
	});
});
