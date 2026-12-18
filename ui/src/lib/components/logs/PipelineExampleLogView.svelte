<script lang="ts">
	import {
		LEVEL_RANK,
		formatLogTime,
		logSegmentStyle,
		plainLogLine,
		type LogRecord,
		type ViewerLevel
	} from '#lib/logs/client.js';
	import { safeTextLogRenderer } from '#lib/logs/log-renderer.js';
	import { pipelineExampleRecords } from '#lib/logs/pipeline-example.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import * as Select from '#lib/components/ui/select/index.js';
	import { ArrowDownToLine, Check, Copy, Eraser, Pause, Play, RotateCcw, X } from '@lucide/svelte';

	interface Props {
		/** Example records (tests inject); defaults to the bounded sample set. */
		records?: LogRecord[];
		/** When set, only records whose trace id matches exactly are shown. */
		traceFilter?: string | null;
		/** Clears the external trace filter (shown as a removable chip). */
		onClearTraceFilter?: () => void;
		/**
		 * Compact chrome for the diagnostics dock sheet: the explanatory
		 * caption stays available to assistive tech but takes no vertical
		 * space, and button labels collapse to icons on narrow widths.
		 */
		compact?: boolean;
	}

	let {
		records: recordsProp,
		traceFilter = null,
		onClearTraceFilter,
		compact = false
	}: Props = $props();

	// svelte-ignore state_referenced_locally
	const records: LogRecord[] = recordsProp ?? pipelineExampleRecords(Date.now());

	const LEVEL_OPTIONS: { value: ViewerLevel; label: string }[] = [
		{ value: 'all', label: 'All levels' },
		{ value: 'error', label: 'Error and above' },
		{ value: 'warn', label: 'Warn and above' },
		{ value: 'info', label: 'Info and above' },
		{ value: 'debug', label: 'Debug and above' },
		{ value: 'trace', label: 'Trace only' }
	];
	const LEVEL_CLASS: Record<string, string> = {
		error: 'text-[var(--vael-status-danger)]',
		warn: 'text-[var(--vael-status-warn)]',
		info: 'text-[var(--vael-status-info)]',
		debug: 'text-muted-foreground',
		trace: 'text-muted-foreground'
	};

	let filterText = $state('');
	let viewerLevel = $state<ViewerLevel>('all');
	let following = $state(true);
	let paused = $state(false);
	let cleared = $state(false);
	let copyStatus = $state<string | null>(null);
	let scrollerElement = $state<HTMLDivElement | null>(null);

	const sourceRecords = $derived(cleared ? [] : records);

	function recordMatches(record: LogRecord): boolean {
		if (traceFilter !== null && record.traceId !== traceFilter) return false;
		if (viewerLevel !== 'all' && LEVEL_RANK[record.level] < LEVEL_RANK[viewerLevel]) return false;
		const needle = filterText.trim().toLowerCase();
		if (needle === '') return true;
		const haystack = [
			record.target,
			record.level,
			record.message,
			record.traceId ?? '',
			...Object.entries(record.fields).map(([key, value]) => `${key}=${String(value)}`)
		]
			.join(' ')
			.toLowerCase();
		return haystack.includes(needle);
	}

	const visibleRecords = $derived(sourceRecords.filter(recordMatches));
	const lastVisibleSeq = $derived(visibleRecords[visibleRecords.length - 1]?.seq);

	// Follow only while asked to and not paused: scrolling up turns
	// Follow off instead of fighting the reader.
	$effect(() => {
		void lastVisibleSeq;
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

	function fieldSuffix(record: LogRecord): string {
		return Object.entries(record.fields)
			.map(([key, value]) => ` ${key}=${String(value)}`)
			.join('');
	}

	async function copyVisible(): Promise<void> {
		copyStatus = null;
		const text = visibleRecords.map(plainLogLine).join('\n');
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
</script>

<!--
	Output-only viewer over a fixed, labelled example stream. There is
	no input, no shell, and no command anywhere in this component:
	pause only stops follow-scrolling, clear only empties this view,
	and reset only restores the same sample lines.
-->
<section
	id="pipeline-example-log-view"
	data-vael-part="logs"
	aria-label="Example pipeline log"
	class="flex min-h-0 flex-1 flex-col bg-[var(--vael-bg-sunken)]"
>
	<div class="flex shrink-0 flex-wrap items-center gap-x-2 gap-y-1 px-3 pt-3">
		<h3 class="text-sm font-semibold {compact ? 'max-sm:sr-only' : ''}">Example pipeline log</h3>
		<p class="text-xs text-muted-foreground {compact ? 'max-sm:sr-only' : ''}" aria-live="polite">
			{visibleRecords.length} of {records.length} lines · example only
			{#if paused}· paused{/if}
			{#if cleared}· view cleared{/if}
		</p>
		<div class="ml-auto flex flex-wrap items-center gap-1.5">
			<Button
				variant="outline"
				size="sm"
				class="h-11 min-h-11 px-3"
				disabled={cleared}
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
				onclick={() => (paused = !paused)}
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
			{#if cleared}
				<Button
					variant="ghost"
					size="sm"
					class="h-11 min-h-11 px-3"
					aria-label="Reset example"
					onclick={() => {
						cleared = false;
						copyStatus = null;
					}}
				>
					<RotateCcw />
					<span class={compact ? 'max-sm:sr-only' : undefined}>Reset example</span>
				</Button>
			{:else}
				<Button
					variant="ghost"
					size="sm"
					class="h-11 min-h-11 px-3"
					aria-label="Clear view"
					title="Clear this example view only"
					onclick={() => (cleared = true)}
				>
					<Eraser />
					<span class={compact ? 'max-sm:sr-only' : undefined}>Clear view</span>
				</Button>
			{/if}
		</div>
	</div>

	<div class="flex shrink-0 flex-wrap items-end gap-x-3 gap-y-2 px-3 pt-1.5 pb-2">
		<span class="flex min-w-0 items-center gap-2 {compact ? 'flex-1 basis-36' : ''}">
			<Label
				for="pipeline-log-filter"
				class="text-xs text-muted-foreground {compact ? 'max-sm:sr-only' : ''}"
			>
				Filter example log
			</Label>
			<Input
				id="pipeline-log-filter"
				type="search"
				bind:value={filterText}
				placeholder="Text, source, or trace"
				class={compact ? 'h-11 min-h-11 min-w-0 flex-1' : 'h-11 min-h-11 w-44'}
			/>
		</span>
		<span class="flex items-center gap-2">
			<Label
				for="pipeline-log-level"
				class="text-xs text-muted-foreground {compact ? 'max-sm:sr-only' : ''}"
			>
				Show
			</Label>
			<Select.Root
				type="single"
				bind:value={viewerLevel}
				onValueChange={(value: string) => (viewerLevel = value as ViewerLevel)}
			>
				<Select.Trigger
					id="pipeline-log-level"
					size="sm"
					class={compact ? 'h-11 min-h-11 w-36' : 'h-11 min-h-11 w-40'}
					aria-label="Show minimum example log level: {LEVEL_OPTIONS.find(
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
		{#if traceFilter !== null}
			<span class="flex items-center gap-1.5">
				<span class="font-mono text-xs text-muted-foreground" title={traceFilter}>
					trace {traceFilter}
				</span>
				<Button
					variant="ghost"
					size="icon-sm"
					class="h-11 min-h-11 min-w-11"
					aria-label="Clear trace filter"
					onclick={() => onClearTraceFilter?.()}
				>
					<X />
				</Button>
			</span>
		{/if}
		<p class={compact ? 'sr-only' : 'w-full text-xs text-muted-foreground'}>
			Representative styled lines for this viewer. Nothing runs, no command is sent, and these lines
			are not a real log source.
		</p>
		{#if copyStatus !== null}
			<p class="text-xs text-muted-foreground" aria-live="polite">{copyStatus}</p>
		{/if}
	</div>

	<div
		bind:this={scrollerElement}
		role="log"
		aria-label="Example pipeline log entries"
		class="min-h-0 flex-1 overflow-y-auto px-3 pb-3"
		onscroll={handleScroll}
	>
		{#if cleared}
			<p class="py-2 text-sm text-muted-foreground">
				Example view cleared. Use Reset example to show the same lines again.
			</p>
		{:else if visibleRecords.length === 0}
			<p class="py-2 text-sm text-muted-foreground">No example lines match the filter.</p>
		{:else}
			<div class="font-mono text-xs leading-5 break-words whitespace-pre-wrap select-text">
				{#each visibleRecords as record (record.seq)}
					<p title={record.traceId ? `trace ${record.traceId}` : undefined}>
						<span class="text-muted-foreground">{formatLogTime(record.tsMs)}</span>
						<span class="{LEVEL_CLASS[record.level]} uppercase">{record.level}</span>
						<span class="text-muted-foreground">{record.target}</span>
						{#each safeTextLogRenderer.segmentsFor(record) as segment, segmentIndex (segmentIndex)}<span
								style={logSegmentStyle(segment)}
							>
								{segment.text}
							</span>{/each}{fieldSuffix(record)}{record.traceId
							? ` trace_id=${record.traceId}`
							: ''}
					</p>
				{/each}
			</div>
		{/if}
	</div>
</section>
