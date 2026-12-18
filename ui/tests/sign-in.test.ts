import { cleanup, fireEvent, render, screen, within } from '@testing-library/svelte';
import { axe } from 'vitest-axe';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import SignInRoute from '#lib/components/sign-in/SignInRoute.svelte';
import { DEMO_ACCOUNTS, demoAccountById } from '#lib/components/sign-in/demo-accounts.js';

/** Render the demo with a near-instant simulated sign-in pause. */
function renderSignIn(simulateDelayMs = 5) {
	return render(SignInRoute, { props: { simulateDelayMs } });
}

function storedFingerprints(): string {
	let stored = '';
	for (let index = 0; index < localStorage.length; index += 1) {
		const key = localStorage.key(index);
		if (key !== null) stored += `${key}=${localStorage.getItem(key) ?? ''};`;
	}
	for (let index = 0; index < sessionStorage.length; index += 1) {
		const key = sessionStorage.key(index);
		if (key !== null) stored += `session:${key}=${sessionStorage.getItem(key) ?? ''};`;
	}
	return stored;
}

describe('fictional demo accounts', () => {
	it('uses only existing party portraits, with exactly one unavailable account', () => {
		expect(DEMO_ACCOUNTS.length).toBeGreaterThanOrEqual(3);
		for (const account of DEMO_ACCOUNTS) {
			expect(account.portrait.id).toMatch(/^party-/);
			expect(account.portrait.src).toMatch(/^\/avatars-party-v1\/party-[a-z-]+\.webp$/);
			// Fictional names and desks only: no contact details anywhere.
			expect(account.name).not.toContain('@');
			expect(account.detail).not.toContain('@');
			expect(demoAccountById(account.id)).toBe(account);
		}
		expect(DEMO_ACCOUNTS.filter((account) => !account.available)).toHaveLength(1);
		expect(demoAccountById('no-such-account')).toBeUndefined();
	});
});

describe('local fictional sign-in demo', () => {
	beforeEach(() => {
		localStorage.clear();
		sessionStorage.clear();
	});

	afterEach(() => {
		cleanup();
		localStorage.clear();
		sessionStorage.clear();
		vi.restoreAllMocks();
		vi.unstubAllGlobals();
	});

	it('labels the page as a fictional demo and offers accounts with no preselection', () => {
		const { container } = renderSignIn();
		expect(screen.getAllByText('Local fictional demo').length).toBeGreaterThanOrEqual(1);
		expect(screen.getByRole('heading', { name: 'Sign in', level: 1 })).toBeTruthy();
		expect(screen.getByText('fieldnotes')).toBeTruthy();

		// Predefined accounts only: no password, email, token, or free-text
		// inputs of any kind.
		expect(container.querySelectorAll('input, textarea, select')).toHaveLength(0);

		const radios = screen.getAllByRole('radio');
		expect(radios).toHaveLength(DEMO_ACCOUNTS.length);
		for (const radio of radios) {
			expect(radio.getAttribute('aria-checked')).toBe('false');
		}
		expect(screen.getByText('No account is selected yet.')).toBeTruthy();

		// Every option is pictured with an illustrated party portrait,
		// never a legacy catalog avatar.
		for (const account of DEMO_ACCOUNTS) {
			const radio = screen.getByRole('radio', { name: account.name });
			const row = radio.closest('div') as HTMLElement;
			const image = row.querySelector('img');
			expect(image?.getAttribute('src')).toBe(account.portrait.src);
			expect(image?.getAttribute('src')).not.toMatch(/avatars-astra-v1|avatars\//);
		}
	});

	it('reports a missing selection accessibly and moves focus to the accounts', async () => {
		renderSignIn();
		await fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));

		expect(screen.getByText('Choose a fictional account first.')).toBeTruthy();
		const group = screen.getByRole('radiogroup', { name: /Fictional account/ });
		expect(group.getAttribute('aria-describedby')).toBe('sign-in-error');
		expect(document.getElementById('sign-in-error')?.textContent).toContain(
			'Choose a fictional account first.'
		);
		await vi.waitFor(() => {
			expect(document.activeElement?.id).toBe('sign-in-account-mara-venn');
		});
	});

	it('moves between accounts with the keyboard and selects with Space', async () => {
		renderSignIn();
		const first = screen.getByRole('radio', { name: 'Mara Venn' });
		first.focus();
		await fireEvent.keyDown(first, { key: 'ArrowDown' });
		const second = screen.getByRole('radio', { name: 'Tomas Rell' });
		// The shared radio primitive roves focus with the arrow keys;
		// Space is what commits the focused account (Enter clicks too).
		expect(document.activeElement).toBe(second);
		await fireEvent.keyDown(second, { key: ' ' });
		await vi.waitFor(() => {
			expect(second.getAttribute('aria-checked')).toBe('true');
		});
	});

	it('simulates loading, then succeeds without storage, requests, or profile changes', async () => {
		const fetchFn = vi.fn(async () => {
			throw new Error('sign-in demo must not fetch');
		});
		vi.stubGlobal('fetch', fetchFn);
		localStorage.setItem('app-standards:sample-workspace:personal-settings:v1', 'sentinel');
		const before = storedFingerprints();

		const { container } = renderSignIn(30);
		await fireEvent.click(screen.getByRole('radio', { name: 'Mara Venn' }));
		expect(screen.getByRole('radio', { name: 'Mara Venn' }).getAttribute('aria-checked')).toBe(
			'true'
		);

		await fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
		// The loading state is visibly simulated and blocks re-entry.
		const loadingButton = screen.getByRole('button', { name: /Simulating sign-in/ });
		expect((loadingButton as HTMLButtonElement).disabled).toBe(true);
		expect(screen.getByText(/Simulating sign-in for Mara Venn/)).toBeTruthy();
		expect(container.querySelector('form')?.getAttribute('aria-busy')).toBe('true');

		const heading = await screen.findByRole('heading', {
			name: 'You are signed in as Mara Venn'
		});
		await vi.waitFor(() => {
			expect(document.activeElement).toBe(heading);
		});
		// The success view carries the demo label again.
		expect(screen.getAllByText('Local fictional demo').length).toBeGreaterThanOrEqual(1);
		expect(screen.getByText(/Nothing was sent or stored/)).toBeTruthy();
		expect(
			screen.getByText(/local profile, workspace files, and permissions did not change/)
		).toBeTruthy();

		const workspaceLink = screen.getByRole('link', { name: /Return to workspace/ });
		expect(workspaceLink.getAttribute('href')).toBe('/');

		// No choice or session is stored, and nothing was fetched.
		expect(storedFingerprints()).toBe(before);
		expect(fetchFn).not.toHaveBeenCalled();
	});

	it('fails recoverably for the unavailable fictional account', async () => {
		renderSignIn();
		const unavailable = DEMO_ACCOUNTS.find((account) => !account.available);
		expect(unavailable).toBeTruthy();

		await fireEvent.click(screen.getByRole('radio', { name: unavailable?.name as string }));
		await fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));

		expect(
			await screen.findByText(new RegExp(`${unavailable?.name} is away in this demo`))
		).toBeTruthy();
		expect(screen.getByText(/Choose another account and try again/)).toBeTruthy();
		// Recoverable: the form and its selection are still there to change.
		expect(screen.getByRole('heading', { name: 'Sign in' })).toBeTruthy();
		expect(
			screen.getByRole('radio', { name: unavailable?.name as string }).getAttribute('aria-checked')
		).toBe('true');

		await fireEvent.click(screen.getByRole('radio', { name: 'Inca Pell' }));
		await fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
		expect(
			await screen.findByRole('heading', { name: 'You are signed in as Inca Pell' })
		).toBeTruthy();
	});

	it('returns to an unselected form from success and on remount', async () => {
		const { unmount } = renderSignIn();
		await fireEvent.click(screen.getByRole('radio', { name: 'Tomas Rell' }));
		await fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
		expect(
			await screen.findByRole('heading', { name: 'You are signed in as Tomas Rell' })
		).toBeTruthy();

		await fireEvent.click(screen.getByRole('button', { name: /Choose a different account/ }));
		expect(screen.getByRole('heading', { name: 'Sign in' })).toBeTruthy();
		for (const radio of screen.getAllByRole('radio')) {
			expect(radio.getAttribute('aria-checked')).toBe('false');
		}
		expect(screen.getByText('No account is selected yet.')).toBeTruthy();

		// Reload/deep-link behaviour: a fresh mount starts unselected and
		// stores nothing about the earlier choice.
		unmount();
		renderSignIn();
		expect(screen.getByText('No account is selected yet.')).toBeTruthy();
		expect(storedFingerprints()).toBe('');
	});

	it('has no axe violations in the form or success views', async () => {
		const { container } = renderSignIn();
		const results = await axe(container);
		expect(results.violations).toEqual([]);

		await fireEvent.click(screen.getByRole('radio', { name: 'Mara Venn' }));
		await fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
		await screen.findByRole('heading', { name: 'You are signed in as Mara Venn' });
		const success = container.querySelector('[data-vael-part="sign-in-success"]') as HTMLElement;
		expect(within(success).getByText('Local fictional demo')).toBeTruthy();
		const successResults = await axe(container);
		expect(successResults.violations).toEqual([]);
	});
});
