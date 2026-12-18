<script lang="ts">
	import { getContext } from 'svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import ProjectsOverview from '#lib/components/layouts/ProjectsOverview.svelte';
	import { APP_SHELL_CONTEXT, type AppShellContext } from '#lib/shell-context.js';
	import { projectEntries, type ProjectEntry } from '#lib/layouts/projects.js';

	const shell = getContext<AppShellContext | undefined>(APP_SHELL_CONTEXT);
	const entries = $derived(
		shell ? projectEntries(shell.workspace.drafts, shell.workspace.dirtyPaths) : projectEntries()
	);

	async function open(entry: ProjectEntry): Promise<void> {
		if (!shell) return;
		await shell.workspace.openFile(entry.path);
		await goto(resolve('/(app)'));
	}
</script>

<svelte:head>
	<title>Projects overview layout — Fieldnotes</title>
</svelte:head>

<ProjectsOverview {entries} onOpen={open} />
