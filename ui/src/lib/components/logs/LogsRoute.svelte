<script lang="ts">
	import { capability, type BackendMode } from '#lib/capability.js';
	import LocalLogView from '#lib/components/logs/LocalLogView.svelte';
	import LogDock from '#lib/components/logs/LogDock.svelte';
	import type { ActivityController } from '#lib/activity/controller.svelte.js';
	import type { LogsController } from '#lib/logs/controller.svelte.js';
	import { APP_SHELL_CONTEXT, type AppShellContext } from '#lib/shell-context.js';
	import { getContext, onDestroy, onMount } from 'svelte';

	interface Props {
		/** Server-mode log state override (tests); defaults to shell context. */
		logs?: LogsController;
		/** Static-mode activity override (tests); defaults to shell context. */
		activity?: ActivityController;
		/** Backend mode override (tests); defaults to the build capability. */
		mode?: BackendMode;
		/** Navigate back to the workspace; defaults to shell navigation. */
		onClose?: () => void | Promise<void>;
	}

	let {
		logs: logsProp,
		activity: activityProp,
		mode: modeProp,
		onClose: onCloseProp
	}: Props = $props();

	const shell = getContext<AppShellContext | undefined>(APP_SHELL_CONTEXT);
	// svelte-ignore state_referenced_locally
	const effectiveMode: BackendMode = modeProp ?? shell?.mode ?? capability.mode;
	// svelte-ignore state_referenced_locally
	const logs = logsProp ?? shell?.logs;
	// svelte-ignore state_referenced_locally
	const activity = activityProp ?? shell?.activity;

	function goHome(): void | Promise<void> {
		return onCloseProp?.() ?? shell?.goHome();
	}

	// Shared stream ownership: this page is one consumer of the shell's
	// single connection (the diagnostics dock may be another). The
	// connection stops only when the last consumer releases.
	onMount(() => {
		// Server mode only: a static artifact must never mint a session,
		// probe, or otherwise touch `/api/*`.
		if (effectiveMode === 'server') logs?.acquire();
	});

	onDestroy(() => {
		if (effectiveMode === 'server') logs?.release();
	});
</script>

<h1 class="sr-only">Logs</h1>

{#if effectiveMode === 'server' && logs}
	<LogDock controller={logs} onClose={goHome} class="min-h-0 flex-1" />
{:else if activity}
	<LocalLogView controller={activity} onClose={goHome} />
{/if}
