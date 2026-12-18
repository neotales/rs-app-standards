<script lang="ts">
	import { getContext } from 'svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import ExplorerView from '#lib/components/layouts/ExplorerView.svelte';
	import { APP_SHELL_CONTEXT, type AppShellContext } from '#lib/shell-context.js';
	import { projectEntries } from '#lib/layouts/projects.js';

	const shell = getContext<AppShellContext | undefined>(APP_SHELL_CONTEXT);
	const entries = $derived(
		shell ? projectEntries(shell.workspace.drafts, shell.workspace.dirtyPaths) : projectEntries()
	);

	/**
	 * Open a file in the persistent Editor (`/`). The shell workspace
	 * controller switches the active file without discarding any
	 * draft, then client-side navigation shows the Editor — no
	 * reload, so drafts, caret, and undo history survive.
	 */
	async function openInEditor(path: string): Promise<void> {
		if (!shell) return;
		await shell.workspace.openFile(path);
		await goto(resolve('/(app)'));
	}
</script>

<svelte:head>
	<title>Explorer layout — Fieldnotes</title>
</svelte:head>

<ExplorerView
	{entries}
	activePath={shell?.workspace.activePath ?? null}
	onOpenFile={shell ? openInEditor : undefined}
/>
