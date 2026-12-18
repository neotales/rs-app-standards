<script lang="ts">
	import { localActivityCounts } from '#lib/diagnostics/local-diagnostics.js';
	import type { ActivityController } from '#lib/activity/controller.svelte.js';
	import { formatLogTime } from '#lib/logs/client.js';
	import * as Table from '#lib/components/ui/table/index.js';

	interface Props {
		/** Browser-local activity state owned by the shell. */
		controller: ActivityController;
	}

	let { controller }: Props = $props();

	const counts = $derived(localActivityCounts(controller.entries));
	const lastTime = $derived(
		controller.lastTsMs !== null ? formatLogTime(controller.lastTsMs) : null
	);
</script>

<section aria-label="Local metrics" class="pt-2">
	<p class="text-xs text-muted-foreground" aria-live="polite">
		Derived on this device from the bounded local activity log: {counts.total}
		{counts.total === 1 ? 'entry' : 'entries'}
		{#if lastTime !== null}
			· last activity at {lastTime}
		{/if}. This static preview has no server series to chart.
	</p>

	{#if counts.total === 0}
		<p class="py-2 text-sm text-muted-foreground">
			No local activity recorded yet. Counts appear here after actions in this browser.
		</p>
	{:else}
		<h3 class="pt-3 text-sm font-semibold">By action</h3>
		<Table.Root aria-label="Local activity by action">
			<Table.Header>
				<Table.Row>
					<Table.Head scope="col">Action</Table.Head>
					<Table.Head scope="col" class="text-right">Count</Table.Head>
				</Table.Row>
			</Table.Header>
			<Table.Body>
				{#each counts.byKind as row (row.kind)}
					<Table.Row>
						<Table.Cell class="whitespace-normal">{row.label}</Table.Cell>
						<Table.Cell class="text-right tabular-nums">{row.count}</Table.Cell>
					</Table.Row>
				{/each}
			</Table.Body>
		</Table.Root>

		<h3 class="pt-4 text-sm font-semibold">By level</h3>
		<Table.Root aria-label="Local activity by level">
			<Table.Header>
				<Table.Row>
					<Table.Head scope="col">Level</Table.Head>
					<Table.Head scope="col" class="text-right">Count</Table.Head>
				</Table.Row>
			</Table.Header>
			<Table.Body>
				{#each counts.byLevel as row (row.level)}
					<Table.Row>
						<Table.Cell class="font-mono text-xs uppercase">{row.level}</Table.Cell>
						<Table.Cell class="text-right tabular-nums">{row.count}</Table.Cell>
					</Table.Row>
				{/each}
			</Table.Body>
		</Table.Root>
	{/if}
</section>
