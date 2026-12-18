<script lang="ts">
	import { Alert, AlertDescription, AlertTitle } from '#lib/components/ui/alert/index.js';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Popover from '#lib/components/ui/popover/index.js';
	import { Progress } from '#lib/components/ui/progress/index.js';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import { Spinner } from '#lib/components/ui/spinner/index.js';
	import { Toaster } from '#lib/components/ui/sonner/index.js';
	import * as Tooltip from '#lib/components/ui/tooltip/index.js';
	import { projectEntries } from '#lib/layouts/projects.js';
	import { Check, CircleHelp, Info, TriangleAlert } from '@lucide/svelte';
	import { toast } from 'svelte-sonner';

	const entries = projectEntries();
	let deletedFile = $state<string | null>(null);
	// The demo list derives from deletion state: removing a file takes
	// its row out, Undo puts the same row back.
	const demoList = $derived(entries.filter((entry) => entry.path !== deletedFile).slice(0, 3));
	const firstFile = entries[0];

	let progressValue = $state(35);
	const progressDone = $derived(progressValue >= 100);

	let saving = $state(false);
	let savedAt = $state<string | null>(null);
	function fakeSave(): void {
		saving = true;
		setTimeout(() => {
			saving = false;
			savedAt = 'Saved a moment ago.';
		}, 1200);
	}

	let loadingList = $state(false);
	let listLoaded = $state(true);
	function reloadList(): void {
		loadingList = true;
		listLoaded = false;
		setTimeout(() => {
			loadingList = false;
			listLoaded = true;
		}, 1100);
	}

	function deleteDemo(): void {
		deletedFile = 'README.md';
		toast('README.md removed from the demo list', {
			description: 'This only affects the demo state on this page.',
			action: {
				label: 'Undo',
				onClick: () => {
					deletedFile = null;
					toast.success('README.md restored');
				}
			}
		});
	}
</script>

<section aria-labelledby="feedback-heading" class="space-y-8">
	<div>
		<h2 id="feedback-heading" class="text-lg font-semibold">Feedback</h2>
		<p class="mt-1 max-w-2xl text-sm text-muted-foreground">
			Alerts, badges, tooltips, popovers, progress, loading states, and toasts — each wired to a
			real action on this page.
		</p>
	</div>

	<section aria-labelledby="feedback-alerts-heading" class="space-y-3">
		<h3 id="feedback-alerts-heading" class="font-medium">Alerts</h3>
		<div class="max-w-xl space-y-3">
			<Alert>
				<Info />
				<AlertTitle>Local demo mode</AlertTitle>
				<AlertDescription>
					Everything on this page runs in your browser; nothing is sent anywhere.
				</AlertDescription>
			</Alert>
			<Alert
				class="border-[var(--vael-status-success)] bg-[var(--vael-status-success-tint)] text-[var(--vael-status-success)]"
			>
				<Check />
				<AlertTitle>All files saved</AlertTitle>
				<AlertDescription>The bundled samples match their saved copies.</AlertDescription>
			</Alert>
			<Alert variant="destructive">
				<TriangleAlert />
				<AlertTitle>Storage unavailable</AlertTitle>
				<AlertDescription>
					If browser storage is blocked, edits stay in this tab only.
				</AlertDescription>
			</Alert>
		</div>
	</section>

	<section aria-labelledby="feedback-badges-heading" class="space-y-3">
		<h3 id="feedback-badges-heading" class="font-medium">Badges</h3>
		<div class="flex flex-wrap items-center gap-2">
			<Badge>Default</Badge>
			<Badge variant="secondary">Saved</Badge>
			<Badge variant="destructive">Unsaved changes</Badge>
			<Badge variant="outline">{entries.length} sample files</Badge>
			{#if deletedFile === null}
				<Badge variant="outline">README.md present</Badge>
			{:else}
				<Badge variant="destructive">README.md removed (demo)</Badge>
			{/if}
		</div>
	</section>

	<section aria-labelledby="feedback-overlay-heading" class="space-y-3">
		<h3 id="feedback-overlay-heading" class="font-medium">Tooltip and popover</h3>
		<div class="flex flex-wrap items-center gap-3">
			<Tooltip.Provider>
				<Tooltip.Root>
					<Tooltip.Trigger>
						{#snippet child({ props })}
							<Button
								{...props}
								variant="outline"
								size="icon-sm"
								class="min-h-11 min-w-11"
								aria-label="About these demos"
							>
								<CircleHelp />
							</Button>
						{/snippet}
					</Tooltip.Trigger>
					<Tooltip.Content>
						<p>Demos run locally on the bundled sample files.</p>
					</Tooltip.Content>
				</Tooltip.Root>
			</Tooltip.Provider>

			<Popover.Root>
				<Popover.Trigger>
					{#snippet child({ props })}
						<Button {...props} variant="outline" class="min-h-11">File details</Button>
					{/snippet}
				</Popover.Trigger>
				<Popover.Content class="w-72">
					{#if firstFile}
						<p class="font-mono text-sm font-medium break-all">{firstFile.path}</p>
						<dl class="mt-2 space-y-1 text-sm text-muted-foreground">
							<div class="flex justify-between">
								<dt>Kind</dt>
								<dd class="font-mono">{firstFile.kind}</dd>
							</div>
							<div class="flex justify-between">
								<dt>Lines</dt>
								<dd class="font-mono">{firstFile.lines}</dd>
							</div>
							<div class="flex justify-between">
								<dt>Characters</dt>
								<dd class="font-mono">{firstFile.characters}</dd>
							</div>
						</dl>
					{/if}
				</Popover.Content>
			</Popover.Root>
		</div>
	</section>

	<section aria-labelledby="feedback-progress-heading" class="space-y-3">
		<h3 id="feedback-progress-heading" class="font-medium">Progress</h3>
		<div class="max-w-sm space-y-3">
			<Progress value={progressValue} aria-label="Demo upload progress" />
			<div class="flex flex-wrap items-center gap-2">
				<Button
					variant="outline"
					class="min-h-11"
					disabled={progressDone}
					onclick={() => (progressValue = Math.min(100, progressValue + 15))}
				>
					Add 15%
				</Button>
				<Button variant="ghost" class="min-h-11" onclick={() => (progressValue = 0)}>Reset</Button>
				<span class="text-sm text-muted-foreground" aria-live="polite">
					{progressDone ? 'Complete.' : `${progressValue}%`}
				</span>
			</div>
		</div>
	</section>

	<section aria-labelledby="feedback-loading-heading" class="space-y-3">
		<h3 id="feedback-loading-heading" class="font-medium">Spinner and skeleton</h3>
		<div class="flex flex-wrap items-start gap-6">
			<div class="space-y-2">
				<Button class="min-h-11" disabled={saving} onclick={fakeSave}>
					{#if saving}
						<Spinner /> Saving…
					{:else}
						Save draft
					{/if}
				</Button>
				{#if savedAt}
					<p class="text-sm text-muted-foreground" role="status">{savedAt}</p>
				{/if}
			</div>
			<div class="min-w-56 space-y-3">
				<Button variant="outline" class="min-h-11" onclick={reloadList} disabled={loadingList}>
					{loadingList ? 'Loading…' : 'Reload file list'}
				</Button>
				{#if loadingList || !listLoaded}
					<div class="space-y-2" aria-label="Loading sample files">
						<Skeleton class="h-4 w-3/4" />
						<Skeleton class="h-4 w-1/2" />
						<Skeleton class="h-4 w-2/3" />
					</div>
				{:else}
					<ul class="space-y-1 font-mono text-[13px]" aria-label="Sample files">
						{#each demoList as entry (entry.id)}
							<li>{entry.path}</li>
						{/each}
					</ul>
				{/if}
			</div>
		</div>
	</section>

	<section aria-labelledby="feedback-toast-heading" class="space-y-3">
		<h3 id="feedback-toast-heading" class="font-medium">Toast with undo</h3>
		<div>
			<Button variant="destructive" class="min-h-11" onclick={deleteDemo}>
				Remove README.md (demo)
			</Button>
			<p class="mt-2 text-sm text-muted-foreground" aria-live="polite">
				{deletedFile === null
					? 'README.md is in the demo list.'
					: 'README.md was removed. Use Undo on the toast to bring it back.'}
			</p>
		</div>
		<Toaster position="bottom-right" />
	</section>
</section>
