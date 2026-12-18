<script lang="ts">
	import { skinOption, type SkinId } from '#lib/account/skins.js';
	import { cn } from '#lib/utils.js';

	interface Props {
		/** Effective skin (already professional when suppressed). */
		skin: SkinId;
		/** Which reserved slot to fill: header frieze or vignette. */
		variant: 'frieze' | 'vignette';
		/** Whether art files may be fetched (Save-Data/2g gate, from the page). */
		artEnabled?: boolean;
		/** Extra classes for the slot container. */
		class?: string;
		/** Hook override (the status-bar slot reports skin-footer-art). */
		part?: string;
	}

	let { skin, variant, artEnabled = true, class: className, part }: Props = $props();

	const option = $derived(skinOption(skin));
	const src = $derived(
		!artEnabled || skin === 'professional'
			? undefined
			: variant === 'frieze'
				? option.friezeSrc
				: option.vignetteSrc
	);
</script>

<!--
	Reserved decorative art slot. The container always keeps its layout
	space when the slot is rendered by the shell; art is only emitted for
	the selected skin when art is allowed, so no other skin's files are
	ever requested. Decorative only: aria-hidden and never carrying
	information or text. Friezes tile horizontally at natural height
	(repeat-x) so wide screens show whole motifs instead of a cropped
	scale-up; vignettes show in full via object-contain.
-->
{#if src}
	{#if variant === 'frieze'}
		<div
			data-vael-part={part ?? 'skin-frieze'}
			data-vael-skin-art={skin}
			aria-hidden="true"
			class={cn('shrink-0 overflow-hidden bg-[var(--vael-bg-sunken)]', className)}
			style="background-image: url({src}); background-repeat: repeat-x; background-position: center; background-size: auto 100%;"
		></div>
	{:else}
		<div
			data-vael-part={part ?? 'skin-vignette'}
			data-vael-skin-art={skin}
			aria-hidden="true"
			class={cn('shrink-0 overflow-hidden bg-[var(--vael-bg-sunken)]', className)}
		>
			<img
				{src}
				alt=""
				width="160"
				height="96"
				loading="lazy"
				decoding="async"
				class="h-full w-full object-contain {skin === 'pixel-chronicle'
					? 'image-rendering-pixelated'
					: ''}"
			/>
		</div>
	{/if}
{/if}
