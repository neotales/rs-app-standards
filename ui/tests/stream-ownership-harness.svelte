<script lang="ts">
	import DiagnosticsDock from '#lib/components/diagnostics/DiagnosticsDock.svelte';
	import LogsRoute from '#lib/components/logs/LogsRoute.svelte';
	import type { ActivityController } from '#lib/activity/controller.svelte.js';
	import type { DiagnosticsController } from '#lib/diagnostics/controller.svelte.js';
	import type { LogsController } from '#lib/logs/controller.svelte.js';
	import type { MetricsController } from '#lib/metrics/controller.svelte.js';

	interface Props {
		logs: LogsController;
		metrics: MetricsController;
		diagnostics: DiagnosticsController;
		activity: ActivityController;
		/** Whether the full /logs route surface is mounted. */
		showRoute?: boolean;
		/** Whether the diagnostics dock sheet is open. */
		dockOpen?: boolean;
	}

	let {
		logs,
		metrics,
		diagnostics,
		activity,
		showRoute = true,
		dockOpen = $bindable(false)
	}: Props = $props();
</script>

{#if showRoute}
	<LogsRoute {logs} {activity} mode="server" />
{/if}

<DiagnosticsDock
	bind:open={dockOpen}
	tab="logs"
	mode="server"
	{logs}
	{metrics}
	{diagnostics}
	{activity}
/>
