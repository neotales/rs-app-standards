/**
 * Reusable keyboard routing for the app shell: platform-aware shortcut
 * matching plus save routing scoped to the active surface.
 *
 * Two chords are owned by the shell:
 *
 * - Command palette: Ctrl+Shift+P (Cmd+Shift+P on macOS). Accepted with
 *   either modifier held so a keyboard layout that reports the other
 *   one still works; Alt is rejected (AltGr on some layouts produces
 *   Ctrl+Alt and must never open the palette).
 * - Save: Ctrl+S (Cmd+S on macOS). Routed only to an explicitly
 *   opted-in surface — a real `<form data-vael-save-form>` (submitted
 *   via `requestSubmit()`, so its existing validation and submit
 *   buttons run), a `data-vael-save-scope` container with a
 *   `data-vael-save-action` button (for save actions that are not
 *   real forms), or — resolved by the shell, not here — the workspace
 *   editor on the workspace route. Anything else (chat/send forms,
 *   auth forms, background or hidden surfaces, an open modal with no
 *   opted-in save inside) is blocked and never falls through.
 *
 * Key-repeat and IME composition events never produce an action: a
 * held-down chord saves/opens once, and a composition keystroke
 * (`isComposing`, or the legacy keyCode 229) is left to the IME. The
 * shell still swallows repeats of a recognised chord so the browser's
 * own Save dialog cannot appear mid-hold, but it never swallows a
 * composing event.
 *
 * Browser-reserved chords cannot be delivered to the page at all
 * (for example Ctrl+Shift+P opens a private window in Firefox, and
 * the DevTools command menu owns it while DevTools has focus). Those
 * cases are outside this module's reach; every chord therefore also
 * has a visible button.
 */

/** The modifier/key fields of a keyboard event this module reads. */
export interface ShortcutEventLike {
	key: string;
	ctrlKey: boolean;
	metaKey: boolean;
	shiftKey: boolean;
	altKey: boolean;
	repeat?: boolean;
	isComposing?: boolean;
	/** Legacy IME marker (229 while composing on some platforms). */
	keyCode?: number;
}

/** True while an IME composition is in progress; such events are never routed. */
export function isComposingEvent(event: ShortcutEventLike): boolean {
	return event.isComposing === true || event.keyCode === 229;
}

/**
 * True for the command-palette chord: Shift+P with Ctrl or Cmd held
 * and Alt released. Case-insensitive so Caps Lock / Shift reporting
 * (`P` vs `p`) both match.
 */
export function matchesCommandPalette(event: ShortcutEventLike): boolean {
	if (isComposingEvent(event) || event.altKey) return false;
	return event.key.toLowerCase() === 'p' && event.shiftKey && (event.ctrlKey || event.metaKey);
}

/**
 * True for the save chord: S with Ctrl or Cmd held and Alt released.
 * Shift is ignored (Cmd/Ctrl+Shift+S is the same chord on layouts
 * where reporting differs); AltGr (Ctrl+Alt) never matches.
 */
export function matchesSave(event: ShortcutEventLike): boolean {
	if (isComposingEvent(event) || event.altKey) return false;
	return event.key.toLowerCase() === 's' && (event.ctrlKey || event.metaKey);
}

/** True on macOS, where Cmd is the primary modifier. Safe without a DOM. */
export function isMacPlatform(): boolean {
	if (typeof navigator === 'undefined') return false;
	const platform = navigator.platform ?? '';
	if (platform !== '') return /mac/i.test(platform);
	return /macintosh|mac os/i.test(navigator.userAgent ?? '');
}

/** Visible label for the command-palette chord on this platform. */
export function commandPaletteShortcutLabel(): string {
	return isMacPlatform() ? '⌘⇧P' : 'Ctrl+Shift+P';
}

/** Visible label for the save chord on this platform. */
export function saveShortcutLabel(): string {
	return isMacPlatform() ? '⌘S' : 'Ctrl+S';
}

/** `aria-keyshortcuts` value for the command-palette chord. */
export function commandPaletteAriaKeyShortcuts(): string {
	return isMacPlatform() ? 'Meta+Shift+P' : 'Control+Shift+P';
}

/** `aria-keyshortcuts` value for the save chord. */
export function saveAriaKeyShortcuts(): string {
	return isMacPlatform() ? 'Meta+S' : 'Control+S';
}

/**
 * Where a save chord pressed with focus inside `active` routes.
 *
 * - `form`: an opted-in real form containing the focus; submit it.
 * - `action`: an opted-in save button containing the focus; click it.
 * - `blocked`: focus is inside a surface that must never fall through
 *   to a background save — a non-opted form (chat, auth, …), a modal
 *   dialog/sheet with no opted-in save for this focus, or the command
 *   palette itself.
 * - `none`: no form/modal contains the focus; the caller may apply
 *   its own route-scoped fallback (the workspace editor, or a single
 *   unambiguous visible opted-in form).
 */
export type SaveRouting =
	| { kind: 'form'; form: HTMLFormElement }
	| { kind: 'action'; element: HTMLElement }
	| { kind: 'blocked' }
	| { kind: 'none' };

/**
 * True when an ancestor makes `element` unreachable: inert, explicitly
 * aria-hidden, the `hidden` attribute, or a computed `display: none` /
 * `visibility: hidden` (the last only where layout exists, so jsdom
 * tests without stylesheets are judged by the attributes above).
 */
function hasInactiveAncestor(element: Element): boolean {
	if (element.closest('[inert], [aria-hidden="true"], [hidden]') !== null) return true;
	if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
		try {
			const style = window.getComputedStyle(element);
			if (style.display === 'none' || style.visibility === 'hidden') return true;
		} catch {
			// No layout available (detached test nodes): attributes above
			// already decided, so treat the element as reachable.
		}
	}
	return false;
}

/** Whether a button-like element can currently be activated. */
function isEnabled(element: Element): boolean {
	if (element.hasAttribute('disabled')) return false;
	if (element.getAttribute('aria-disabled') === 'true') return false;
	if ('disabled' in element && (element as HTMLButtonElement).disabled) return false;
	return true;
}

/**
 * The submit control an opted-in form saves through: the explicitly
 * marked `data-vael-save-submit` button when present, otherwise the
 * first enabled submit button. Returns null when every candidate is
 * disabled — a disabled save must not submit.
 */
function enabledSubmitControl(form: HTMLFormElement): HTMLElement | null {
	const marked = form.querySelector<HTMLElement>('[data-vael-save-submit]');
	if (marked !== null) return isEnabled(marked) ? marked : null;
	const submit = form.querySelector<HTMLElement>(
		'button[type="submit"], input[type="submit"], button:not([type])'
	);
	return submit !== null && isEnabled(submit) ? submit : null;
}

/** True when `element` is an enabled, reachable save action inside `scope`. */
function enabledSaveAction(scope: Element): HTMLElement | null {
	const action = scope.querySelector<HTMLElement>('[data-vael-save-action]');
	if (action === null || !isEnabled(action) || hasInactiveAncestor(action)) return null;
	return action;
}

/**
 * Route a save chord for the given active element (usually the
 * keydown target). Only the surface containing the focus counts, so a
 * form behind a modal, a hidden (inert/off-route) editor, or a second
 * form elsewhere on the page can never receive the save.
 */
export function routeSaveForActiveElement(
	active: Element | null,
	root: Document = document
): SaveRouting {
	void root;
	if (active === null) return { kind: 'none' };
	if (hasInactiveAncestor(active)) return { kind: 'blocked' };

	// Inside the command palette: never save whatever is behind it.
	if (active.closest('[data-vael-command-palette]') !== null) return { kind: 'blocked' };

	const form = active.closest('form');
	if (form !== null) {
		if (!form.hasAttribute('data-vael-save-form')) return { kind: 'blocked' };
		if (hasInactiveAncestor(form)) return { kind: 'blocked' };
		return enabledSubmitControl(form) !== null
			? { kind: 'form', form: form as HTMLFormElement }
			: { kind: 'blocked' };
	}

	const scope = active.closest('[data-vael-save-scope]');
	if (scope !== null) {
		const action = enabledSaveAction(scope);
		return action !== null ? { kind: 'action', element: action } : { kind: 'blocked' };
	}

	// A modal surface with no opted-in save for this focus: swallow the
	// chord rather than saving the background page or editor.
	const modal = active.closest(
		'[role="dialog"], [data-slot="dialog-content"], [data-slot="sheet-content"], [data-slot="alert-dialog-content"]'
	);
	if (modal !== null) return { kind: 'blocked' };

	return { kind: 'none' };
}

/**
 * The single unambiguous opted-in save target in `root`, for chords
 * pressed while focus is on neutral ground (not in any form or modal)
 * — for example on a page heading above the one save form. Returns
 * null when there is no candidate, or more than one reachable
 * candidate (ambiguous saves must not guess).
 */
export function findUniqueSaveTarget(root: Document = document): SaveRouting {
	const forms = [...root.querySelectorAll<HTMLFormElement>('form[data-vael-save-form]')].filter(
		(form) =>
			!hasInactiveAncestor(form) &&
			form.closest('[data-vael-command-palette]') === null &&
			enabledSubmitControl(form) !== null
	);
	const scopes = [...root.querySelectorAll<Element>('[data-vael-save-scope]')].filter(
		(scope) =>
			scope.closest('form') === null &&
			!hasInactiveAncestor(scope) &&
			enabledSaveAction(scope) !== null
	);
	const total = forms.length + scopes.length;
	if (total !== 1) return { kind: 'none' };
	if (forms.length === 1) return { kind: 'form', form: forms[0] };
	const action = enabledSaveAction(scopes[0]);
	return action !== null ? { kind: 'action', element: action } : { kind: 'none' };
}

/**
 * Submit an opted-in form through its real submit path so existing
 * handlers, validation focus, and status updates run exactly as they
 * do for the visible button. Falls back to a submit event only where
 * `requestSubmit` is unavailable (very old engines); the forms routed
 * here all `preventDefault` their submit handler.
 */
export function submitForm(form: HTMLFormElement): void {
	if (typeof form.requestSubmit === 'function') {
		form.requestSubmit();
		return;
	}
	form.dispatchEvent(new SubmitEvent('submit', { bubbles: true, cancelable: true }));
}
