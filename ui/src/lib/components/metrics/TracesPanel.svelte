<script lang="ts">
	import {
		formatDurationMs,
		shortId,
		spanBars,
		type TraceDetail
	} from '#lib/diagnostics/client.js';
	import { formatMetricsDayTime } from '#lib/metrics/client.js';
	import { formatLogTime, type LogRecord } from '#lib/logs/client.js';
	import type { DiagnosticsController } from '#lib/diagnostics/controller.svelte.js';
	import type { LogViewEntry } from '#lib/logs/controller.svelte.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Separator } from '#lib/components/ui/separator/index.js';
	import * as Table from '#lib/components/ui/table/index.js';

	interface Props {
		controller: DiagnosticsController;
		/**
		 * Current log-view entries, when the host has a log stream loaded.
		 * Linked records are matched by exact trace id only — records
		 * that merely look related are never attached to a trace.
		 */
		logEntries?: LogViewEntry[];
	}

	let { controller, logEntries }: Props = $props();

	const traces = $derived(controller.traces);
	const detail = $derived(controller.detail);
	const bars = $derived(detail ? spanBars(detail.spans) : []);
	const linkedLogs = $derived(
		logEntries === undefined || controller.selectedTraceId === null
			? []
			: logEntries.flatMap((entry) =>
					entry.type === 'log' && entry.record.traceId === controller.selectedTraceId
						? [entry.record]
						: []
				)
	);

	function linkedMessage(record: LogRecord): string {
		const fields = Object.entries(record.fields)
			.map(([key, value]) => ` ${key}=${String(value)}`)
			.join('');
		return `${record.message}${fields}`;
	}

	function outcomeText(statusCode: string, outcome: string): string {
		return statusCode === 'ok' ? 'ok' : outcome === '' ? 'error' : outcome;
	}

	function spanStatusText(span: TraceDetail['spans'][number]): string {
		if (span.statusCode === 'ok') return 'ok';
		return span.statusCodeDetail ?? span.statusCode;
	}
</script>

<section aria-label="Traces" class="pt-2">
	{#if controller.tracesStatus === 'disabled'}
		<div class="space-y-1 py-2 text-sm text-muted-foreground">
			<p>{controller.tracesError ?? 'Traces are not enabled on this server.'}</p>
			<p>The local store is turned on with the metrics settings on the Metrics tab.</p>
		</div>
	{:else if controller.tracesStatus === 'error' && traces === null}
		<p role="alert" class="py-2 text-sm text-[var(--vael-status-danger)]">
			{controller.tracesError ?? 'Traces could not be loaded.'}
		</p>
	{:else if traces === null}
		<p class="py-2 text-sm text-muted-foreground">Loading traces…</p>
	{:else if traces.traces.length === 0}
		<p class="py-2 text-sm text-muted-foreground">
			No traces recorded yet. A trace appears here after a chat turn finishes.
		</p>
	{:else}
		{#if controller.tracesError !== null}
			<div
				role="alert"
				class="mb-2 bg-[var(--vael-status-danger-tint)] px-2 py-1.5 text-xs text-[var(--vael-status-danger)]"
			>
				{controller.tracesError}
			</div>
		{/if}
		<Table.Root aria-label="Traces">
			<Table.Header>
				<Table.Row>
					<Table.Head scope="col">Trace</Table.Head>
					<Table.Head scope="col">Started</Table.Head>
					<Table.Head scope="col" class="text-right">Duration</Table.Head>
					<Table.Head scope="col">Outcome</Table.Head>
					<Table.Head scope="col" class="text-right">Spans</Table.Head>
					<Table.Head scope="col" class="text-right">Errors</Table.Head>
				</Table.Row>
			</Table.Header>
			<Table.Body>
				{#each traces.traces as trace (trace.traceId)}
					<Table.Row>
						<Table.Cell>
							<Button
								variant="ghost"
								size="sm"
								class="h-auto min-h-11 justify-start px-2 font-mono text-xs"
								aria-label={`View trace ${shortId(trace.traceId)}`}
								aria-current={controller.selectedTraceId === trace.traceId ? 'true' : undefined}
								title={trace.traceId}
								onclick={() => void controller.openTrace(trace.traceId)}
							>
								{shortId(trace.traceId)}
							</Button>
						</Table.Cell>
						<Table.Cell class="whitespace-normal tabular-nums">
							{formatMetricsDayTime(trace.startAtMs)}
						</Table.Cell>
						<Table.Cell class="text-right whitespace-normal tabular-nums">
							{formatDurationMs(trace.durationMs)}
						</Table.Cell>
						<Table.Cell class="[overflow-wrap:anywhere] whitespace-normal">
							{outcomeText(trace.statusCode, trace.outcome)}
						</Table.Cell>
						<Table.Cell class="text-right tabular-nums">{trace.spanCount}</Table.Cell>
						<Table.Cell class="text-right tabular-nums">{trace.errorCount}</Table.Cell>
					</Table.Row>
				{/each}
			</Table.Body>
		</Table.Root>

		{#if controller.selectedTraceId !== null}
			<Separator class="my-4" />
			<section aria-label="Trace detail" class="pt-1">
				<h3 class="text-sm font-semibold">
					Trace <span class="font-mono text-xs font-normal" title={controller.selectedTraceId}>
						{shortId(controller.selectedTraceId)}
					</span>
				</h3>
				{#if controller.detailStatus === 'loading'}
					<p class="py-2 text-sm text-muted-foreground">Loading trace detail…</p>
				{:else if controller.detailStatus === 'error' || controller.detailStatus === 'disabled'}
					<p role="alert" class="py-2 text-sm text-[var(--vael-status-danger)]">
						{controller.detailError ?? 'This trace could not be loaded.'}
					</p>
				{:else if detail !== null}
					<p class="pt-1 text-xs text-muted-foreground">
						{detail.spans.length} spans · duration {formatDurationMs(
							detail.spans[0]?.durationMs ?? 0
						)}
					</p>

					<div class="space-y-1 pt-2" aria-hidden="true">
						{#each bars as bar (bar.span.spanId)}
							<div class="flex items-center gap-2">
								<span
									class="w-28 shrink-0 truncate text-xs {bar.span.parentSpanId !== null
										? 'pl-4'
										: ''}"
								>
									{bar.span.name}
								</span>
								<span class="relative h-3 min-w-0 flex-1 bg-[var(--vael-bg-sunken)]">
									<span
										class="absolute top-0 h-full"
										style="left:{bar.leftPct}%;width:{bar.widthPct}%;background:{bar.span
											.statusCode === 'error'
											? 'var(--vael-status-danger)'
											: 'var(--vael-chart-1)'}"
									></span>
								</span>
							</div>
						{/each}
					</div>

					<Table.Root aria-label="Trace spans" class="mt-2">
						<Table.Header>
							<Table.Row>
								<Table.Head scope="col">Span</Table.Head>
								<Table.Head scope="col">Kind</Table.Head>
								<Table.Head scope="col" class="text-right">Offset</Table.Head>
								<Table.Head scope="col" class="text-right">Duration</Table.Head>
								<Table.Head scope="col">Status</Table.Head>
							</Table.Row>
						</Table.Header>
						<Table.Body>
							{#each bars as bar (bar.span.spanId)}
								<Table.Row>
									<Table.Cell
										class="font-medium whitespace-normal {bar.span.parentSpanId !== null
											? 'pl-6'
											: ''}"
									>
										{bar.span.name}
									</Table.Cell>
									<Table.Cell>{bar.span.kind}</Table.Cell>
									<Table.Cell class="text-right whitespace-normal tabular-nums">
										+{formatDurationMs(bar.offsetMs)}
									</Table.Cell>
									<Table.Cell class="text-right whitespace-normal tabular-nums">
										{formatDurationMs(bar.span.durationMs)}
									</Table.Cell>
									<Table.Cell class="[overflow-wrap:anywhere] whitespace-normal">
										{spanStatusText(bar.span)}
									</Table.Cell>
								</Table.Row>
							{/each}
						</Table.Body>
					</Table.Root>

					<h4 class="pt-3 text-sm font-medium">Baggage</h4>
					{#if Object.keys(detail.baggage).length === 0}
						<p class="py-1 text-sm text-muted-foreground">No baggage recorded for this trace.</p>
					{:else}
						<dl class="grid grid-cols-[max-content_1fr] gap-x-3 py-1 text-sm">
							{#each Object.entries(detail.baggage) as [key, value] (key)}
								<dt class="font-mono text-xs">{key}</dt>
								<dd class="[overflow-wrap:anywhere]">{value}</dd>
							{/each}
						</dl>
					{/if}

					<h4 class="pt-3 text-sm font-medium">Linked errors</h4>
					{#if detail.errors.length === 0}
						<p class="py-1 text-sm text-muted-foreground">No errors for this trace.</p>
					{:else}
						<Table.Root aria-label="Trace errors">
							<Table.Header>
								<Table.Row>
									<Table.Head scope="col">Time</Table.Head>
									<Table.Head scope="col">Code</Table.Head>
									<Table.Head scope="col">Message</Table.Head>
								</Table.Row>
							</Table.Header>
							<Table.Body>
								{#each detail.errors as error (error.id)}
									<Table.Row>
										<Table.Cell class="whitespace-normal tabular-nums">
											{formatMetricsDayTime(error.atMs)}
										</Table.Cell>
										<Table.Cell class="[overflow-wrap:anywhere] whitespace-normal">
											{error.code}
										</Table.Cell>
										<Table.Cell class="[overflow-wrap:anywhere] whitespace-normal">
											{error.message}
										</Table.Cell>
									</Table.Row>
								{/each}
							</Table.Body>
						</Table.Root>
					{/if}

					{#if logEntries !== undefined}
						<h4 class="pt-3 text-sm font-medium">Linked log records</h4>
						<p class="py-1 text-xs text-muted-foreground">
							Records in the current log view whose trace id matches this trace exactly.
						</p>
						{#if linkedLogs.length === 0}
							<p class="py-1 text-sm text-muted-foreground">
								No records in the current log view share this trace id. Open the Logs tab to load
								the log stream.
							</p>
						{:else}
							<Table.Root aria-label="Linked log records">
								<Table.Header>
									<Table.Row>
										<Table.Head scope="col">Time</Table.Head>
										<Table.Head scope="col">Level</Table.Head>
										<Table.Head scope="col">Source</Table.Head>
										<Table.Head scope="col">Message</Table.Head>
									</Table.Row>
								</Table.Header>
								<Table.Body>
									{#each linkedLogs as record (record.seq)}
										<Table.Row>
											<Table.Cell class="whitespace-normal tabular-nums">
												{formatLogTime(record.tsMs)}
											</Table.Cell>
											<Table.Cell class="font-mono text-xs uppercase">{record.level}</Table.Cell>
											<Table.Cell class="[overflow-wrap:anywhere] whitespace-normal">
												{record.target}
											</Table.Cell>
											<Table.Cell class="[overflow-wrap:anywhere] whitespace-normal">
												{linkedMessage(record)}
											</Table.Cell>
										</Table.Row>
									{/each}
								</Table.Body>
							</Table.Root>
						{/if}
					{/if}
				{/if}
			</section>
		{/if}
	{/if}
</section>
