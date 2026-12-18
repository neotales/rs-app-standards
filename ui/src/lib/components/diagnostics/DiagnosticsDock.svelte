<script lang="ts">
	import type { BackendMode } from '#lib/capability.js';
	import LogDock from '#lib/components/logs/LogDock.svelte';
	import LocalLogView from '#lib/components/logs/LocalLogView.svelte';
	import PipelineExampleLogView from '#lib/components/logs/PipelineExampleLogView.svelte';
	import TracesPanel from '#lib/components/metrics/TracesPanel.svelte';
	import ErrorsPanel from '#lib/components/metrics/ErrorsPanel.svelte';
	import MetricsView from '#lib/components/metrics/MetricsView.svelte';
	import LocalTracesPanel from '#lib/components/diagnostics/LocalTracesPanel.svelte';
	import LocalErrorsPanel from '#lib/components/diagnostics/LocalErrorsPanel.svelte';
	import LocalMetricsPanel from '#lib/components/diagnostics/LocalMetricsPanel.svelte';
	import type { ActivityController } from '#lib/activity/controller.svelte.js';
	import type { DiagnosticsController } from '#lib/diagnostics/controller.svelte.js';
	import type { LogsController } from '#lib/logs/controller.svelte.js';
	import type { MetricsController } from '#lib/metrics/controller.svelte.js';
	import { pipelineExampleRecords } from '#lib/logs/pipeline-example.js';
	import type { LogRecord } from '#lib/logs/client.js';
	import type { DiagnosticsDockTab } from '#lib/shell-context.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Sheet from '#lib/components/ui/sheet/index.js';
	import * as Tabs from '#lib/components/ui/tabs/index.js';
	import { Maximize2, Minimize2, RefreshCw } from '@lucide/svelte';

	interface Props {
		/** Whether the dock sheet is open. */
		open?: boolean;
		/** Active dock tab (last-used tab is kept while the shell lives). */
		tab?: DiagnosticsDockTab;
		/** Build-time backend mode; gates every `/api/*` code path. */
		mode: BackendMode;
		/** Server log stream state (shell-owned; opened only in server mode). */
		logs: LogsController;
		/** Server metrics state (shell-owned). */
		metrics: MetricsController;
		/** Server traces/errors state (shell-owned). */
		diagnostics: DiagnosticsController;
		/** Browser-local activity state (shell-owned; static mode). */
		activity: ActivityController;
		/** Example stream records (tests inject); defaults to the sample set. */
		exampleRecords?: LogRecord[];
	}

	let {
		open = $bindable(false),
		tab = $bindable<DiagnosticsDockTab>('logs'),
		mode,
		logs,
		metrics,
		diagnostics,
		activity,
		exampleRecords: exampleRecordsProp
	}: Props = $props();

	// svelte-ignore state_referenced_locally
	const exampleRecords: LogRecord[] = exampleRecordsProp ?? pipelineExampleRecords(Date.now());

	let exampleTraceFilter = $state<string | null>(null);
	/** Dock height: compact bottom panel by default, expanded for long output. */
	let expanded = $state(false);
	let wasOpen = false;

	/** Loads the active server section (lazy, tab-scoped, like the full page). */
	function loadActiveTab(active: DiagnosticsDockTab): void {
		if (mode !== 'server') return;
		if (active === 'traces') void diagnostics.refreshTraces();
		else if (active === 'errors') void diagnostics.refreshErrors();
		else if (active === 'metrics') void metrics.refresh();
	}

	function handleTabChange(value: string): void {
		tab = value as DiagnosticsDockTab;
		loadActiveTab(tab);
	}

	function openTraceFromError(traceId: string): void {
		tab = 'traces';
		void diagnostics.refreshTraces();
		void diagnostics.openTrace(traceId);
	}

	function showExampleTrace(traceId: string): void {
		exampleTraceFilter = traceId;
		tab = 'logs';
	}

	/**
	 * Escape inside the dock closes only the dock (capture phase, so a
	 * pane behind the sheet — e.g. chat's own Escape-to-home — does not
	 * also fire). Focus return to the opener is handled by the shell.
	 */
	function handleWindowKeydown(event: KeyboardEvent): void {
		if (event.key !== 'Escape' || !open) return;
		const target = event.target as HTMLElement | null;
		if (!target?.closest?.('[data-vael-part="diagnostics-dock"]')) return;
		event.preventDefault();
		event.stopPropagation();
		open = false;
	}

	// Server mode only: opening the dock starts (or resumes) the guarded
	// log stream so trace-linked records can match, and closing pauses
	// it with entries and the resume cursor intact — the same lifecycle
	// as the full Logs page. Static mode never touches the stream.
	$effect(() => {
		const isOpen = open;
		const activeTab = tab;
		if (isOpen && mode === 'server') {
			void logs.open();
			loadActiveTab(activeTab);
		}
		if (!isOpen && wasOpen && mode === 'server') logs.close();
		wasOpen = isOpen;
	});
</script>

<!--
	Global diagnostics dock: an overlay over any route, never a
	navigation. The page beneath (editor drafts, chat, focus) is not
	remounted; closing returns focus to the trigger (handled by the
	shell) and pauses the server stream with its cursor intact.
-->
<svelte:window onkeydowncapture={handleWindowKeydown} />

<Sheet.Root bind:open>
	<Sheet.Content
		side="bottom"
		data-vael-part="diagnostics-dock"
		class={expanded
			? 'gap-0 p-0 data-[side=bottom]:h-[92dvh] data-[side=bottom]:max-h-[92dvh]'
			: 'gap-0 p-0 data-[side=bottom]:h-[68dvh] data-[side=bottom]:max-h-[68dvh] sm:data-[side=bottom]:h-[38dvh] sm:data-[side=bottom]:max-h-[38dvh]'}
	>
		<Sheet.Header class="hairline-b shrink-0 px-4 pt-3 pr-14 pb-2">
			<Sheet.Title>Diagnostics</Sheet.Title>
			<Sheet.Description>
				{#if mode === 'server'}
					Logs, traces, metrics, and errors from this local server. The page behind stays open;
					closing this dock returns you to it.
				{:else}
					Local activity, traces, and counts from this browser, plus a labelled example log. Nothing
					leaves this browser.
				{/if}
			</Sheet.Description>
		</Sheet.Header>

		<div class="flex shrink-0 flex-wrap items-center gap-2 px-4 pb-2">
			<Button variant="ghost" size="sm" class="h-11 min-h-11 px-3" href="/logs">
				Full Logs page
			</Button>
			<Button variant="ghost" size="sm" class="h-11 min-h-11 px-3" href="/diagnostics">
				Full Diagnostics page
			</Button>
			<Button
				variant="ghost"
				size="sm"
				class="ml-auto h-11 min-h-11 px-3"
				aria-pressed={expanded}
				aria-label={expanded ? 'Restore diagnostics dock size' : 'Expand diagnostics dock'}
				title={expanded ? 'Restore size' : 'Expand'}
				onclick={() => (expanded = !expanded)}
			>
				{#if expanded}
					<Minimize2 />
					<span class="hidden sm:inline">Restore</span>
				{:else}
					<Maximize2 />
					<span class="hidden sm:inline">Expand</span>
				{/if}
			</Button>
			{#if mode === 'server' && (tab === 'traces' || tab === 'errors')}
				<Button size="sm" class="h-11 min-h-11 px-3" onclick={() => loadActiveTab(tab)}>
					<RefreshCw />
					Refresh
				</Button>
			{/if}
		</div>

		<Tabs.Root
			bind:value={tab}
			onValueChange={(value: string) => handleTabChange(value)}
			class="flex min-h-0 flex-1 flex-col"
		>
			<div class="shrink-0 px-4 pb-2">
				<Tabs.List aria-label="Diagnostics dock sections" class="h-11 min-h-11 w-full max-w-md">
					<Tabs.Trigger value="logs" class="min-h-11">Logs</Tabs.Trigger>
					<Tabs.Trigger value="traces" class="min-h-11">Traces</Tabs.Trigger>
					<Tabs.Trigger value="metrics" class="min-h-11">Metrics</Tabs.Trigger>
					<Tabs.Trigger value="errors" class="min-h-11">Errors</Tabs.Trigger>
				</Tabs.List>
			</div>

			<Tabs.Content value="logs" class="flex min-h-0 flex-1 flex-col">
				{#if mode === 'server'}
					<LogDock controller={logs} onClose={() => (open = false)} class="min-h-0 flex-1" />
				{:else}
					<div class="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3">
						<div class="flex h-[340px] shrink-0 flex-col">
							<LocalLogView controller={activity} />
						</div>
						<div class="flex h-[340px] shrink-0 flex-col">
							<PipelineExampleLogView
								records={exampleRecords}
								traceFilter={exampleTraceFilter}
								onClearTraceFilter={() => (exampleTraceFilter = null)}
							/>
						</div>
					</div>
				{/if}
			</Tabs.Content>

			<Tabs.Content value="traces" class="min-h-0 flex-1 overflow-y-auto px-3 pb-4">
				{#if mode === 'server'}
					<TracesPanel controller={diagnostics} logEntries={logs.entries} />
				{:else}
					<LocalTracesPanel controller={activity} />
				{/if}
			</Tabs.Content>

			<Tabs.Content value="metrics" class="flex min-h-0 flex-1 flex-col">
				{#if mode === 'server'}
					<MetricsView
						controller={metrics}
						{diagnostics}
						logEntries={logs.entries}
						embedded
						onBack={() => (open = false)}
					/>
				{:else}
					<div class="min-h-0 flex-1 overflow-y-auto px-3 pb-4">
						<LocalMetricsPanel controller={activity} />
					</div>
				{/if}
			</Tabs.Content>

			<Tabs.Content value="errors" class="min-h-0 flex-1 overflow-y-auto px-3 pb-4">
				{#if mode === 'server'}
					<ErrorsPanel controller={diagnostics} onOpenTrace={openTraceFromError} />
				{:else}
					<LocalErrorsPanel
						controller={activity}
						{exampleRecords}
						onOpenExampleTrace={showExampleTrace}
					/>
				{/if}
			</Tabs.Content>
		</Tabs.Root>
	</Sheet.Content>
</Sheet.Root>
