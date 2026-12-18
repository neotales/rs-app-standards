<script lang="ts">
	import { localErrorRows } from '#lib/diagnostics/local-diagnostics.js';
	import { pipelineExampleErrors } from '#lib/logs/pipeline-example.js';
	import type { ActivityController } from '#lib/activity/controller.svelte.js';
	import type { LogRecord } from '#lib/logs/client.js';
	import { formatLogTime } from '#lib/logs/client.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Separator } from '#lib/components/ui/separator/index.js';
	import * as Table from '#lib/components/ui/table/index.js';

	interface Props {
		/** Browser-local activity state owned by the shell. */
		controller: ActivityController;
		/** Example stream records (for the labelled sample-error rows). */
		exampleRecords: LogRecord[];
		/** Shows an example trace in the example log (handled by the dock). */
		onOpenExampleTrace: (traceId: string) => void;
	}

	let { controller, exampleRecords, onOpenExampleTrace }: Props = $props();

	const errors = $derived(localErrorRows(controller.entries));
	const exampleErrors = $derived(pipelineExampleErrors(exampleRecords));
</script>

<section aria-label="Local errors" class="pt-2">
	<p class="text-xs text-muted-foreground">
		Error-level operations recorded in this browser (failed saves and failed or stopped turns).
		Warnings stay on the Logs tab.
	</p>

	{#if errors.length === 0}
		<p class="py-2 text-sm text-muted-foreground">
			No local errors recorded. Failed operations in this browser appear here.
		</p>
	{:else}
		<Table.Root aria-label="Local errors">
			<Table.Header>
				<Table.Row>
					<Table.Head scope="col">Time</Table.Head>
					<Table.Head scope="col">Action</Table.Head>
					<Table.Head scope="col">Result</Table.Head>
				</Table.Row>
			</Table.Header>
			<Table.Body>
				{#each errors as error (error.seq)}
					<Table.Row>
						<Table.Cell class="whitespace-normal tabular-nums">
							{formatLogTime(error.tsMs)}
						</Table.Cell>
						<Table.Cell class="whitespace-normal">{error.label}</Table.Cell>
						<Table.Cell class="whitespace-normal">{error.outcomeLabel ?? 'error'}</Table.Cell>
					</Table.Row>
				{/each}
			</Table.Body>
		</Table.Root>
	{/if}

	<Separator class="my-4" />

	<h3 class="pt-1 text-sm font-semibold">Example pipeline errors</h3>
	<p class="pt-1 text-xs text-muted-foreground">
		Sample errors from the labelled example log only — not real failures in this browser.
	</p>
	<Table.Root aria-label="Example pipeline errors">
		<Table.Header>
			<Table.Row>
				<Table.Head scope="col">Time</Table.Head>
				<Table.Head scope="col">Code</Table.Head>
				<Table.Head scope="col">Message</Table.Head>
				<Table.Head scope="col">Example trace</Table.Head>
			</Table.Row>
		</Table.Header>
		<Table.Body>
			{#each exampleErrors as error, index (index)}
				<Table.Row>
					<Table.Cell class="whitespace-normal tabular-nums">
						{formatLogTime(error.atMs)}
					</Table.Cell>
					<Table.Cell class="[overflow-wrap:anywhere] whitespace-normal">{error.code}</Table.Cell>
					<Table.Cell class="whitespace-normal">{error.message}</Table.Cell>
					<Table.Cell>
						<Button
							variant="ghost"
							size="sm"
							class="h-auto min-h-11 justify-start px-2 font-mono text-xs"
							aria-label={`Show example trace ${error.traceId} in the example log`}
							title={error.traceId}
							onclick={() => onOpenExampleTrace(error.traceId)}
						>
							{error.traceId}
						</Button>
					</Table.Cell>
				</Table.Row>
			{/each}
		</Table.Body>
	</Table.Root>
</section>
