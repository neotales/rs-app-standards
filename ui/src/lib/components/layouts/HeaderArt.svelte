<script lang="ts">
	import { getContext } from 'svelte';
	import { APP_SHELL_CONTEXT, type AppShellContext } from '#lib/shell-context.js';
	interface Props {
		/** Which editorial header illustration to reserve space for. */
		art: 'airship' | 'compass';
		/** Reserved box classes (width/height); the image keeps its aspect. */
		class?: string;
	}

	let { art, class: className = '' }: Props = $props();

	/*
	 * Editorial header art is decorative only and is suppressed before any
	 * request under forced colors, Save-Data, reduced-data, or 2g-class
	 * connections (same gates as theme art). It renders only on the
	 * Layouts views that place it, collapses below the narrow breakpoint,
	 * and never carries text or state.
	 */
	let showArt = $state(false);

	// One derivative per illustration: dark themes screen the ink over the
	// black ground; light themes use the grayscale-inverted, multiplied
	// rendering below, so no second request and no hue shift.
	const sources = {
		airship: { src: '/layouts/projects-airship.webp', width: 720, height: 305 },
		compass: { src: '/layouts/explorer-compass.webp', width: 560, height: 452 }
	} as const;
	const src = $derived(sources[art]);
	const shell = getContext<AppShellContext | undefined>(APP_SHELL_CONTEXT);
	/** App-wide artwork switch (stronger data/forced gates still apply). */
	const decorativeAllowed = $derived(shell?.appSettings.settings.decorativeArtwork ?? true);

	function artAllowed(): boolean {
		try {
			if (window.matchMedia('(forced-colors: active)').matches) return false;
			if (window.matchMedia('(prefers-reduced-data: reduce)').matches) return false;
		} catch {
			/* media queries unavailable: fall through to the connection gate */
		}
		const connection = (
			navigator as Navigator & {
				connection?: { saveData?: boolean; effectiveType?: string };
			}
		).connection;
		if (connection?.saveData) return false;
		if (connection?.effectiveType === '2g' || connection?.effectiveType === 'slow-2g') {
			return false;
		}
		return true;
	}

	// Reactive gate: re-evaluate when art changes and whenever the
	// forced-colors, reduced-data, or connection facts change, cleaning
	// up every listener so no image is inserted under stale conditions.
	$effect(() => {
		void art;
		const update = () => {
			showArt = decorativeAllowed && artAllowed();
		};
		update();
		const forcedQuery = window.matchMedia('(forced-colors: active)');
		const reducedDataQuery = window.matchMedia('(prefers-reduced-data: reduce)');
		forcedQuery.addEventListener('change', update);
		reducedDataQuery.addEventListener('change', update);
		const connection = (
			navigator as Navigator & {
				connection?: {
					addEventListener?: (t: string, fn: () => void) => void;
					removeEventListener?: (t: string, fn: () => void) => void;
				};
			}
		).connection;
		connection?.addEventListener?.('change', update);
		return () => {
			showArt = false;
			forcedQuery.removeEventListener('change', update);
			reducedDataQuery.removeEventListener('change', update);
			connection?.removeEventListener?.('change', update);
		};
	});
</script>

{#if showArt}
	<figure
		data-vael-part="header-art"
		data-art={art}
		aria-hidden="true"
		class="pointer-events-none relative shrink-0 overflow-hidden select-none {className}"
	>
		<img
			class="header-art-img"
			src={src.src}
			alt=""
			width={src.width}
			height={src.height}
			loading="lazy"
			decoding="async"
		/>
	</figure>
{/if}

<style>
	.header-art-img {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		object-fit: contain;
		object-position: right bottom;
		/* Edge fade so the ink merges into the header rule with no box. */
		-webkit-mask-image:
			linear-gradient(to top, transparent 0%, black 30%),
			linear-gradient(to right, transparent 0%, black 55%),
			linear-gradient(to bottom, transparent 0%, black 30%),
			linear-gradient(to left, transparent 0%, black 22%);
		mask-image:
			linear-gradient(to top, transparent 0%, black 30%),
			linear-gradient(to right, transparent 0%, black 55%),
			linear-gradient(to bottom, transparent 0%, black 30%),
			linear-gradient(to left, transparent 0%, black 22%);
		-webkit-mask-composite: source-in;
		mask-composite: intersect;
	}
	/* Dark fields: the black ground vanishes over any dark surface. */
	.header-art-img {
		mix-blend-mode: screen;
	}
	/* Light themes: grayscale-inverted ink multiplied over pale surfaces
	   keeps the drawing dark neutral with no hue shift and no box. */
	:global(:root[data-theme='light']) .header-art-img {
		filter: grayscale(1) invert(1);
		mix-blend-mode: multiply;
	}
	@media (prefers-color-scheme: light) {
		:global(:root:not([data-vael-theme])) .header-art-img {
			filter: grayscale(1) invert(1);
			mix-blend-mode: multiply;
		}
	}
	/* Collapse unobtrusively on narrow sizes. */
	@media (max-width: 520px) {
		figure {
			display: none;
		}
	}
	@media (forced-colors: active) {
		figure {
			display: none;
		}
	}
</style>
