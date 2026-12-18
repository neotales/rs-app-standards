<script lang="ts">
	import {
		ACTIVITY_LEVEL_RANK,
		activityKindLabel,
		activityLevel,
		activityOutcomeLabel,
		type ActivityEntry,
		type ActivityViewerLevel
	} from '#lib/activity/client.js';
	import type { ActivityController } from '#lib/activity/controller.svelte.js';
	import { formatLogTime } from '#lib/logs/client.js';
	import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import * as Select from '#lib/components/ui/select/index.js';
	import * as Table from '#lib/components/ui/table/index.js';
	import { ArrowDownToLine, ArrowLeft, Check, Copy, Eraser, Pause, Play } from '@lucide/svelte';

	interface Props {
		/** Local activity state owned by the shell. */
		controller: ActivityController;
		/** Back to the workspace, when the host provides navigation. */
		onClose?: () => void;
		/**
		 * Compact chrome for the diagnostics dock sheet: the explanatory
		 * caption stays available to assistive tech but takes no vertical
		 * space, and button labels collapse to icons on narrow widths.
		 */
		compact?: boolean;
	}

	let { controller, onClose, compact = false }: Props = $props();

	const LEVEL_OPTIONS: { value: ActivityViewerLevel; label: string }[] = [
		{ value: 'all', label: 'All levels' },
		{ value: 'error', label: 'Error and above' },
		{ value: 'warn', label: 'Warn and above' },
		{ value: 'info', label: 'Info and above' },
		{ value: 'debug', label: 'Debug only' }
	];
	const LEVEL_CLASS: Record<string, string> = {
		error: 'text-[var(--vael-status-danger)]',
		warn: 'text-[var(--vael-status-warn)]',
		info: 'text-[var(--vael-status-info)]',
		debug: 'text-muted-foreground'
	};

	let filterText = $state('');
	let viewerLevel = $state<ActivityViewerLevel>('all');
	let following = $state(true);
	let copyStatus = $state<string | null>(null);
	let clearOpen = $state(false);
	/** Snapshot frozen at pause time; null while live. */
	let pausedEntries = $state<ActivityEntry[] | null>(null);
	let scrollerElement = $state<HTMLDivElement | null>(null);

	const paused = $derived(pausedEntries !== null);
	const sourceEntries = $derived(pausedEntries ?? controller.entries);
	const pendingCount = $derived(
		paused ? Math.max(0, controller.entries.length - sourceEntries.length) : 0
	);

	function entryMatches(entry: ActivityEntry): boolean {
		const level = activityLevel(entry);
		if (viewerLevel !== 'all' && ACTIVITY_LEVEL_RANK[level] < ACTIVITY_LEVEL_RANK[viewerLevel]) {
			return false;
		}
		const needle = filterText.trim().toLowerCase();
		if (needle === '') return true;
		const haystack = [
			activityKindLabel(entry.kind),
			entry.kind,
			level,
			entry.outcome ? activityOutcomeLabel(entry.outcome) : ''
		]
			.join(' ')
			.toLowerCase();
		return haystack.includes(needle);
	}

	const visibleEntries = $derived(sourceEntries.filter(entryMatches));
	const lastVisible = $derived(visibleEntries[visibleEntries.length - 1]);

	// Follow only while asked to and live: scrolling up turns Follow
	// off instead of fighting the reader (mirrors the server log dock).
	$effect(() => {
		void lastVisible?.seq;
		void following;
		void paused;
		if (scrollerElement && following && !paused) {
			scrollerElement.scrollTop = scrollerElement.scrollHeight;
		}
	});

	function handleScroll(): void {
		const el = scrollerElement;
		if (!el) return;
		following = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
	}

	function togglePaused(): void {
		if (paused) {
			pausedEntries = null;
		} else {
			pausedEntries = [...controller.entries];
		}
	}

	function plainLine(entry: ActivityEntry): string {
		const result = entry.outcome ? ` ${activityOutcomeLabel(entry.outcome)}` : '';
		return `${formatLogTime(entry.tsMs)} ${activityLevel(entry).toUpperCase()} ${activityKindLabel(entry.kind)}${result}`;
	}

	async function copyVisible(): Promise<void> {
		copyStatus = null;
		const text = visibleEntries.map(plainLine).join('\n');
		if (text.trim() === '') {
			copyStatus = 'Nothing to copy.';
			return;
		}
		try {
			if (!navigator.clipboard?.writeText) throw new Error('clipboard unavailable');
			await navigator.clipboard.writeText(text);
			copyStatus = 'Copied.';
		} catch {
			copyStatus = 'Copy failed — select the text manually.';
		}
	}

	function confirmClear(): void {
		clearOpen = false;
		controller.clear();
		pausedEntries = null;
		copyStatus = null;
	}
</script>

<section
	id="local-log-view"
	data-vael-part="logs"
	aria-label="Browser-local activity"
	class="flex min-h-0 flex-1 flex-col bg-[var(--vael-bg-sunken)]"
>
	<div class="flex shrink-0 flex-wrap items-center gap-x-2 gap-y-1 px-3 pt-3">
		{#if onClose}
			<Button variant="ghost" size="sm" class="h-11 min-h-11 px-3" onclick={onClose}>
				<ArrowLeft />
				Back
			</Button>
		{/if}
		<h2 class="text-sm font-semibold {compact ? 'max-sm:sr-only' : ''}">Browser-local activity</h2>
		<p class="text-xs text-muted-foreground {compact ? 'max-sm:sr-only' : ''}" aria-live="polite">
			{controller.entries.length}
			{controller.entries.length === 1 ? 'entry' : 'entries'} · this browser only
			{#if paused}
				· paused{#if pendingCount > 0}
					· {pendingCount} new hidden{/if}
			{/if}
		</p>
		<div class="ml-auto flex flex-wrap items-center gap-1.5">
			<Button
				variant="outline"
				size="sm"
				class="h-11 min-h-11 px-3"
				aria-label="Follow"
				aria-pressed={following}
				onclick={() => (following = !following)}
			>
				<ArrowDownToLine />
				<span class={compact ? 'max-sm:sr-only' : undefined}>Follow</span>
			</Button>
			<Button
				variant="outline"
				size="sm"
				class="h-11 min-h-11 px-3"
				aria-label={paused ? 'Resume' : 'Pause'}
				onclick={togglePaused}
			>
				{#if paused}
					<Play />
					<span class={compact ? 'max-sm:sr-only' : undefined}>Resume</span>
				{:else}
					<Pause />
					<span class={compact ? 'max-sm:sr-only' : undefined}>Pause</span>
				{/if}
			</Button>
			<Button
				variant="ghost"
				size="sm"
				class="h-11 min-h-11 px-3"
				aria-label="Copy"
				onclick={copyVisible}
			>
				{#if copyStatus === 'Copied.'}
					<Check />
				{:else}
					<Copy />
				{/if}
				<span class={compact ? 'max-sm:sr-only' : undefined}>Copy</span>
			</Button>
			<Button
				variant="ghost"
				size="sm"
				class="h-11 min-h-11 px-3"
				disabled={controller.entries.length === 0}
				aria-label="Clear activity"
				title="Clear the local activity log stored in this browser"
				onclick={() => (clearOpen = true)}
			>
				<Eraser />
				<span class={compact ? 'max-sm:sr-only' : undefined}>Clear activity</span>
			</Button>
		</div>
	</div>

	<div class="flex shrink-0 flex-wrap items-end gap-x-3 gap-y-2 px-3 pt-1.5 pb-2">
		<span class="flex min-w-0 items-center gap-2 {compact ? 'flex-1 basis-36' : ''}">
			<Label
				for="local-log-filter"
				class="text-xs text-muted-foreground {compact ? 'max-sm:sr-only' : ''}"
			>
				Filter activity
			</Label>
			<Input
				id="local-log-filter"
				type="search"
				bind:value={filterText}
				placeholder="Action or result"
				class={compact ? 'h-11 min-h-11 min-w-0 flex-1' : 'h-11 min-h-11 w-44'}
			/>
		</span>
		<span class="flex items-center gap-2">
			<Label
				for="local-log-level"
				class="text-xs text-muted-foreground {compact ? 'max-sm:sr-only' : ''}"
			>
				Show
			</Label>
			<Select.Root
				type="single"
				bind:value={viewerLevel}
				onValueChange={(value: string) => (viewerLevel = value as ActivityViewerLevel)}
			>
				<Select.Trigger
					id="local-log-level"
					size="sm"
					class={compact ? 'h-11 min-h-11 w-36' : 'h-11 min-h-11 w-40'}
					aria-label="Show minimum activity level: {LEVEL_OPTIONS.find(
						(o) => o.value === viewerLevel
					)?.label}"
				>
					{LEVEL_OPTIONS.find((o) => o.value === viewerLevel)?.label}
				</Select.Trigger>
				<Select.Content>
					{#each LEVEL_OPTIONS as option (option.value)}
						<Select.Item value={option.value} label={option.label} class="min-h-11">
							{option.label}
						</Select.Item>
					{/each}
				</Select.Content>
			</Select.Root>
		</span>
		<p class={compact ? 'sr-only' : 'w-full text-xs text-muted-foreground'}>
			Recorded on this device from real actions (saves, theme and editor changes, settings, views).
			Entries hold only the action and result — no file names, search text, prompts, or settings
			values — and clear with the button above.
		</p>
		{#if copyStatus !== null}
			<p class="text-xs text-muted-foreground" aria-live="polite">{copyStatus}</p>
		{/if}
		{#if controller.storageError !== null}
			<p class="w-full text-xs text-[var(--vael-status-danger)]" role="alert">
				{controller.storageError}
			</p>
		{/if}
	</div>

	<div
		bind:this={scrollerElement}
		role="log"
		aria-label="Browser-local activity entries"
		class="min-h-0 flex-1 overflow-y-auto px-3 pb-4"
		onscroll={handleScroll}
	>
		{#if sourceEntries.length === 0}
			<p class="py-2 text-sm text-muted-foreground">
				No activity recorded yet. Saving a file, changing the theme or editor, changing a setting,
				or opening a view adds an entry here.
			</p>
		{:else if visibleEntries.length === 0}
			<p class="py-2 text-sm text-muted-foreground">No entries match the filter.</p>
		{:else}
			<Table.Root aria-label="Browser-local activity">
				<Table.Header>
					<Table.Row>
						<Table.Head scope="col">Time</Table.Head>
						<Table.Head scope="col" class={compact ? 'max-sm:hidden' : undefined}>Level</Table.Head>
						<Table.Head scope="col">Action</Table.Head>
						<Table.Head scope="col">Result</Table.Head>
					</Table.Row>
				</Table.Header>
				<Table.Body>
					{#each visibleEntries as entry (entry.seq)}
						<Table.Row>
							<Table.Cell class="font-mono text-xs whitespace-nowrap tabular-nums">
								{formatLogTime(entry.tsMs)}
							</Table.Cell>
							<Table.Cell class="font-mono text-xs {compact ? 'max-sm:hidden' : ''}">
								<span class="{LEVEL_CLASS[activityLevel(entry)]} uppercase">
									{activityLevel(entry)}
								</span>
							</Table.Cell>
							<Table.Cell class="whitespace-normal">{activityKindLabel(entry.kind)}</Table.Cell>
							<Table.Cell class="whitespace-normal">
								{entry.outcome ? activityOutcomeLabel(entry.outcome) : '—'}
							</Table.Cell>
						</Table.Row>
					{/each}
				</Table.Body>
			</Table.Root>
		{/if}
	</div>
</section>

<AlertDialog.Root bind:open={clearOpen}>
	<AlertDialog.Content>
		<AlertDialog.Header>
			<AlertDialog.Title>Clear local activity?</AlertDialog.Title>
			<AlertDialog.Description>
				Every entry in this browser’s activity log will be removed, including the stored copy. Saved
				files and settings are not affected.
			</AlertDialog.Description>
		</AlertDialog.Header>
		<AlertDialog.Footer>
			<AlertDialog.Cancel>Keep activity</AlertDialog.Cancel>
			<AlertDialog.Action variant="destructive-solid" onclick={confirmClear}>
				Clear activity
			</AlertDialog.Action>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>
