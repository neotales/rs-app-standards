<script lang="ts">
	import ComponentsNav from '#lib/components/component-pages/ComponentsNav.svelte';
	import { page } from '$app/state';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();

	const pathname = $derived(page.url.pathname);
</script>

<!--
	The one persistent component-pages nav: rendered here, above the
	route content and outside each page's own scrolling, variable-width
	container, so the nav never moves when the active page changes.
	Pages keep their own content widths and header actions below it.
-->
<div class="flex min-h-0 flex-1 flex-col" data-vael-part="components-layout">
	<ComponentsNav {pathname} />
	{@render children()}
</div>
