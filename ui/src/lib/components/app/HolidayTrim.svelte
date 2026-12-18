<script lang="ts">
	import { holidayTrimAsset, type HolidayTrimSlot } from '#lib/holiday-trim.js';

	interface Props {
		/** Effective holiday theme ID, or null (renders nothing). */
		themeId: string | null;
		/** Whether trim files may be fetched (shell data/forced gates). */
		artEnabled?: boolean;
		/** Bounded slot to fill; empty slots render nothing. */
		spot: HolidayTrimSlot;
	}

	let { themeId, artEnabled = true, spot: slot }: Props = $props();

	const trim = $derived(artEnabled ? holidayTrimAsset(themeId, slot) : undefined);
	const bgStyle = $derived(
		trim
			? `background-image:url("${trim.src}");background-repeat:repeat-x;background-size:auto 100%;background-position:center bottom;`
			: ''
	);
</script>

<!--
	One localized holiday spot. Decorative only: aria-hidden,
	pointer-transparent, and seated in its reserved slot so it never
	covers text, controls, or focus. Renders nothing when the theme has
	no asset for the slot or art is gated off (no request is made).
-->
{#if trim && slot === 'nav'}
	<div
		data-vael-part="holiday-nav-trim"
		aria-hidden="true"
		class="pointer-events-none absolute right-0 bottom-0 left-0"
		style="{bgStyle}height:{trim.height}px"
	></div>
{:else if trim && slot === 'panel-top'}
	<div
		data-vael-part="holiday-panel-top"
		aria-hidden="true"
		class="pointer-events-none h-3 w-full shrink-0"
		style={bgStyle}
	></div>
{:else if trim}
	<img
		data-vael-part="holiday-trim"
		data-vael-slot={slot}
		src={trim.src}
		alt=""
		width={trim.width}
		height={trim.height}
		loading="lazy"
		decoding="async"
		aria-hidden="true"
		class="trim-img pointer-events-none absolute select-none"
	/>
{/if}

<style>
	.trim-img[data-vael-slot='brand'] {
		top: -0.55rem;
		left: 0;
		width: 2rem;
		height: auto;
	}
	.trim-img[data-vael-slot='panel-spot'] {
		top: 0.85rem;
		right: 0.5rem;
		width: 2.9rem;
		height: 2.9rem;
		object-fit: contain;
		object-position: bottom right;
	}
	.trim-img[data-vael-slot='sheet-spot'] {
		right: 3.4rem;
		bottom: -0.25rem;
		width: 3rem;
		height: 3rem;
		object-fit: contain;
		object-position: bottom right;
	}
	/* Card-edge spots live in the navigator pocket stack (empty lower
	   space), never over view-panel controls. */
	.trim-img[data-vael-slot='card-spot'] {
		right: 0.5rem;
		bottom: 3.9rem;
		width: 2.6rem;
		height: auto;
		object-fit: contain;
	}
	:global(html[data-vael-theme='winter-yuletide']) .trim-img[data-vael-slot='card-spot'] {
		bottom: calc(3.9rem + 78px);
	}
	.trim-img[data-vael-slot='pocket'] {
		right: 0.5rem;
		bottom: 3.9rem;
		width: 4.4rem;
		height: auto;
	}
</style>
