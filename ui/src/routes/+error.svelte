<script lang="ts">
	import { Button } from '#lib/components/ui/button/index.js';
	import { page } from '$app/state';

	const status = $derived(page.status);
</script>

<main class="flex min-h-dvh flex-col items-start gap-3 bg-background px-4 py-10 text-foreground">
	<h1 class="text-base font-semibold">
		{status === 404 ? 'Page not found' : 'Something went wrong'}
	</h1>
	<p class="max-w-prose text-sm leading-6 text-muted-foreground">
		{#if status === 404}
			This address is not one of the app’s views (Workspace, Logs, Diagnostics, Chat, Appearance).
		{:else}
			The page could not be shown. Your workspace drafts in this browser are untouched.
		{/if}
	</p>
	<Button variant="outline" size="sm" href="/" class="h-11 min-h-11 px-3">Back to workspace</Button>
</main>
