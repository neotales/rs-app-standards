<script lang="ts">
	import DiagnosticsDock from '#lib/components/diagnostics/DiagnosticsDock.svelte';
	import type { ActivityController } from '#lib/activity/controller.svelte.js';
	import type { DiagnosticsController } from '#lib/diagnostics/controller.svelte.js';
	import type { LogsController } from '#lib/logs/controller.svelte.js';
	import type { MetricsController } from '#lib/metrics/controller.svelte.js';

	interface Props {
		logs: LogsController;
		metrics: MetricsController;
		diagnostics: DiagnosticsController;
		activity: ActivityController;
	}

	let { logs, metrics, diagnostics, activity }: Props = $props();

	/** Bubble-phase window Escape count (stands in for a pane behind the dock). */
	let escapesSeen = $state(0);
	let open = $state(true);

	function handleWindowKeydown(event: KeyboardEvent): void {
		if (event.key === 'Escape') escapesSeen += 1;
	}
</script>

<svelte:window onkeydown={handleWindowKeydown} />

<output aria-label="window escapes">{escapesSeen}</output>
<output aria-label="dock open">{open ? 'true' : 'false'}</output>

<DiagnosticsDock bind:open mode="static" {logs} {metrics} {diagnostics} {activity} />
