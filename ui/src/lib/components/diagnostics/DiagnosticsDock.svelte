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
	import { isInsideSurface, layeredEscape } from '#lib/layered-escape.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.js';
	import * as Sheet from '#lib/components/ui/sheet/index.js';
	import * as Tabs from '#lib/components/ui/tabs/index.js';
	import { ChevronDown, Maximize2, Minimize2, RefreshCw } from '@lucide/svelte';
	import { untrack } from 'svelte';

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

	function openTraceFromError(traceId: string): void {
		// Switching to Traces loads the list via the single load effect;
		// only the detail read is explicit here.
		tab = 'traces';
		void diagnostics.openTrace(traceId);
	}

	function showExampleTrace(traceId: string): void {
		exampleTraceFilter = traceId;
		tab = 'logs';
	}

	/**
	 * Layered Escape: nested popups (Selects, this dock's menu) dismiss
	 * first; the next press closes the sheet — without leaking to panes
	 * behind it. Focus return to the opener is handled by the shell.
	 */
	function handleWindowKeydown(event: KeyboardEvent): void {
		if (!open) return;
		const dockElement = document.querySelector('[data-vael-part="diagnostics-dock"]');
		layeredEscape(event, isInsideSurface(event.target, dockElement), () => {
			open = false;
		});
	}

	// Shared stream ownership (server mode only): the dock is one
	// consumer of the shell's single log connection alongside the full
	// Logs page. Acquire on open, release on close — the connection
	// stops only when the last consumer leaves, and a user pause inside
	// LogDock survives tab switches and close/reopen. Static mode never
	// touches the stream.
	$effect(() => {
		const isOpen = open;
		if (mode === 'server' && isOpen && !wasOpen) untrack(() => logs.acquire());
		else if (mode === 'server' && !isOpen && wasOpen) untrack(() => logs.release());
		wasOpen = isOpen;
	});

	// Single tab-load path: the load effect (untracked controller reads,
	// so payload updates never retrigger it) — no duplicate handler.
	$effect(() => {
		const activeTab = tab;
		if (open && mode === 'server') untrack(() => loadActiveTab(activeTab));
	});
</script>

<!--
	Global diagnostics dock: an overlay over any route, never a
	navigation. The page beneath (editor drafts, chat, focus) is not
	remounted; closing returns focus to the trigger (handled by the
	shell) and releases this surface's share of the server stream with
	entries and the resume cursor intact.
-->
<svelte:window onkeydowncapture={handleWindowKeydown} />

<Sheet.Root bind:open>
	<Sheet.Content
		side="bottom"
		data-vael-part="diagnostics-dock"
		class={expanded
			? 'gap-0 p-0 data-[side=bottom]:h-[92dvh] data-[side=bottom]:max-h-[92dvh]'
			: 'gap-0 p-0 data-[side=bottom]:h-[76dvh] data-[side=bottom]:max-h-[76dvh] sm:data-[side=bottom]:h-[46dvh] sm:data-[side=bottom]:max-h-[46dvh]'}
	>
		<Sheet.Header class="hairline-b shrink-0 px-4 pt-3 pb-2">
			<div class="flex items-center gap-2 pr-10">
				<Sheet.Title>Diagnostics</Sheet.Title>
				<div class="ml-auto flex items-center gap-1">
					<Button
						variant="ghost"
						size="icon-sm"
						class="h-11 min-h-11 min-w-11"
						aria-pressed={expanded}
						aria-label={expanded ? 'Restore diagnostics dock size' : 'Expand diagnostics dock'}
						title={expanded ? 'Restore size' : 'Expand'}
						onclick={() => (expanded = !expanded)}
					>
						{#if expanded}
							<Minimize2 />
						{:else}
							<Maximize2 />
						{/if}
					</Button>
					<DropdownMenu.Root>
						<DropdownMenu.Trigger>
							{#snippet child({ props })}
								<Button variant="ghost" size="sm" class="h-11 min-h-11 px-3" {...props}>
									More
									<ChevronDown />
								</Button>
							{/snippet}
						</DropdownMenu.Trigger>
						<DropdownMenu.Content align="end">
							<DropdownMenu.Item>
								{#snippet child({ props })}
									<Button
										variant="ghost"
										size="sm"
										href="/logs"
										class="w-full justify-start"
										{...props}
									>
										Full Logs page
									</Button>
								{/snippet}
							</DropdownMenu.Item>
							<DropdownMenu.Item>
								{#snippet child({ props })}
									<Button
										variant="ghost"
										size="sm"
										href="/diagnostics"
										class="w-full justify-start"
										{...props}
									>
										Full Diagnostics page
									</Button>
								{/snippet}
							</DropdownMenu.Item>
							{#if mode === 'server' && (tab === 'traces' || tab === 'errors')}
								<DropdownMenu.Item onSelect={() => loadActiveTab(tab)}>
									<RefreshCw />
									Refresh
								</DropdownMenu.Item>
							{/if}
						</DropdownMenu.Content>
					</DropdownMenu.Root>
				</div>
			</div>
			<Sheet.Description class="sr-only">
				{#if mode === 'server'}
					Logs, traces, metrics, and errors from this local server. The page behind stays open;
					closing this dock returns you to it.
				{:else}
					Local activity, traces, and counts from this browser, plus a labelled example log. Nothing
					leaves this browser.
				{/if}
			</Sheet.Description>
		</Sheet.Header>

		<Tabs.Root bind:value={tab} class="flex min-h-0 flex-1 flex-col">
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
					<LogDock
						controller={logs}
						onClose={() => (open = false)}
						class="min-h-0 flex-1"
						compact
					/>
				{:else}
					<div class="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3">
						<div class="flex h-[300px] shrink-0 flex-col">
							<LocalLogView controller={activity} compact />
						</div>
						<div class="flex h-[300px] shrink-0 flex-col">
							<PipelineExampleLogView
								records={exampleRecords}
								traceFilter={exampleTraceFilter}
								onClearTraceFilter={() => (exampleTraceFilter = null)}
								compact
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
