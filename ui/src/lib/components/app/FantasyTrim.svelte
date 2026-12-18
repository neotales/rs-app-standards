<script lang="ts">
	import { fantasyScene, type FantasySpot } from '#lib/fantasy-scenes.js';

	interface Props {
		/** Effective theme ID, or null (renders nothing). */
		themeId: string | null;
		/** Whether art files may be fetched (shell data/forced gates). */
		artEnabled?: boolean;
		/** Bounded slot to fill. */
		spot: FantasySpot;
	}

	let { themeId, artEnabled = true, spot }: Props = $props();

	const scene = $derived(artEnabled ? fantasyScene(spot, themeId) : undefined);
</script>

<!--
	One Fantasy Christmas narrative scene in its single bounded slot.
	Decorative only: aria-hidden, pointer-transparent for the floating
	slots, rendered at native 120px width with no cropping or upscaling,
	and seated clear of text and controls. Renders nothing for any other
	theme or when art is gated off (no request is made).
-->
{#if scene && spot === 'sheet-spot'}
	<div data-vael-part="fantasy-sheet-spot" class="flex shrink-0 justify-end px-4 pt-2 pb-1">
		<img
			src={scene.src}
			alt=""
			width={scene.width}
			height={scene.height}
			loading="lazy"
			decoding="async"
			aria-hidden="true"
			class="pointer-events-none select-none"
		/>
	</div>
{:else if scene}
	<img
		data-vael-part="fantasy-trim"
		data-vael-spot={spot}
		src={scene.src}
		alt=""
		width={scene.width}
		height={scene.height}
		loading="lazy"
		decoding="async"
		aria-hidden="true"
		class="fantasy-img pointer-events-none absolute select-none"
	/>
{/if}

<style>
	.fantasy-img[data-vael-spot='panel-spot'] {
		top: -2rem;
		right: 0.5rem;
		width: 120px;
		height: auto;
	}
	.fantasy-img[data-vael-spot='pocket'] {
		right: 0.5rem;
		bottom: 3.9rem;
		width: 120px;
		height: auto;
	}
	.fantasy-img[data-vael-spot='pocket-high'] {
		right: 0.5rem;
		bottom: calc(3.9rem + 104px);
		width: 120px;
		height: auto;
	}
	@media (max-height: 640px) {
		.fantasy-img[data-vael-spot='pocket-high'] {
			display: none;
		}
	}
</style>
