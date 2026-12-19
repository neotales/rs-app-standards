<script lang="ts">
	import { getContext, onMount } from 'svelte';
	import { APP_SHELL_CONTEXT, type AppShellContext } from '#lib/shell-context.js';
	import { holidayTrimAsset } from '#lib/holiday-trim.js';

	interface Props {
		/** Effective holiday theme ID, or null (renders nothing). */
		themeId: string | null;
		/** Whether art files may be fetched (shell data/forced gates). */
		artEnabled?: boolean;
	}

	let { themeId, artEnabled = true }: Props = $props();

	const shell = getContext<AppShellContext | undefined>(APP_SHELL_CONTEXT);
	const accountMotion = $derived(shell?.account.settings.motion ?? 'system');

	let osReducedMotion = $state(false);
	let tabHidden = $state(false);
	let flightActive = $state(false);

	const flight = $derived(artEnabled ? holidayTrimAsset(themeId, 'flight') : undefined);
	const flightLead = $derived(artEnabled ? holidayTrimAsset(themeId, 'flight-lead') : undefined);
	const showSnow = $derived(themeId === 'winter-yuletide' || themeId === 'white-christmas');
	/** Motion requires the personal setting to allow it, the OS to allow
	    it, and a visible tab — checked again at every cycle start. */
	// Explicit opt-in only: the default `system` (or `reduced`) setting
	// never starts snow or flights; the user must choose "Allow motion".
	const motionAllowed = $derived(accountMotion === 'allowed');
	const motionOk = $derived(
		artEnabled && flight !== undefined && motionAllowed && !osReducedMotion && !tabHidden
	);
	const snowOk = $derived(
		artEnabled && showSnow && motionAllowed && !osReducedMotion && !tabHidden
	);

	const FLAKES = [
		{ left: '6%', delay: '0s', duration: '7s' },
		{ left: '14%', delay: '2.4s', duration: '9s' },
		{ left: '23%', delay: '5.1s', duration: '8s' },
		{ left: '31%', delay: '1.2s', duration: '10s' },
		{ left: '42%', delay: '3.8s', duration: '7.5s' },
		{ left: '51%', delay: '6.3s', duration: '9.5s' },
		{ left: '60%', delay: '0.7s', duration: '8.5s' },
		{ left: '69%', delay: '4.4s', duration: '7.8s' },
		{ left: '77%', delay: '2s', duration: '10.5s' },
		{ left: '84%', delay: '5.7s', duration: '8.2s' },
		{ left: '91%', delay: '1.6s', duration: '9.2s' },
		{ left: '97%', delay: '3.1s', duration: '7.4s' }
	] as const;

	onMount(() => {
		const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
		osReducedMotion = motionQuery.matches;
		tabHidden = document.hidden;
		const onMotionChange = () => {
			osReducedMotion = motionQuery.matches;
		};
		const onVisibility = () => {
			tabHidden = document.hidden;
		};
		motionQuery.addEventListener('change', onMotionChange);
		document.addEventListener('visibilitychange', onVisibility);
		return () => {
			motionQuery.removeEventListener('change', onMotionChange);
			document.removeEventListener('visibilitychange', onVisibility);
		};
	});

	/*
	 * Flight scheduling lives in an effect so it (re)starts when the theme,
	 * art gate, personal motion setting, OS motion, or tab visibility
	 * changes — the shell resolves the stored theme after mount, so an
	 * onMount-only check would miss the selected holiday theme. Timers
	 * are cleared on every re-run and on unmount.
	 */
	$effect(() => {
		const eligible =
			artEnabled && flight !== undefined && motionAllowed && !osReducedMotion && !tabHidden;
		if (!eligible) {
			flightActive = false;
			return;
		}
		let hideTimer: ReturnType<typeof setTimeout> | undefined;
		let showTimer: ReturnType<typeof setTimeout> | undefined;
		const cycle = (delay: number) => {
			showTimer = setTimeout(() => {
				if (document.hidden || osReducedMotion) return;
				flightActive = true;
				hideTimer = setTimeout(() => {
					flightActive = false;
					cycle(45_000 + Math.random() * 20_000);
				}, 13_000);
			}, delay);
		};
		cycle(2_500);
		return () => {
			if (showTimer !== undefined) clearTimeout(showTimer);
			if (hideTimer !== undefined) clearTimeout(hideTimer);
			flightActive = false;
		};
	});
</script>

<!--
	Sparse header-local motion for the classic holiday trims: gentle snow
	inside the masthead band (Christmas) and an occasional flight crossing
	the reserved lane over the nav trim — never over text or controls.
	Everything is opt-in (personal motion setting + OS), stops on a hidden
	tab, and cleans up its timers on unmount or theme switch.
-->
{#if snowOk}
	<div
		data-vael-part="holiday-snow"
		aria-hidden="true"
		class="pointer-events-none absolute inset-0 overflow-hidden select-none"
	>
		{#each FLAKES as flake (flake.left)}
			<span
				class="snowflake"
				style="left:{flake.left};animation-delay:{flake.delay};animation-duration:{flake.duration}"
			></span>
		{/each}
	</div>
{/if}

{#if flightActive && motionOk && flight}
	<div
		data-vael-part="holiday-flight"
		aria-hidden="true"
		class="pointer-events-none absolute right-0 bottom-0 left-0 h-8 select-none"
	>
		<div class="flight-cross {themeId === 'st-patricks' ? 'flight-rightward' : 'flight-leftward'}">
			{#if flightLead}
				<img
					src={flightLead.src}
					alt=""
					width={flightLead.width}
					height={flightLead.height}
					decoding="async"
					class="flight-img flight-lead-img"
				/>
			{/if}
			<img
				src={flight.src}
				alt=""
				width={flight.width}
				height={flight.height}
				decoding="async"
				class="flight-img"
			/>
		</div>
	</div>
{/if}

<style>
	.snowflake {
		position: absolute;
		top: -6px;
		width: 3px;
		height: 3px;
		border-radius: 999px;
		background: var(--vael-text-primary);
		opacity: 0;
	}
	@keyframes snow-fall {
		from {
			transform: translate3d(0, -6px, 0);
		}
		to {
			transform: translate3d(10px, 84px, 0);
		}
	}
	.flight-cross {
		position: absolute;
		bottom: 2px;
		display: none;
		align-items: flex-end;
		gap: 0.25rem;
	}
	.flight-leftward {
		right: -180px;
	}
	.flight-rightward {
		left: -180px;
	}
	.flight-img {
		height: 1.75rem;
		width: auto;
	}
	.flight-lead-img {
		height: 1.15rem;
	}
	@keyframes flight-left {
		from {
			transform: translateX(0);
		}
		to {
			transform: translateX(-118vw);
		}
	}
	@keyframes flight-right {
		from {
			transform: translateX(0);
		}
		to {
			transform: translateX(118vw);
		}
	}
	/* All animation declarations live inside the no-preference gate. */
	@media (prefers-reduced-motion: no-preference) {
		.snowflake {
			opacity: 0.75;
			animation-name: snow-fall;
			animation-iteration-count: infinite;
			animation-timing-function: linear;
		}
		.flight-cross {
			display: flex;
			animation-duration: 13s;
			animation-timing-function: linear;
			animation-fill-mode: forwards;
		}
		.flight-leftward {
			animation-name: flight-left;
		}
		.flight-rightward {
			animation-name: flight-right;
		}
	}
</style>
