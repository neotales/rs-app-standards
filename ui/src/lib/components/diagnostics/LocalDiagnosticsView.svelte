<script lang="ts">
	import { activityKindLabel, type ActivityLevel } from '#lib/activity/client.js';
	import type { ActivityController } from '#lib/activity/controller.svelte.js';
	import { formatLogTime } from '#lib/logs/client.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Table from '#lib/components/ui/table/index.js';
	import { ArrowLeft } from '@lucide/svelte';

	interface Props {
		/** Local activity state owned by the shell. */
		controller: ActivityController;
		/** Count of files with unsaved drafts (never a file name). */
		unsavedCount?: number;
		/** Whether saved-files storage reported a problem (code only). */
		workspaceStorageProblem?: boolean;
		/** Whether personal-settings storage reported a problem (code only). */
		settingsStorageProblem?: boolean;
		/** Back to the workspace, when the host provides navigation. */
		onClose?: () => void;
	}

	let {
		controller,
		unsavedCount = 0,
		workspaceStorageProblem = false,
		settingsStorageProblem = false,
		onClose
	}: Props = $props();

	const LEVELS: { level: ActivityLevel; label: string }[] = [
		{ level: 'error', label: 'Error' },
		{ level: 'warn', label: 'Warn' },
		{ level: 'info', label: 'Info' },
		{ level: 'debug', label: 'Debug' }
	];

	const kindCounts = $derived(
		controller
			.countsByKind()
			.map((row) => ({ ...row, label: activityKindLabel(row.kind) }))
			.sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
	);
	const lastTime = $derived(
		controller.lastTsMs !== null ? formatLogTime(controller.lastTsMs) : null
	);

	function health(problem: boolean): string {
		return problem ? 'Problem reported' : 'OK';
	}
</script>

<section
	id="local-diagnostics-view"
	data-vael-part="diagnostics"
	aria-label="Local diagnostics"
	class="flex min-h-0 flex-1 flex-col bg-background"
>
	<div class="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 px-3 pt-3 pb-2">
		{#if onClose}
			<Button variant="ghost" size="sm" class="h-11 min-h-11 px-3" onclick={onClose}>
				<ArrowLeft />
				Back
			</Button>
		{/if}
		<div class="min-w-0">
			<h2 class="text-sm font-semibold">Local diagnostics</h2>
			<p class="text-xs text-muted-foreground">
				Derived on this device from the browser-local activity log. This static preview has no
				server, so there are no server metrics, traces, or errors to show.
			</p>
		</div>
	</div>

	<div class="min-h-0 flex-1 overflow-y-auto px-3 pb-4">
		<p class="pb-2 text-xs text-muted-foreground" aria-live="polite">
			Static preview · no server · {controller.entries.length}
			{controller.entries.length === 1 ? 'activity entry' : 'activity entries'} stored
			{#if lastTime !== null}
				· last activity at {lastTime}
			{/if}
			· {unsavedCount}
			{unsavedCount === 1 ? 'file has' : 'files have'} unsaved changes
		</p>

		<Table.Root aria-label="Local activity by action">
			<Table.Header>
				<Table.Row>
					<Table.Head scope="col">Action</Table.Head>
					<Table.Head scope="col" class="text-right">Count</Table.Head>
				</Table.Row>
			</Table.Header>
			<Table.Body>
				{#each kindCounts as row (row.kind)}
					<Table.Row>
						<Table.Cell class="whitespace-normal">{row.label}</Table.Cell>
						<Table.Cell class="text-right tabular-nums">{row.count}</Table.Cell>
					</Table.Row>
				{/each}
			</Table.Body>
		</Table.Root>

		<h3 class="pt-4 pb-1 text-sm font-semibold">By level</h3>
		<Table.Root aria-label="Local activity by level">
			<Table.Header>
				<Table.Row>
					<Table.Head scope="col">Level</Table.Head>
					<Table.Head scope="col" class="text-right">Count</Table.Head>
				</Table.Row>
			</Table.Header>
			<Table.Body>
				{#each LEVELS as row (row.level)}
					<Table.Row>
						<Table.Cell class="whitespace-normal">{row.label}</Table.Cell>
						<Table.Cell class="text-right tabular-nums">
							{controller.countByLevel(row.level)}
						</Table.Cell>
					</Table.Row>
				{/each}
			</Table.Body>
		</Table.Root>

		<h3 class="pt-4 pb-1 text-sm font-semibold">Browser storage</h3>
		<Table.Root aria-label="Browser storage health">
			<Table.Header>
				<Table.Row>
					<Table.Head scope="col">Store</Table.Head>
					<Table.Head scope="col">Status</Table.Head>
				</Table.Row>
			</Table.Header>
			<Table.Body>
				<Table.Row>
					<Table.Cell class="whitespace-normal">Local activity log</Table.Cell>
					<Table.Cell>{health(controller.storageError !== null)}</Table.Cell>
				</Table.Row>
				<Table.Row>
					<Table.Cell class="whitespace-normal">Saved files</Table.Cell>
					<Table.Cell>{health(workspaceStorageProblem)}</Table.Cell>
				</Table.Row>
				<Table.Row>
					<Table.Cell class="whitespace-normal">Personal settings</Table.Cell>
					<Table.Cell>{health(settingsStorageProblem)}</Table.Cell>
				</Table.Row>
			</Table.Body>
		</Table.Root>

		<p class="pt-3 text-xs text-muted-foreground">
			Counts are derived from the bounded local log on the Logs view. They describe this browser
			profile only, never leave the device, and are cleared with that log.
		</p>
	</div>
</section>
