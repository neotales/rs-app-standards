<script lang="ts">
	interface Props {
		/** Extra classes for sizing/positioning (the mark uses `currentColor`). */
		class?: string;
		/** Accessible name; omit for a decorative mark beside visible text. */
		title?: string;
	}

	let { class: className, title }: Props = $props();
</script>

<!--
	Vaelstan mark: two page planes crossing at the centre and meeting at a
	shared apex, leaving a triangular negative-space fold between them at
	the top. One flat path in `currentColor`, so it stays a crisp monochrome
	V from favicon size (16px) to the masthead.
-->
<svg
	viewBox="0 0 24 24"
	fill="currentColor"
	class={className}
	role={title === undefined ? undefined : 'img'}
	aria-hidden={title === undefined ? true : undefined}
	focusable="false"
>
	{#if title !== undefined}<title>{title}</title>{/if}
	<path d="M2.8 3h6.4L12.9 20.2 12 21zM21.2 3h-6.4L11.1 20.2 12 21z" />
</svg>
