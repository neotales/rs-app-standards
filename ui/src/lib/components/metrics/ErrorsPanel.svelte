<script lang="ts">
	import { shortId } from '#lib/diagnostics/client.js';
	import { formatMetricsDayTime } from '#lib/metrics/client.js';
	import type { DiagnosticsController } from '#lib/diagnostics/controller.svelte.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Table from '#lib/components/ui/table/index.js';

	interface Props {
		controller: DiagnosticsController;
		/** Switches the view to the correlated trace (handled by the parent tab host). */
		onOpenTrace: (traceId: string) => void;
	}

	let { controller, onOpenTrace }: Props = $props();

	const errors = $derived(controller.errors);
</script>

<section aria-label="Errors" class="pt-2">
	{#if controller.errorsStatus === 'disabled'}
		<div class="space-y-1 py-2 text-sm text-muted-foreground">
			<p>{controller.errorsError ?? 'Errors are not enabled on this server.'}</p>
			<p>The local store is turned on with the metrics settings on the Metrics tab.</p>
		</div>
	{:else if controller.errorsStatus === 'error' && errors === null}
		<p role="alert" class="py-2 text-sm text-[var(--vael-status-danger)]">
			{controller.errorsError ?? 'Errors could not be loaded.'}
		</p>
	{:else if errors === null}
		<p class="py-2 text-sm text-muted-foreground">Loading errors…</p>
	{:else if errors.errors.length === 0}
		<p class="py-2 text-sm text-muted-foreground">
			No errors recorded. Failed and cancelled turns appear here with their stable error code.
		</p>
	{:else}
		{#if controller.errorsError !== null}
			<div
				role="alert"
				class="mb-2 bg-[var(--vael-status-danger-tint)] px-2 py-1.5 text-xs text-[var(--vael-status-danger)]"
			>
				{controller.errorsError}
			</div>
		{/if}
		<Table.Root aria-label="Errors">
			<Table.Header>
				<Table.Row>
					<Table.Head scope="col">Time</Table.Head>
					<Table.Head scope="col">Code</Table.Head>
					<Table.Head scope="col">Message</Table.Head>
					<Table.Head scope="col">Route</Table.Head>
					<Table.Head scope="col">Trace</Table.Head>
				</Table.Row>
			</Table.Header>
			<Table.Body>
				{#each errors.errors as error (error.id)}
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
						<Table.Cell class="[overflow-wrap:anywhere] whitespace-normal">
							{error.route}
						</Table.Cell>
						<Table.Cell>
							<Button
								variant="ghost"
								size="sm"
								class="h-auto min-h-11 justify-start px-2 font-mono text-xs"
								aria-label={`View trace ${shortId(error.traceId)}`}
								title={error.traceId}
								onclick={() => onOpenTrace(error.traceId)}
							>
								{shortId(error.traceId)}
							</Button>
						</Table.Cell>
					</Table.Row>
				{/each}
			</Table.Body>
		</Table.Root>
	{/if}
</section>
