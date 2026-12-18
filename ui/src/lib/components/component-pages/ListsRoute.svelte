<script lang="ts">
	import ComponentPageHeader from './ComponentPageHeader.svelte';
	import {
		ENTRY_STATUS_LABELS,
		filterEntries,
		sampleEntries,
		sortEntries,
		type EntrySortDirection,
		type EntrySortKey,
		type EntryStatus,
		type EntryTab,
		type SampleEntry
	} from './entries.js';
	import { avatarInitials } from '#lib/account/avatars.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
	import * as Avatar from '#lib/components/ui/avatar/index.js';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import { Separator } from '#lib/components/ui/separator/index.js';
	import * as Sheet from '#lib/components/ui/sheet/index.js';
	import * as Table from '#lib/components/ui/table/index.js';
	import * as Tabs from '#lib/components/ui/tabs/index.js';
	import { ArrowDown, ArrowUp, ArrowUpDown, MoreHorizontal } from '@lucide/svelte';

	interface Props {
		/** Theme value/onChange overrides (tests); default to the shell. */
		themeValue?: string;
		onThemeChange?: (value: string) => void;
	}

	let { themeValue, onThemeChange }: Props = $props();

	const TABS: { value: EntryTab; label: string }[] = [
		{ value: 'all', label: 'All entries' },
		{ value: 'draft', label: 'Drafts' },
		{ value: 'ready', label: 'Ready to file' },
		{ value: 'filed', label: 'Filed' }
	];

	let entries = $state<SampleEntry[]>(sampleEntries());
	let query = $state('');
	let tab = $state<string>('all');
	let sortKey = $state<EntrySortKey>('updated');
	let sortDirection = $state<EntrySortDirection>('desc');
	let selectedId = $state<string | null>(null);
	let sheetOpen = $state(false);
	let deleteOpen = $state(false);
	let pendingDelete = $state<SampleEntry | null>(null);
	let resetOpen = $state(false);
	let statusMessage = $state('');

	const selectedEntry = $derived(entries.find((entry) => entry.id === selectedId) ?? null);
	const visibleCount = $derived(filterEntries(entries, query, tab as EntryTab).length);

	/** Rows for one tab, after search, status, and sort are applied. */
	function visibleFor(tabValue: EntryTab): SampleEntry[] {
		return sortEntries(filterEntries(entries, query, tabValue), sortKey, sortDirection);
	}

	function sortAria(key: EntrySortKey): 'ascending' | 'descending' | 'none' {
		if (sortKey !== key) return 'none';
		return sortDirection === 'asc' ? 'ascending' : 'descending';
	}

	function toggleSort(key: EntrySortKey): void {
		if (sortKey === key) {
			sortDirection = sortDirection === 'asc' ? 'desc' : 'asc';
			return;
		}
		sortKey = key;
		sortDirection = 'asc';
	}

	function openEntry(entry: SampleEntry): void {
		selectedId = entry.id;
		sheetOpen = true;
	}

	function toggleStatus(entry: SampleEntry): void {
		const next: EntryStatus = entry.status === 'draft' ? 'ready' : 'draft';
		entries = entries.map((candidate) =>
			candidate.id === entry.id ? { ...candidate, status: next } : candidate
		);
		statusMessage = next === 'ready' ? 'Entry marked ready to file.' : 'Entry moved back to draft.';
	}

	function requestDelete(entry: SampleEntry): void {
		pendingDelete = entry;
		deleteOpen = true;
	}

	function confirmDelete(): void {
		const target = pendingDelete;
		if (target !== null) {
			entries = entries.filter((entry) => entry.id !== target.id);
			if (selectedId === target.id) {
				selectedId = null;
				sheetOpen = false;
			}
			statusMessage = 'Entry removed from this index.';
		}
		pendingDelete = null;
	}

	function confirmReset(): void {
		entries = sampleEntries();
		query = '';
		tab = 'all';
		selectedId = null;
		sheetOpen = false;
		pendingDelete = null;
		statusMessage = 'Index reset to the sample entries.';
	}
</script>

{#snippet sortIcon(key: EntrySortKey)}
	{#if sortKey === key && sortDirection === 'asc'}
		<ArrowUp aria-hidden="true" />
	{:else if sortKey === key}
		<ArrowDown aria-hidden="true" />
	{:else}
		<ArrowUpDown aria-hidden="true" class="text-muted-foreground" />
	{/if}
{/snippet}

{#snippet entryTable(rows: SampleEntry[])}
	{#if rows.length === 0}
		<div data-vael-part="component-empty" class="space-y-3 py-8">
			<h3 class="text-base leading-6 font-semibold">No entries match</h3>
			<p class="max-w-md text-sm leading-6 text-muted-foreground">
				Try a different search or status, or reset the index to bring the sample entries back.
			</p>
			<div class="flex flex-wrap gap-2">
				{#if query.trim() !== ''}
					<Button
						variant="secondary"
						size="sm"
						class="h-11 min-h-11 px-3"
						onclick={() => {
							query = '';
							statusMessage = '';
						}}
					>
						Clear search
					</Button>
				{/if}
				<Button
					variant="outline"
					size="sm"
					class="h-11 min-h-11 px-3"
					onclick={() => (resetOpen = true)}
				>
					Reset index
				</Button>
			</div>
		</div>
	{:else}
		<div class="relative">
			<Table.Root>
				<Table.Caption class="sr-only">Sample notebook entries</Table.Caption>
				<Table.Header>
					<Table.Row>
						<Table.Head aria-sort={sortAria('title')} class="min-w-56">
							<Button
								variant="ghost"
								size="sm"
								class="h-11 min-h-11 px-1"
								aria-label="Sort by title"
								onclick={() => toggleSort('title')}
							>
								Title
								{@render sortIcon('title')}
							</Button>
						</Table.Head>
						<Table.Head aria-sort={sortAria('place')}>
							<Button
								variant="ghost"
								size="sm"
								class="h-11 min-h-11 px-1"
								aria-label="Sort by place"
								onclick={() => toggleSort('place')}
							>
								Place
								{@render sortIcon('place')}
							</Button>
						</Table.Head>
						<Table.Head aria-sort={sortAria('updated')}>
							<Button
								variant="ghost"
								size="sm"
								class="h-11 min-h-11 px-1"
								aria-label="Sort by updated"
								onclick={() => toggleSort('updated')}
							>
								Updated
								{@render sortIcon('updated')}
							</Button>
						</Table.Head>
						<Table.Head>Status</Table.Head>
						<Table.Head>
							<span class="sr-only">Actions</span>
						</Table.Head>
					</Table.Row>
				</Table.Header>
				<Table.Body>
					{#each rows as entry (entry.id)}
						<Table.Row
							data-state={entry.id === selectedId ? 'selected' : undefined}
							class={entry.id === selectedId ? 'bg-[var(--vael-accent-tint)]' : ''}
						>
							<Table.Cell class="min-w-56 whitespace-normal">
								<div class="flex items-center gap-3">
									<Avatar.Root class="size-8 shrink-0">
										<Avatar.Fallback aria-hidden="true">
											{avatarInitials(entry.author)}
										</Avatar.Fallback>
									</Avatar.Root>
									<div class="min-w-0">
										<Button
											variant="ghost"
											size="sm"
											class="h-auto min-h-11 justify-start px-1 text-left font-medium"
											aria-label="View {entry.title}"
											onclick={() => openEntry(entry)}
										>
											<span class="whitespace-normal">{entry.title}</span>
										</Button>
										<p class="px-1 text-xs text-muted-foreground">
											{entry.author} · {entry.category}
										</p>
									</div>
								</div>
							</Table.Cell>
							<Table.Cell>{entry.place}</Table.Cell>
							<Table.Cell>{entry.updatedLabel}</Table.Cell>
							<Table.Cell>{ENTRY_STATUS_LABELS[entry.status]}</Table.Cell>
							<Table.Cell class="text-right">
								<DropdownMenu.Root>
									<DropdownMenu.Trigger>
										{#snippet child({ props })}
											<Button
												variant="ghost"
												size="icon-sm"
												class="min-h-11 min-w-11"
												aria-label="Actions for {entry.title}"
												{...props}
											>
												<MoreHorizontal aria-hidden="true" />
											</Button>
										{/snippet}
									</DropdownMenu.Trigger>
									<DropdownMenu.Content align="end" class="w-56">
										<DropdownMenu.Item class="min-h-11" onSelect={() => openEntry(entry)}>
											View details
										</DropdownMenu.Item>
										<DropdownMenu.Item class="min-h-11" onSelect={() => toggleStatus(entry)}>
											{entry.status === 'draft' ? 'Mark ready to file' : 'Move back to draft'}
										</DropdownMenu.Item>
										<DropdownMenu.Separator />
										<DropdownMenu.Item
											variant="destructive"
											class="min-h-11"
											onSelect={() => requestDelete(entry)}
										>
											Delete entry
										</DropdownMenu.Item>
									</DropdownMenu.Content>
								</DropdownMenu.Root>
							</Table.Cell>
						</Table.Row>
					{/each}
				</Table.Body>
			</Table.Root>
			<div
				aria-hidden="true"
				data-vael-part="lists-scroll-fade"
				class="pointer-events-none absolute inset-y-0 right-0 w-10 bg-gradient-to-l from-background to-transparent sm:hidden"
			></div>
		</div>
	{/if}
{/snippet}

<div data-vael-part="component-lists" class="min-h-0 flex-1 overflow-y-auto px-4 py-6">
	<div class="mx-auto w-full max-w-5xl space-y-6">
		<ComponentPageHeader
			title="Lists & dialogs"
			description="Browse the sample notebook index, open an entry, and file or remove it. Changes stay on this page."
			current="lists"
			{themeValue}
			{onThemeChange}
		/>

		<div class="flex flex-wrap items-end gap-3">
			<div class="min-w-52 flex-1 space-y-1.5">
				<Label for="lists-search">Search entries</Label>
				<Input
					id="lists-search"
					bind:value={query}
					class="h-11 min-h-11"
					placeholder="Title, author, or place"
					type="search"
					oninput={() => (statusMessage = '')}
				/>
			</div>
			<Button
				variant="secondary"
				size="sm"
				class="h-11 min-h-11 px-3"
				onclick={() => (resetOpen = true)}
			>
				Reset index
			</Button>
		</div>

		<div class="space-y-1">
			<p class="text-sm text-muted-foreground">
				{visibleCount}
				{visibleCount === 1 ? 'entry' : 'entries'} shown
			</p>
			{#if statusMessage !== ''}
				<p aria-live="polite" class="text-sm text-muted-foreground">{statusMessage}</p>
			{/if}
		</div>

		<Tabs.Root
			bind:value={tab}
			class="flex flex-col gap-3"
			onValueChange={() => (statusMessage = '')}
		>
			<Tabs.List aria-label="Entry status" class="h-11 min-h-11 w-full max-w-xl">
				{#each TABS as option (option.value)}
					<Tabs.Trigger value={option.value} class="min-h-11">{option.label}</Tabs.Trigger>
				{/each}
			</Tabs.List>

			{#each TABS as option (option.value)}
				<Tabs.Content value={option.value}>
					{#if tab === option.value}
						{@render entryTable(visibleFor(option.value))}
					{/if}
				</Tabs.Content>
			{/each}
		</Tabs.Root>
	</div>

	<Sheet.Root bind:open={sheetOpen}>
		<Sheet.Content
			side="right"
			showCloseButton={false}
			data-vael-part="component-entry-sheet"
			class="w-[92vw] max-w-[400px] gap-0 p-0"
		>
			<Sheet.Header class="hairline-b shrink-0 px-4 py-3 pr-12">
				{#if selectedEntry !== null}
					<Sheet.Title>{selectedEntry.title}</Sheet.Title>
					<Sheet.Description>
						{selectedEntry.author} · {selectedEntry.place}
					</Sheet.Description>
				{/if}
			</Sheet.Header>

			{#if selectedEntry !== null}
				<div class="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4">
					<p class="text-sm leading-6">{selectedEntry.summary}</p>
					<Separator />
					<dl class="grid gap-x-4 gap-y-2 text-sm sm:grid-cols-[7rem_minmax(0,1fr)]">
						<dt class="text-muted-foreground">Status</dt>
						<dd>{ENTRY_STATUS_LABELS[selectedEntry.status]}</dd>
						<dt class="text-muted-foreground">Category</dt>
						<dd>{selectedEntry.category}</dd>
						<dt class="text-muted-foreground">Place</dt>
						<dd>{selectedEntry.place}</dd>
						<dt class="text-muted-foreground">Updated</dt>
						<dd>{selectedEntry.updatedLabel}</dd>
					</dl>
				</div>

				<Sheet.Footer class="shrink-0 border-t px-4 py-3">
					<Button
						variant="secondary"
						size="sm"
						class="h-11 min-h-11 px-3"
						onclick={() => toggleStatus(selectedEntry)}
					>
						{selectedEntry.status === 'draft' ? 'Mark ready to file' : 'Move back to draft'}
					</Button>
					<Button
						variant="destructive-solid"
						size="sm"
						class="h-11 min-h-11 px-3"
						onclick={() => requestDelete(selectedEntry)}
					>
						Delete entry
					</Button>
					<Sheet.Close>
						{#snippet child({ props })}
							<Button variant="outline" size="sm" class="h-11 min-h-11 px-3" {...props}>
								Close
							</Button>
						{/snippet}
					</Sheet.Close>
				</Sheet.Footer>
			{/if}
		</Sheet.Content>
	</Sheet.Root>

	<AlertDialog.Root
		bind:open={deleteOpen}
		onOpenChange={(open) => {
			if (!open) pendingDelete = null;
		}}
	>
		<AlertDialog.Content data-vael-part="component-delete-dialog">
			<AlertDialog.Header>
				<AlertDialog.Title>Delete this entry?</AlertDialog.Title>
				<AlertDialog.Description>
					{pendingDelete !== null
						? `“${pendingDelete.title}” will be removed from the sample index on this page.`
						: 'This sample entry will be removed from the index on this page.'}
					You can bring it back with Reset index.
				</AlertDialog.Description>
			</AlertDialog.Header>
			<AlertDialog.Footer>
				<AlertDialog.Cancel class="h-11 min-h-11">Keep entry</AlertDialog.Cancel>
				<AlertDialog.Action
					variant="destructive-solid"
					class="h-11 min-h-11"
					onclick={confirmDelete}
				>
					Delete entry
				</AlertDialog.Action>
			</AlertDialog.Footer>
		</AlertDialog.Content>
	</AlertDialog.Root>

	<AlertDialog.Root bind:open={resetOpen}>
		<AlertDialog.Content data-vael-part="component-reset-dialog">
			<AlertDialog.Header>
				<AlertDialog.Title>Reset the index?</AlertDialog.Title>
				<AlertDialog.Description>
					The sample entries will return, and any filing changes or removals on this page will be
					undone.
				</AlertDialog.Description>
			</AlertDialog.Header>
			<AlertDialog.Footer>
				<AlertDialog.Cancel class="h-11 min-h-11">Keep changes</AlertDialog.Cancel>
				<AlertDialog.Action
					variant="destructive-solid"
					class="h-11 min-h-11"
					onclick={confirmReset}
				>
					Reset entries
				</AlertDialog.Action>
			</AlertDialog.Footer>
		</AlertDialog.Content>
	</AlertDialog.Root>
</div>
