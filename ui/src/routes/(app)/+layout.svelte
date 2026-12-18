<script lang="ts">
	import AppShell from '#lib/components/app/AppShell.svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();

	const pathname = $derived(page.url.pathname);

	function goHome(): Promise<void> {
		return goto(resolve('/(app)'));
	}
</script>

<AppShell {pathname} onGoHome={goHome}>
	{@render children()}
</AppShell>
