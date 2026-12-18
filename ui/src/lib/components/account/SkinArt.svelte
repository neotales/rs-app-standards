<script lang="ts">
	import { skinOption, type SkinId } from '#lib/account/skins.js';
	import { cn } from '#lib/utils.js';

	interface Props {
		/** Effective skin (already professional when suppressed). */
		skin: SkinId;
		/**
		 * Which art surface to render: the shell `scene` backdrop, the
		 * Appearance-page `panorama`, or the `companion` close-up.
		 */
		variant: 'scene' | 'panorama' | 'companion';
		/** Whether art files may be fetched (data-saving gates, from the shell). */
		artEnabled?: boolean;
		/** Extra classes for the art container. */
		class?: string;
		/** Hook override for the rendered element. */
		part?: string;
	}

	let { skin, variant, artEnabled = true, class: className, part }: Props = $props();

	const option = $derived(skinOption(skin));
	const src = $derived(
		!artEnabled || skin === 'professional'
			? undefined
			: variant === 'companion'
				? option.hearthSrc
				: option.sceneSrc
	);
	const pixelated = $derived(skin === 'pixel-chronicle');
</script>

<!--
	Decorative skin art, emitted only for the selected skin when art is
	allowed, so no other skin's files are ever requested and gated-off
	sessions request nothing. Decorative only: aria-hidden, never
	carrying information or text, and never underneath text — the shell
	scene sits behind opaque work surfaces, the panorama is its own
	block on the Appearance page, and the companion fills a reserved
	art-only slot. All art is static; nothing animates.
-->
{#if src}
	{#if variant === 'scene'}
		<div
			data-vael-part={part ?? 'skin-scene'}
			data-vael-skin-art={skin}
			aria-hidden="true"
			class={cn('pointer-events-none absolute inset-x-0 top-0', className)}
			style="background-image: url({src}); background-repeat: no-repeat; background-position: center top; background-size: 100% auto;"
		></div>
	{:else if variant === 'panorama'}
		<div
			data-vael-part={part ?? 'skin-panorama'}
			data-vael-skin-art={skin}
			aria-hidden="true"
			class={cn('overflow-hidden', className)}
		>
			<img
				{src}
				alt=""
				width="1440"
				height="420"
				decoding="async"
				class="h-full w-full object-cover object-[50%_38%] {pixelated
					? 'image-rendering-pixelated'
					: ''}"
			/>
		</div>
	{:else}
		<div
			data-vael-part={part ?? 'skin-hearth'}
			data-vael-skin-art={skin}
			aria-hidden="true"
			class={cn('overflow-hidden', className)}
		>
			<img
				{src}
				alt=""
				width="400"
				height="360"
				loading="lazy"
				decoding="async"
				class="h-full w-full object-contain object-bottom {pixelated
					? 'image-rendering-pixelated'
					: ''}"
			/>
		</div>
	{/if}
{/if}
