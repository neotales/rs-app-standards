<script lang="ts">
	import { Button } from '#lib/components/ui/button/index.js';
	import { activityKindLabel, activityOutcomeLabel } from '#lib/activity/client.js';
	import type { ActivityEntry } from '#lib/activity/client.js';
	import { contentHeadings, splitProjectPath, type ProjectEntry } from '#lib/layouts/projects.js';

	interface Props {
		/** Real bundled sample entries with current draft contents. */
		entries: ProjectEntry[];
		/** Currently selected file path (the workspace's active file). */
		selectedPath: string;
		/** Recent local activity entries, newest first. */
		activity: ActivityEntry[];
		/** Select a file: updates the wide pane and the workspace editor. */
		onSelect: (path: string) => void;
	}

	let { entries, selectedPath, activity, onSelect }: Props = $props();

	const selected = $derived(entries.find((entry) => entry.path === selectedPath) ?? null);
	const headings = $derived(selected ? contentHeadings(selected.content) : []);
</script>

<!--
	Panel art slot: unused lower-right space of the wide pane reserved for
	an occasional small seasonal illustration (e.g. a snowman in winter).
	Decorative only, empty by default, never a request until art is
	actually supplied for a future season.
-->
{#snippet panelArtSlot()}
	<div
		data-vael-part="panel-art-slot"
		aria-hidden="true"
		class="pointer-events-none absolute right-3 bottom-3 hidden lg:block"
	></div>
{/snippet}

<section data-vael-part="layout-section" class="flex min-h-0 flex-1 flex-col">
	<header class="hairline-b px-4 pt-4 pb-3 sm:px-6" data-vael-part="section-header">
		<h2 class="text-lg font-semibold tracking-tight">Workbench</h2>
		<p class="mt-0.5 text-sm text-muted-foreground">
			One wide pane for the selected file, with outline, metadata, and activity beside it.
		</p>
		<div class="mt-3 flex gap-1 overflow-x-auto pb-1" role="group" aria-label="File">
			{#each entries as entry (entry.id)}
				<Button
					variant={entry.path === selectedPath ? 'secondary' : 'ghost'}
					size="sm"
					aria-current={entry.path === selectedPath ? 'true' : undefined}
					class="min-h-11 shrink-0 font-mono text-xs"
					onclick={() => onSelect(entry.path)}
				>
					{splitProjectPath(entry.path).title}
				</Button>
			{/each}
		</div>
	</header>

	<div
		class="grid min-h-0 flex-1 grid-cols-1 gap-0 overflow-y-auto lg:grid-cols-[minmax(0,1fr)_320px] lg:overflow-hidden"
	>
		<div class="relative flex min-h-64 flex-col lg:min-h-0">
			{#if selected}
				<h3 class="hairline-b px-4 py-2 font-mono text-sm break-all">
					<span class="text-muted-foreground">
						{splitProjectPath(selected.path).dir}
					</span>{selected.title}
					{#if selected.dirty}
						<span class="ml-2 text-xs">Unsaved changes</span>
					{/if}
				</h3>
				<pre
					class="min-h-0 flex-1 overflow-auto px-4 py-3 font-mono text-[13px] leading-6">{selected.content}</pre>
			{:else}
				<p class="px-4 py-8 text-sm text-muted-foreground">Select a file above to read it here.</p>
			{/if}
			{@render panelArtSlot()}
		</div>

		<div
			class="hairline-t flex flex-col lg:min-h-0 lg:border-t-0 lg:border-l lg:border-[var(--vael-border-subtle)]"
		>
			<section aria-label="Outline" class="flex min-h-0 flex-col lg:flex-1">
				<h3 class="hairline-b px-4 py-2 text-sm font-medium">Outline</h3>
				<div class="overflow-y-auto px-4 py-2 lg:min-h-0 lg:flex-1">
					{#if headings.length === 0}
						<p class="py-2 text-sm text-muted-foreground">No headings in this file.</p>
					{:else}
						<ul class="flex flex-col gap-0.5 text-sm">
							{#each headings as heading (heading.text)}
								<li style="padding-left: {(heading.level - 1) * 12}px" class="truncate">
									{heading.text}
								</li>
							{/each}
						</ul>
					{/if}
				</div>
			</section>

			<section aria-label="Metadata" class="hairline-t flex flex-col">
				<h3 class="hairline-b px-4 py-2 text-sm font-medium">Metadata</h3>
				{#if selected}
					<dl class="grid grid-cols-2 gap-x-4 gap-y-3 px-4 py-3 text-sm">
						<div>
							<dt class="text-xs text-muted-foreground">Kind</dt>
							<dd class="mt-0.5 font-mono">{selected.kind}</dd>
						</div>
						<div>
							<dt class="text-xs text-muted-foreground">Lines</dt>
							<dd class="mt-0.5 font-mono">{selected.lines}</dd>
						</div>
						<div>
							<dt class="text-xs text-muted-foreground">Characters</dt>
							<dd class="mt-0.5 font-mono">{selected.characters}</dd>
						</div>
						<div>
							<dt class="text-xs text-muted-foreground">State</dt>
							<dd class="mt-0.5">{selected.dirty ? 'Unsaved changes' : 'Saved'}</dd>
						</div>
					</dl>
				{:else}
					<p class="px-4 py-3 text-sm text-muted-foreground">No file selected.</p>
				{/if}
			</section>

			<section aria-label="Activity" class="hairline-t flex min-h-0 flex-col lg:flex-1">
				<h3 class="hairline-b px-4 py-2 text-sm font-medium">Activity</h3>
				<div class="overflow-y-auto px-4 py-2 lg:min-h-0 lg:flex-1">
					{#if activity.length === 0}
						<p class="py-2 text-sm text-muted-foreground">No activity recorded in this tab yet.</p>
					{:else}
						<ul class="flex flex-col gap-1 text-sm">
							{#each activity.slice(0, 8) as entry, i (i)}
								<li class="flex items-baseline justify-between gap-3">
									<span class="truncate">{activityKindLabel(entry.kind)}</span>
									<span class="shrink-0 text-xs text-muted-foreground">
										{entry.outcome ? activityOutcomeLabel(entry.outcome) : ''}
									</span>
								</li>
							{/each}
						</ul>
					{/if}
				</div>
			</section>
		</div>
	</div>
</section>
