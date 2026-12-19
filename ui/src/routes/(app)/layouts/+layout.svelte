<script lang="ts">
	import { Button } from '#lib/components/ui/button/index.js';
	import { Columns2, Compass, LayoutGrid } from '@lucide/svelte';
	import { page } from '$app/state';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();

	const pathname = $derived(page.url.pathname);

	const choices = [
		{ href: '/layouts/overview', label: 'Overview', icon: LayoutGrid },
		{ href: '/layouts/explorer', label: 'Explorer', icon: Compass },
		{ href: '/layouts/workbench', label: 'Workbench', icon: Columns2 }
	] as const;
</script>

<!--
	Desktop view switching lives in the shell top bar (single switcher, no
	second sidebar); this row is the narrow-screen equivalent only.
-->
<div class="flex min-h-0 flex-1 flex-col" data-vael-part="layouts-shell">
	<nav aria-label="Layouts views" class="hairline-b flex gap-1 overflow-x-auto px-3 py-2 md:hidden">
		{#each choices as choice (choice.href)}
			{@const Icon = choice.icon}
			{@const active = pathname === choice.href}
			<Button
				variant={active ? 'secondary' : 'ghost'}
				size="sm"
				href={choice.href}
				class="min-h-11 shrink-0 gap-2 px-3"
				aria-current={active ? 'page' : undefined}
			>
				<Icon />
				{choice.label}
			</Button>
		{/each}
	</nav>
	{@render children()}
</div>
