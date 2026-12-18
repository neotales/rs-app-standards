<script lang="ts">
	import { capability, type BackendMode } from '#lib/capability.js';
	import LocalDiagnosticsView from '#lib/components/diagnostics/LocalDiagnosticsView.svelte';
	import MetricsView from '#lib/components/metrics/MetricsView.svelte';
	import type { ActivityController } from '#lib/activity/controller.svelte.js';
	import type { DiagnosticsController } from '#lib/diagnostics/controller.svelte.js';
	import type { MetricsController } from '#lib/metrics/controller.svelte.js';
	import { APP_SHELL_CONTEXT, type AppShellContext } from '#lib/shell-context.js';
	import { getContext, onMount } from 'svelte';

	interface Props {
		/** Server-mode metrics override (tests); defaults to shell context. */
		metrics?: MetricsController;
		/** Server-mode traces/errors override (tests); defaults to shell. */
		diagnostics?: DiagnosticsController;
		/** Static-mode activity override (tests); defaults to shell context. */
		activity?: ActivityController;
		/** Backend mode override (tests); defaults to the build capability. */
		mode?: BackendMode;
		/** Navigate back to the workspace; defaults to shell navigation. */
		onClose?: () => void | Promise<void>;
		/** Unsaved-file count override (tests); defaults to the shell workspace. */
		unsavedCount?: number;
		/** Workspace storage problem override (tests). */
		workspaceStorageProblem?: boolean;
		/** Settings storage problem override (tests). */
		settingsStorageProblem?: boolean;
	}

	let {
		metrics: metricsProp,
		diagnostics: diagnosticsProp,
		activity: activityProp,
		mode: modeProp,
		onClose: onCloseProp,
		unsavedCount,
		workspaceStorageProblem,
		settingsStorageProblem
	}: Props = $props();

	const shell = getContext<AppShellContext | undefined>(APP_SHELL_CONTEXT);
	// svelte-ignore state_referenced_locally
	const effectiveMode: BackendMode = modeProp ?? shell?.mode ?? capability.mode;
	// svelte-ignore state_referenced_locally
	const metrics = metricsProp ?? shell?.metrics;
	// svelte-ignore state_referenced_locally
	const diagnostics = diagnosticsProp ?? shell?.diagnostics;
	// svelte-ignore state_referenced_locally
	const activity = activityProp ?? shell?.activity;

	function goHome(): void | Promise<void> {
		return onCloseProp?.() ?? shell?.goHome();
	}

	onMount(() => {
		// Server mode only: static diagnostics are derived locally and
		// must never touch `/api/*`.
		if (effectiveMode === 'server') void metrics?.refresh();
	});
</script>

<h1 class="sr-only">Diagnostics</h1>

{#if effectiveMode === 'server' && metrics}
	<MetricsView
		controller={metrics}
		{diagnostics}
		logEntries={shell?.logs.entries}
		onBack={goHome}
	/>
{:else if activity}
	<LocalDiagnosticsView
		controller={activity}
		unsavedCount={unsavedCount ?? shell?.workspace.unsavedCount ?? 0}
		workspaceStorageProblem={workspaceStorageProblem ??
			(shell ? shell.workspace.storageError !== null : false)}
		settingsStorageProblem={settingsStorageProblem ??
			(shell ? shell.account.storageError !== null : false)}
		onClose={goHome}
	/>
{/if}
