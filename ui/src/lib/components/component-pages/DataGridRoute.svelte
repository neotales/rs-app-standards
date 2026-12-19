<script lang="ts">
	import DataGrid from '#lib/components/data-grid/DataGrid.svelte';
	import {
		WORK_RECORD_STATUSES,
		createWorkRecords,
		filterWorkRecords,
		formatRowCount,
		type DataGridColumn,
		type DataGridDensity,
		type DataGridMode,
		type WorkRecord,
		type WorkRecordStatus
	} from '#lib/components/data-grid/data-grid.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import * as Select from '#lib/components/ui/select/index.js';
	import { Switch } from '#lib/components/ui/switch/index.js';
	import * as ToggleGroup from '#lib/components/ui/toggle-group/index.js';

	// The shared component header/nav is wired up by the catalogue owner;
	// this page carries its own heading and Index return path meanwhile.

	const COLUMNS: readonly DataGridColumn<WorkRecord>[] = [
		{ id: 'title', header: 'Task', value: (row) => row.title, width: 220 },
		{ id: 'owner', header: 'Owner', value: (row) => row.owner, width: 150 },
		{ id: 'team', header: 'Team', value: (row) => row.team, width: 140 },
		{ id: 'status', header: 'Status', value: (row) => row.status, width: 120 },
		{ id: 'priority', header: 'Priority', value: (row) => row.priority, width: 110 },
		{ id: 'due', header: 'Due', value: (row) => row.due, width: 110 },
		{
			id: 'progress',
			header: 'Progress',
			value: (row) => row.progress,
			format: (row) => `${row.progress}%`,
			width: 100,
			align: 'right'
		},
		{ id: 'id', header: 'Id', value: (row) => row.id, width: 110 }
	];

	const records: readonly WorkRecord[] = createWorkRecords(10_000);

	let mode = $state<DataGridMode>('virtual');
	let density = $state<DataGridDensity>('compact');
	let query = $state('');
	let statusFilter = $state<string>('all');
	let selectedIds = $state<Set<string>>(new Set());

	const filteredRows = $derived(
		filterWorkRecords(
			records,
			query,
			statusFilter === 'all' ? 'all' : (statusFilter as WorkRecordStatus)
		)
	);

	function setMode(value: string): void {
		if (value === 'virtual' || value === 'paged') mode = value;
	}
</script>

<div class="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:py-6" data-vael-part="component-data-grid">
	<div class="mx-auto w-full max-w-6xl space-y-5">
		<div class="flex flex-wrap items-center gap-x-5 gap-y-3">
			<div class="min-w-0 flex-1 space-y-1 max-sm:basis-full">
				<h1 class="text-xl leading-7 font-semibold">Data grid</h1>
				<p class="max-w-xl text-sm leading-6 text-muted-foreground">
					Browse 10,000 work records by scrolling or paging. Sort and filter them, select rows, and
					choose which columns show.
				</p>
			</div>
			<nav aria-label="Component pages" class="flex flex-wrap gap-1">
				<Button variant="ghost" size="sm" href="/components" class="h-11 min-h-11 px-3">
					Index
				</Button>
			</nav>
		</div>

		<p class="text-xs leading-5 text-muted-foreground">
			Sample records created on this page — nothing is sent or stored.
		</p>

		<div class="space-y-4">
			<ToggleGroup.Root
				type="single"
				value={mode}
				onValueChange={setMode}
				aria-label="Grid mode"
				class="justify-start"
			>
				<ToggleGroup.Item value="virtual" class="min-h-11 px-3 sm:min-h-9">
					Scrolling
				</ToggleGroup.Item>
				<ToggleGroup.Item value="paged" class="min-h-11 px-3 sm:min-h-9">Paged</ToggleGroup.Item>
			</ToggleGroup.Root>

			<div class="flex flex-wrap items-end gap-x-4 gap-y-3">
				<div class="min-w-48 flex-1 space-y-1.5 sm:max-w-xs">
					<Label for="data-grid-search">Search records</Label>
					<Input
						id="data-grid-search"
						type="search"
						bind:value={query}
						placeholder="Title, owner, team, or id"
						class="h-11 sm:h-10"
					/>
				</div>
				<div class="space-y-1.5">
					<Label for="data-grid-status-filter">Status</Label>
					<Select.Root type="single" bind:value={statusFilter}>
						<Select.Trigger
							id="data-grid-status-filter"
							class="h-11 min-h-11 w-44 sm:min-h-10"
							aria-label={`Status filter, currently ${statusFilter === 'all' ? 'all statuses' : statusFilter}`}
						>
							<span class="truncate">
								{statusFilter === 'all' ? 'All statuses' : statusFilter}
							</span>
						</Select.Trigger>
						<Select.Content>
							<Select.Item value="all" label="All statuses" class="min-h-11">
								All statuses
							</Select.Item>
							{#each WORK_RECORD_STATUSES as status (status)}
								<Select.Item value={status} label={status} class="min-h-11">
									{status}
								</Select.Item>
							{/each}
						</Select.Content>
					</Select.Root>
				</div>
				<div class="flex min-h-11 items-center gap-2 pb-0.5 sm:min-h-10">
					<Switch
						id="data-grid-compact-density"
						checked={density === 'compact'}
						onCheckedChange={(checked) => (density = checked ? 'compact' : 'comfortable')}
						aria-label="Compact rows"
					/>
					<Label for="data-grid-compact-density">Compact rows</Label>
				</div>
				{#if selectedIds.size > 0}
					<div class="flex min-h-11 items-center gap-2 pb-0.5">
						<p class="text-sm whitespace-nowrap" aria-live="polite">
							{formatRowCount(selectedIds.size)} selected
						</p>
						<Button
							type="button"
							variant="ghost"
							size="sm"
							class="min-h-11 px-2 sm:min-h-9"
							onclick={() => (selectedIds = new Set())}
						>
							Clear selection
						</Button>
					</div>
				{/if}
			</div>

			<p class="text-xs leading-5 text-muted-foreground">
				{formatRowCount(filteredRows.length)} of {formatRowCount(records.length)} records shown. Arrow
				keys move between cells; Space selects the row.
			</p>

			<DataGrid
				label="Work records"
				columns={COLUMNS}
				rows={filteredRows}
				getRowId={(row) => row.id}
				rowLabel={(row) => `${row.title}, ${row.owner}`}
				bind:mode
				bind:density
				bind:selectedIds
			/>
		</div>
	</div>
</div>
