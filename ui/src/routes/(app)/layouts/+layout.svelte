<script lang="ts">
	import { getContext } from 'svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { APP_SHELL_CONTEXT, type AppShellContext } from '#lib/shell-context.js';
	import { Columns2, Compass, LayoutGrid, Settings } from '@lucide/svelte';
	import { page } from '$app/state';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();

	const shell = getContext<AppShellContext | undefined>(APP_SHELL_CONTEXT);

	const pathname = $derived(page.url.pathname);

	const choices = [
		{ href: '/layouts/overview', label: 'Overview', icon: LayoutGrid },
		{ href: '/layouts/explorer', label: 'Explorer', icon: Compass },
		{ href: '/layouts/workbench', label: 'Workbench', icon: Columns2 }
	] as const;
</script>

<div class="flex min-h-0 flex-1" data-vael-part="layouts-shell">
	<aside
		data-vael-part="contextual-pane"
		aria-label="Layouts views"
		class="hairline-r hidden w-[232px] shrink-0 flex-col bg-[var(--vael-bg-sunken)] md:flex"
	>
		<nav aria-label="Layouts views" class="flex flex-col gap-1 px-3 py-3">
			{#each choices as choice (choice.href)}
				{@const Icon = choice.icon}
				{@const active = pathname === choice.href}
				<Button
					variant={active ? 'secondary' : 'ghost'}
					size="sm"
					href={choice.href}
					class="h-11 min-h-11 justify-start gap-2 px-2"
					aria-current={active ? 'page' : undefined}
				>
					<Icon />
					{choice.label}
				</Button>
			{/each}
		</nav>
		<div class="hairline-t mt-auto p-2">
			{#if shell}
				<Button
					id="layouts-global-settings-cog"
					variant="ghost"
					size="sm"
					class="h-11 min-h-11 w-full justify-start gap-2 px-2"
					aria-label="Global settings"
					onclick={() => shell.openGlobalSettings()}
				>
					<Settings />
					Global settings
				</Button>
			{:else}
				<Button
					variant="ghost"
					size="sm"
					href="/appearance"
					class="h-11 min-h-11 w-full justify-start gap-2 px-2"
					aria-label="Global settings"
				>
					<Settings />
					Global settings
				</Button>
			{/if}
		</div>
	</aside>

	<div class="flex min-h-0 min-w-0 flex-1 flex-col">
		<nav
			aria-label="Layouts views"
			class="hairline-b flex gap-1 overflow-x-auto px-3 py-2 md:hidden"
		>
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
</div>
