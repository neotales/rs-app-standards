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

	/**
	 * Escape counts at window capture, document bubble, and window bubble.
	 * Each physical press must be seen exactly once at every phase — no
	 * synthetic redispatch and no duplicate delivery.
	 */
	let escapesSeen = $state(0);
	let captureEscapesSeen = $state(0);
	let documentEscapesSeen = $state(0);
	let open = $state(true);

	function handleWindowKeydown(event: KeyboardEvent): void {
		if (event.key === 'Escape') escapesSeen += 1;
	}

	function handleWindowCaptureKeydown(event: KeyboardEvent): void {
		if (event.key === 'Escape') captureEscapesSeen += 1;
	}

	function handleDocumentKeydown(event: KeyboardEvent): void {
		if (event.key === 'Escape') documentEscapesSeen += 1;
	}
</script>

<svelte:window onkeydown={handleWindowKeydown} onkeydowncapture={handleWindowCaptureKeydown} />
<svelte:document onkeydown={handleDocumentKeydown} />

<output aria-label="window escapes">{escapesSeen}</output>
<output aria-label="capture escapes">{captureEscapesSeen}</output>
<output aria-label="document escapes">{documentEscapesSeen}</output>
<output aria-label="dock open">{open ? 'true' : 'false'}</output>

<DiagnosticsDock bind:open mode="static" {logs} {metrics} {diagnostics} {activity} />
