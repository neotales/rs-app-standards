<script lang="ts">
	import { getContext } from 'svelte';
	import WorkbenchView from '#lib/components/layouts/WorkbenchView.svelte';
	import { APP_SHELL_CONTEXT, type AppShellContext } from '#lib/shell-context.js';
	import { projectEntries } from '#lib/layouts/projects.js';

	const shell = getContext<AppShellContext | undefined>(APP_SHELL_CONTEXT);
	const entries = $derived(
		shell ? projectEntries(shell.workspace.drafts, shell.workspace.dirtyPaths) : projectEntries()
	);
	const activity = $derived(shell ? [...shell.activity.entries].reverse() : []);

	async function select(path: string): Promise<void> {
		if (!shell) return;
		await shell.workspace.openFile(path);
	}
</script>

<svelte:head>
	<title>Workbench layout — Fieldnotes</title>
</svelte:head>

<WorkbenchView
	{entries}
	selectedPath={shell?.workspace.activePath ?? entries[0]?.path ?? ''}
	{activity}
	onSelect={select}
/>
