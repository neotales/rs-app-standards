<script lang="ts">
	interface Props {
		/** Object URL of the re-encoded personal background, or null. */
		src: string | null;
		/** Image strength, percent (0–30). Applied to the image only. */
		opacityPercent: number;
		/** Whether the shell gates currently allow the backdrop to show. */
		visible: boolean;
	}

	let { src, opacityPercent, visible }: Props = $props();

	const shown = $derived(visible && src !== null);
</script>

<!--
	Personal background backdrop: a theme-independent decorative layer
	owned by the shell. It sits behind the header, panels, and views;
	the panels keep their own (translucent-mixed) token surfaces under
	text and controls, so content stays readable while the image shows
	in the surrounding and empty space. Only the image carries
	opacity — never an ancestor — so no control is dimmed with it.
	Static, pointer-transparent, and aria-hidden: it conveys nothing.
-->
{#if shown}
	<div
		data-vael-part="personal-background"
		aria-hidden="true"
		class="pointer-events-none absolute inset-0 overflow-hidden"
	>
		<img
			{src}
			alt=""
			decoding="async"
			class="h-full w-full object-cover"
			style="opacity: {opacityPercent / 100}"
		/>
	</div>
{/if}
