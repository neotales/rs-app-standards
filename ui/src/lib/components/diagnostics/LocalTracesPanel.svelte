<script lang="ts">
	import {
		LOCAL_DIAGNOSTICS_LIMIT,
		localTraceDetail,
		localTraceSummaries
	} from '#lib/diagnostics/local-diagnostics.js';
	import { formatDurationMs, spanBars } from '#lib/diagnostics/client.js';
	import type { ActivityController } from '#lib/activity/controller.svelte.js';
	import { activityKindLabel, activityLevel, activityOutcomeLabel } from '#lib/activity/client.js';
	import { formatLogTime } from '#lib/logs/client.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Separator } from '#lib/components/ui/separator/index.js';
	import * as Table from '#lib/components/ui/table/index.js';

	interface Props {
		/** Browser-local activity state owned by the shell. */
		controller: ActivityController;
	}

	let { controller }: Props = $props();

	const summaries = $derived(localTraceSummaries(controller.entries));
	const total = $derived(controller.entries.length);
	let selectedSeq = $state<number | null>(null);
	const effectiveSeq = $derived(
		selectedSeq ?? controller.entries[controller.entries.length - 1]?.seq ?? null
	);
	const selectedEntry = $derived(
		effectiveSeq === null ? null : (controller.entries.find((e) => e.seq === effectiveSeq) ?? null)
	);
	const detail = $derived(selectedEntry === null ? null : localTraceDetail(selectedEntry));
	const bars = $derived(detail ? spanBars(detail.spans) : []);

	function plainLine(seq: number): string {
		const entry = controller.entries.find((e) => e.seq === seq);
		if (!entry) return '';
		const result = entry.outcome ? ` ${activityOutcomeLabel(entry.outcome)}` : '';
		return `${formatLogTime(entry.tsMs)} ${activityLevel(entry).toUpperCase()} ${activityKindLabel(entry.kind)}${result}`;
	}
</script>

<section aria-label="Local traces" class="pt-2">
	<p class="text-xs text-muted-foreground">
		Traces recorded in this browser: one per local operation, with closed labels only. The local log
		stores completion times, so duration is not recorded — a trace here is a point in time, not a
		measured span.
	</p>

	{#if summaries.length === 0}
		<p class="py-2 text-sm text-muted-foreground">
			No local operations recorded yet. Saving a file, changing a setting, or opening a view records
			one here.
		</p>
	{:else}
		{#if total > summaries.length}
			<p class="pt-1 text-xs text-muted-foreground">
				Showing the newest {summaries.length} of {total} local operations.
			</p>
		{/if}
		<Table.Root aria-label="Local traces">
			<Table.Header>
				<Table.Row>
					<Table.Head scope="col">Trace</Table.Head>
					<Table.Head scope="col">Operation</Table.Head>
					<Table.Head scope="col">Started</Table.Head>
					<Table.Head scope="col">Level</Table.Head>
					<Table.Head scope="col">Result</Table.Head>
				</Table.Row>
			</Table.Header>
			<Table.Body>
				{#each summaries as trace (trace.seq)}
					<Table.Row>
						<Table.Cell>
							<Button
								variant="ghost"
								size="sm"
								class="h-auto min-h-11 justify-start px-2 font-mono text-xs"
								aria-label={`View local trace ${trace.traceId}`}
								aria-current={effectiveSeq === trace.seq ? 'true' : undefined}
								title={trace.traceId}
								onclick={() => (selectedSeq = trace.seq)}
							>
								{trace.traceId}
							</Button>
						</Table.Cell>
						<Table.Cell class="whitespace-normal">{trace.label}</Table.Cell>
						<Table.Cell class="whitespace-normal tabular-nums">
							{formatLogTime(trace.tsMs)}
						</Table.Cell>
						<Table.Cell class="font-mono text-xs uppercase">{trace.level}</Table.Cell>
						<Table.Cell class="whitespace-normal">{trace.outcomeLabel ?? '—'}</Table.Cell>
					</Table.Row>
				{/each}
			</Table.Body>
		</Table.Root>

		{#if detail !== null && selectedEntry !== null}
			<Separator class="my-4" />
			<section aria-label="Local trace detail" class="pt-1">
				<h3 class="text-sm font-semibold">
					Trace <span class="font-mono text-xs font-normal" title={detail.traceId}>
						{detail.traceId}
					</span>
				</h3>
				<p class="pt-1 text-xs text-muted-foreground">
					{activityKindLabel(selectedEntry.kind)} ({selectedEntry.kind}) · recorded at {formatLogTime(
						selectedEntry.tsMs
					)} · duration not recorded locally
				</p>

				<div class="space-y-1 pt-2" aria-hidden="true">
					{#each bars as bar (bar.span.spanId)}
						<div class="flex items-center gap-2">
							<span class="w-28 shrink-0 truncate text-xs">{bar.span.name}</span>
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
				<p class="pt-1 text-xs text-muted-foreground">
					Single recorded operation: the mark is its completion time, because the local log does not
					store a duration.
				</p>

				<Table.Root aria-label="Local trace span" class="mt-2">
					<Table.Header>
						<Table.Row>
							<Table.Head scope="col">Span</Table.Head>
							<Table.Head scope="col" class="text-right">Offset</Table.Head>
							<Table.Head scope="col" class="text-right">Duration</Table.Head>
							<Table.Head scope="col">Status</Table.Head>
						</Table.Row>
					</Table.Header>
					<Table.Body>
						{#each bars as bar (bar.span.spanId)}
							<Table.Row>
								<Table.Cell class="font-medium whitespace-normal">{bar.span.name}</Table.Cell>
								<Table.Cell class="text-right whitespace-normal tabular-nums">
									+{formatDurationMs(bar.offsetMs)}
								</Table.Cell>
								<Table.Cell class="text-right whitespace-normal tabular-nums">
									Not recorded
								</Table.Cell>
								<Table.Cell class="[overflow-wrap:anywhere] whitespace-normal">
									{activityLevel(selectedEntry)}
								</Table.Cell>
							</Table.Row>
						{/each}
					</Table.Body>
				</Table.Root>

				<h4 class="pt-3 text-sm font-medium">Linked local log record</h4>
				<p class="py-1 font-mono text-xs break-words whitespace-pre-wrap select-text">
					{plainLine(selectedEntry.seq)}
				</p>
				<p class="text-xs text-muted-foreground">
					The exact entry this trace was derived from. Showing newest {LOCAL_DIAGNOSTICS_LIMIT} operations
					of {total} stored locally.
				</p>
			</section>
		{/if}
	{/if}
</section>
