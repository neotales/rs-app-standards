<script lang="ts">
	import { themeScene } from '#lib/theme-scenes.js';
	import { cn } from '#lib/utils.js';

	interface Props {
		/** Effective expressive theme ID, or null when the theme has no art. */
		themeId: string | null;
		/**
		 * Which art surface to render: the masthead `backdrop` panorama
		 * behind the header sign, the navigator-foot `rail` companion crop,
		 * the Appearance-page `panorama`, or the `companion` close-up.
		 */
		variant: 'backdrop' | 'rail' | 'panorama' | 'companion';
		/** Whether art files may be fetched (data-saving gates, from the shell). */
		artEnabled?: boolean;
		/** Extra classes for the art container. */
		class?: string;
		/** Hook override for the rendered element. */
		part?: string;
	}

	let { themeId, variant, artEnabled = true, class: className, part }: Props = $props();

	const scene = $derived(themeId === null ? undefined : themeScene(themeId));
	// Spot-only themes (no sceneSrc, e.g. Storybook) never emit a backdrop
	// or a navigator rail: their close-up shows once as a localized spot.
	// The Appearance panorama preview falls back to that close-up,
	// contained, rather than a cropped banner.
	const src = $derived(
		!artEnabled || scene === undefined
			? undefined
			: variant === 'companion'
				? scene.hearthSrc
				: variant === 'rail'
					? scene.sceneSrc === undefined
						? undefined
						: scene.hearthSrc
					: variant === 'backdrop'
						? scene.sceneSrc
						: (scene.sceneSrc ?? scene.hearthSrc)
	);
	const spotPanorama = $derived(
		variant === 'panorama' && scene !== undefined && scene.sceneSrc === undefined
	);
	const pixelated = $derived(themeId === 'pixel-chronicle');
	const defaultPart = $derived(
		variant === 'backdrop'
			? 'theme-backdrop'
			: variant === 'rail'
				? 'theme-rail'
				: variant === 'panorama'
					? 'theme-panorama'
					: 'theme-hearth'
	);
</script>

<!--
	Decorative whole-theme art, emitted only for the effective expressive
	theme when art is allowed, so no other theme's files are ever requested
	and gated-off sessions request nothing. Decorative only: aria-hidden,
	never carrying information or text. The backdrop sits behind the
	masthead sign and controls (with a CSS scrim keeping text legible);
	the rail crop is flush to the foot of the navigator panel; the
	companion fills a reserved art-only slot. All art is static.
-->
{#if src}
	{#if variant === 'backdrop'}
		<div
			data-vael-part={part ?? defaultPart}
			data-vael-theme-art={themeId}
			aria-hidden="true"
			class={cn('pointer-events-none absolute inset-0 overflow-hidden', className)}
		>
			<img
				{src}
				alt=""
				width={scene?.sceneWidth ?? 1440}
				height="420"
				fetchpriority="low"
				decoding="async"
				class="h-full w-full object-contain object-[50%_42%] {pixelated
					? 'image-rendering-pixelated'
					: ''}"
			/>
		</div>
	{:else if variant === 'rail'}
		<div
			data-vael-part={part ?? defaultPart}
			data-vael-theme-art={themeId}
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
				class="h-full w-full object-cover object-[50%_62%] {pixelated
					? 'image-rendering-pixelated'
					: ''}"
			/>
		</div>
	{:else if variant === 'panorama'}
		<div
			data-vael-part={part ?? defaultPart}
			data-vael-theme-art={themeId}
			aria-hidden="true"
			class={cn('overflow-hidden', className)}
		>
			<img
				{src}
				alt=""
				width={spotPanorama ? 400 : (scene?.sceneWidth ?? 1440)}
				height={spotPanorama ? 360 : 420}
				loading="lazy"
				decoding="async"
				class="h-full w-full {spotPanorama
					? 'object-contain'
					: 'object-cover object-[50%_38%]'} {pixelated ? 'image-rendering-pixelated' : ''}"
			/>
		</div>
	{:else}
		<div
			data-vael-part={part ?? defaultPart}
			data-vael-theme-art={themeId}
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
