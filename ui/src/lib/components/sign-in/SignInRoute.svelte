<script lang="ts">
	import LocalAvatar from '#lib/components/account/LocalAvatar.svelte';
	import { DEMO_ACCOUNTS, demoAccountById, type DemoAccount } from './demo-accounts.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as RadioGroup from '#lib/components/ui/radio-group/index.js';
	import { Separator } from '#lib/components/ui/separator/index.js';
	import {
		ArrowLeft,
		ArrowRight,
		CircleAlert,
		CircleCheck,
		FlaskConical,
		LoaderCircle
	} from '@lucide/svelte';
	import { onDestroy, tick } from 'svelte';

	interface Props {
		/**
		 * Simulated sign-in pause in milliseconds. The default keeps the
		 * loading state visible long enough to read; tests pass a short
		 * value instead of waiting out the demo pause.
		 */
		simulateDelayMs?: number;
	}

	let { simulateDelayMs = 1400 }: Props = $props();

	type Phase = 'idle' | 'loading' | 'success';

	let phase = $state<Phase>('idle');
	/** Selected fictional account id; empty until the visitor chooses one. */
	let selectedId = $state('');
	/** Validation or unavailable-account message, when one is showing. */
	let errorMessage = $state<string | null>(null);
	/** The fictional account whose simulated sign-in completed. */
	let signedInAccount = $state<DemoAccount | null>(null);
	let successHeading = $state<HTMLHeadingElement | null>(null);
	let timer: ReturnType<typeof setTimeout> | undefined = undefined;
	/** False once this instance unmounts; pending focus tasks check it. */
	let componentAlive = true;
	/** Monotonic id of the newest focus correction; stale tasks no-op. */
	let focusGeneration = 0;
	/** Pending animation-frame ids belonging to the newest correction. */
	let focusRafIds: number[] = [];
	/**
	 * The one scoped keyup correction, attached to the originating
	 * activation element only — never to `window`. Removed when it
	 * fires, when that element blurs, when a newer correction
	 * supersedes it, on selection change, and on unmount.
	 */
	let scopedKeyup: {
		element: HTMLElement;
		handler: (event: KeyboardEvent) => void;
		blurHandler: () => void;
	} | null = null;
	/**
	 * Keyboard activation in flight on a button of this page, recorded
	 * from that button's own keydown. Pointer activation leaves this
	 * null, so pointer submissions arm no keyup correction at all.
	 */
	let keyboardOrigin: { element: HTMLElement; key: string } | null = null;

	const loading = $derived(phase === 'loading');
	const selectedAccount = $derived(selectedId === '' ? undefined : demoAccountById(selectedId));
	const accountHintId = 'sign-in-account-hint';
	const errorId = 'sign-in-error';
	const groupLabelId = 'sign-in-account-label';

	function accountElementId(accountId: string): string {
		return `sign-in-account-${accountId}`;
	}

	/** Id of the visible description associated with an account's radio. */
	function accountDescriptionId(accountId: string): string {
		return `sign-in-account-${accountId}-description`;
	}

	/** Cancel every pending focus task: frames, scoped listener, timer-frame work. */
	function cancelPendingFocusTasks(): void {
		focusGeneration += 1;
		for (const id of focusRafIds) cancelAnimationFrame(id);
		focusRafIds = [];
		if (scopedKeyup !== null) {
			scopedKeyup.element.removeEventListener('keyup', scopedKeyup.handler);
			scopedKeyup.element.removeEventListener('blur', scopedKeyup.blurHandler);
			scopedKeyup = null;
		}
	}

	/**
	 * Move focus to a radio item now and again after the current render
	 * and activation settle, so keyboard activation of the originating
	 * button cannot leave focus stranded back on that button. Every
	 * scheduled step belongs to this call's generation: a newer
	 * correction, a selection change, success navigation, or unmount
	 * cancels it and stale steps become no-ops.
	 *
	 * `activation` names the element whose activation produced this
	 * correction. Scheduled steps apply only while focus is still on
	 * the page body, on the target itself, or back on that originating
	 * element (the browser restoring it after keyboard activation) —
	 * if the visitor has deliberately moved focus to any other control,
	 * the pending correction stands down instead of stealing it back.
	 * The scoped keyup correction is armed only for a keyboard
	 * activation recorded on that element, is attached to that element
	 * alone (never `window`), and fires once.
	 */
	async function focusAccount(
		accountId: string,
		activation: { element: HTMLElement | null; armKeyup: boolean } | null = null
	): Promise<void> {
		cancelPendingFocusTasks();
		const generation = focusGeneration;
		const stillCurrent = () => componentAlive && generation === focusGeneration;
		const focus = () => {
			if (!stillCurrent()) return;
			const target = document.getElementById(accountElementId(accountId));
			if (target === null) return;
			const active = document.activeElement;
			if (
				active !== null &&
				active !== document.body &&
				active !== target &&
				active !== activation?.element
			) {
				return;
			}
			target.focus();
		};
		focus();
		await tick();
		if (!stillCurrent()) return;
		focus();
		const firstFrame = requestAnimationFrame(() => {
			if (!stillCurrent()) return;
			focus();
			const secondFrame = requestAnimationFrame(focus);
			focusRafIds.push(secondFrame);
		});
		focusRafIds.push(firstFrame);

		if (activation?.armKeyup === true && activation.element !== null) {
			const originElement = activation.element;
			const handler = (event: KeyboardEvent) => {
				if (event.key !== 'Enter' && event.key !== ' ') return;
				focus();
			};
			const blurHandler = () => {
				if (scopedKeyup?.handler === handler) {
					originElement.removeEventListener('keyup', handler);
					scopedKeyup = null;
				}
			};
			scopedKeyup = { element: originElement, handler, blurHandler };
			originElement.addEventListener('keyup', handler, { once: true });
			originElement.addEventListener('blur', blurHandler);
		}
	}

	/**
	 * Record a keyboard activation on the button it fired on, so the
	 * click handler that follows can scope its focus correction to
	 * that originating activation. Pointer down clears the record, so
	 * pointer activation arms no keyup correction.
	 */
	function markKeyboardActivation(event: KeyboardEvent): void {
		if (event.key !== 'Enter' && event.key !== ' ') return;
		keyboardOrigin = { element: event.currentTarget as HTMLElement, key: event.key };
	}

	function clearTimer(): void {
		if (timer !== undefined) {
			clearTimeout(timer);
			timer = undefined;
		}
	}

	onDestroy(() => {
		componentAlive = false;
		cancelPendingFocusTasks();
		clearTimer();
	});

	/**
	 * Simulate the sign-in locally. Nothing is sent, stored, or changed:
	 * the delay only makes the loading state readable, a missing
	 * selection is reported inline, and the one fictional account that
	 * is away in this demo fails recoverably so another can be chosen.
	 */
	async function handleSubmit(event: SubmitEvent): Promise<void> {
		event.preventDefault();
		if (phase !== 'idle') return;

		// This submission supersedes any earlier correction. Only a
		// keyboard activation recorded on the submit button itself may
		// arm a keyup correction on that button; pointer activation
		// (no recorded origin) arms none, but the submitter still
		// bounds where pending steps may land.
		cancelPendingFocusTasks();
		const origin = keyboardOrigin;
		keyboardOrigin = null;
		const submitter = event.submitter instanceof HTMLElement ? event.submitter : null;
		const activation = {
			element: origin?.element ?? submitter,
			armKeyup: origin !== null
		};

		if (selectedId === '' || selectedAccount === undefined) {
			errorMessage = 'Choose a fictional account first.';
			const first = DEMO_ACCOUNTS[0];
			if (first !== undefined) await focusAccount(first.id, activation);
			return;
		}

		const account = selectedAccount;
		errorMessage = null;
		phase = 'loading';
		await new Promise<void>((resolve) => {
			timer = setTimeout(resolve, simulateDelayMs);
		});
		timer = undefined;

		if (!account.available) {
			phase = 'idle';
			errorMessage = `${account.name} is away in this demo, so this fictional sign-in cannot complete. Choose another account and try again.`;
			// The originating keyup is long past after the simulated
			// pause, so no scoped correction is armed here; the
			// generation-checked focus below is what lands.
			await focusAccount(account.id, { element: activation.element, armKeyup: false });
			return;
		}

		cancelPendingFocusTasks();
		signedInAccount = account;
		phase = 'success';
		await tick();
		if (componentAlive) successHeading?.focus();
	}

	/** Leave the success view and offer the fictional accounts again. */
	async function chooseAnother(event: MouseEvent): Promise<void> {
		clearTimer();
		cancelPendingFocusTasks();
		const origin = keyboardOrigin;
		keyboardOrigin = null;
		const clicked = event.currentTarget instanceof HTMLElement ? event.currentTarget : null;
		phase = 'idle';
		signedInAccount = null;
		selectedId = '';
		errorMessage = null;
		const first = DEMO_ACCOUNTS[0];
		if (first !== undefined) {
			await focusAccount(first.id, {
				element: origin?.element ?? clicked,
				armKeyup: origin !== null
			});
		}
	}
</script>

<div data-vael-part="sign-in" class="min-h-0 flex-1 overflow-y-auto px-4 py-10 sm:px-6 sm:py-14">
	<div class="mx-auto w-full max-w-xl">
		<div class="flex items-center justify-center gap-2" aria-label="Fieldnotes">
			<span aria-hidden="true" class="text-foreground">
				<svg
					width="17"
					height="17"
					viewBox="0 0 24 24"
					fill="none"
					stroke="currentColor"
					stroke-width="2"
					stroke-linejoin="round"
					aria-hidden="true"
				>
					<path d="M6 3h8l5 5v13H6z" />
					<path d="M14 3v5h5" />
				</svg>
			</span>
			<span class="text-sm font-semibold">fieldnotes</span>
		</div>

		<Separator class="my-8" />

		{#if phase === 'success' && signedInAccount !== null}
			<div data-vael-part="sign-in-success" class="space-y-6">
				<p class="flex items-center gap-2 text-sm font-medium text-muted-foreground">
					<FlaskConical aria-hidden="true" class="size-4 shrink-0" />
					Local fictional demo
				</p>
				<div class="space-y-4">
					<CircleCheck aria-hidden="true" class="size-8 text-[var(--vael-accent-text)]" />
					<h1
						bind:this={successHeading}
						tabindex="-1"
						class="text-2xl leading-tight font-semibold outline-none sm:text-3xl"
					>
						You are signed in as {signedInAccount.name}
					</h1>
					<div class="flex items-center gap-3">
						<LocalAvatar
							portrait={signedInAccount.portrait}
							displayName={signedInAccount.name}
							class="size-12 shrink-0"
						/>
						<p class="min-w-0 text-sm text-muted-foreground">
							<span class="block font-medium text-foreground">{signedInAccount.name}</span>
							{signedInAccount.detail}
						</p>
					</div>
					<p class="max-w-md text-base leading-7">
						This sign-in was simulated on this page only. Nothing was sent or stored, and your local
						profile, workspace files, and permissions did not change.
					</p>
				</div>
				<div class="flex flex-wrap items-center gap-2">
					<Button href="/" size="sm" class="h-11 min-h-11 px-4">
						Return to workspace
						<ArrowRight aria-hidden="true" />
					</Button>
					<Button
						type="button"
						variant="secondary"
						size="sm"
						class="h-11 min-h-11 px-4"
						onkeydown={markKeyboardActivation}
						onpointerdown={() => (keyboardOrigin = null)}
						onclick={chooseAnother}
					>
						<ArrowLeft aria-hidden="true" />
						Choose a different account
					</Button>
				</div>
			</div>
		{:else}
			<form novalidate onsubmit={handleSubmit} aria-busy={loading} class="space-y-6">
				<div class="space-y-3">
					<p class="flex items-center gap-2 text-sm font-medium text-muted-foreground">
						<FlaskConical aria-hidden="true" class="size-4 shrink-0" />
						Local fictional demo
					</p>
					<h1 class="text-2xl leading-tight font-semibold sm:text-3xl">Sign in</h1>
					<p class="max-w-md text-base leading-7 text-muted-foreground">
						Choose one of the fictional accounts below. There is nothing to type: no password, no
						email, and no real account is contacted.
					</p>
				</div>

				<div class="space-y-3">
					<p id={groupLabelId} class="text-sm leading-none font-medium">Fictional account</p>
					<RadioGroup.Root
						aria-labelledby={groupLabelId}
						aria-describedby={errorMessage !== null ? errorId : accountHintId}
						bind:value={selectedId}
						disabled={loading}
						onValueChange={() => {
							// A new selection supersedes any pending focus
							// correction from the activation that produced
							// the error being cleared.
							cancelPendingFocusTasks();
							errorMessage = null;
						}}
						class="gap-0"
					>
						{#each DEMO_ACCOUNTS as account (account.id)}
							<div
								class="flex items-center gap-3 border-b border-[var(--vael-border-subtle)] py-2 first:border-t has-[[data-checked]]:bg-[var(--vael-bg-sunken)]"
							>
								<RadioGroup.Item
									id={accountElementId(account.id)}
									value={account.id}
									aria-label={account.name}
									aria-describedby={accountDescriptionId(account.id)}
									class="size-5 shrink-0"
								/>
								<label
									for={accountElementId(account.id)}
									class="flex min-h-11 flex-1 items-center gap-3"
								>
									<LocalAvatar
										portrait={account.portrait}
										displayName={account.name}
										class="size-10 shrink-0"
									/>
									<span class="min-w-0 flex-1">
										<span class="block truncate text-sm font-medium">{account.name}</span>
										<span
											id={accountDescriptionId(account.id)}
											class="block truncate text-sm text-muted-foreground"
										>
											{account.detail}
										</span>
									</span>
								</label>
							</div>
						{/each}
					</RadioGroup.Root>

					{#if errorMessage !== null}
						<p id={errorId} class="flex items-start gap-2 text-sm text-[var(--vael-status-danger)]">
							<CircleAlert aria-hidden="true" class="mt-0.5 size-4 shrink-0" />
							<span>{errorMessage}</span>
						</p>
					{:else}
						<p id={accountHintId} class="text-sm text-muted-foreground">
							{selectedAccount === undefined
								? 'No account is selected yet.'
								: `${selectedAccount.name} selected.`}
						</p>
					{/if}
				</div>

				<div class="space-y-3 border-t border-[var(--vael-border-subtle)] pt-5">
					<Button
						type="submit"
						size="sm"
						class="h-11 min-h-11 w-full px-4 sm:w-auto"
						disabled={loading}
						onkeydown={markKeyboardActivation}
						onpointerdown={() => (keyboardOrigin = null)}
					>
						{#if loading}
							<LoaderCircle aria-hidden="true" class="animate-spin" />
							Simulating sign-in…
						{:else}
							Sign in
						{/if}
					</Button>
					{#if loading && selectedAccount !== undefined}
						<p aria-live="polite" class="text-sm text-muted-foreground">
							Simulating sign-in for {selectedAccount.name}. This is a local demo pause — no account
							is contacted.
						</p>
					{/if}
					<p class="text-sm leading-6 text-muted-foreground">
						Nothing here signs you in for real. Your workspace, local profile, and saved files stay
						as they are, and this choice is not kept when the page reloads.
					</p>
				</div>
			</form>
		{/if}
	</div>
</div>
