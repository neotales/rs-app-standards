<script lang="ts">
	import { getContext } from 'svelte';
	import ExplorerView from '#lib/components/layouts/ExplorerView.svelte';
	import { APP_SHELL_CONTEXT, type AppShellContext } from '#lib/shell-context.js';
	import { projectEntries } from '#lib/layouts/projects.js';

	const shell = getContext<AppShellContext | undefined>(APP_SHELL_CONTEXT);
	const entries = $derived(
		shell ? projectEntries(shell.workspace.drafts, shell.workspace.dirtyPaths) : projectEntries()
	);
</script>

<svelte:head>
	<title>Explorer layout — Fieldnotes</title>
</svelte:head>

<ExplorerView {entries} />
