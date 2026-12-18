<script lang="ts">
	import HeaderArt from '#lib/components/layouts/HeaderArt.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Sheet from '#lib/components/ui/sheet/index.js';
	import { splitProjectPath, type ProjectEntry } from '#lib/layouts/projects.js';
	import { PanelRight, X } from '@lucide/svelte';

	interface Props {
		/** Real bundled sample entries (see lib/layouts/projects). */
		entries: ProjectEntry[];
	}

	let { entries }: Props = $props();

	// svelte-ignore state_referenced_locally
	let selectedId = $state<string | null>(entries[0]?.id ?? null);
	let detailsOpen = $state(false);

	const selected = $derived(entries.find((entry) => entry.id === selectedId) ?? null);
	const previewLines = $derived(selected ? selected.content.split('\n').slice(0, 8) : []);

	function dismiss(): void {
		selectedId = null;
		detailsOpen = false;
	}
</script>

{#snippet detailBody()}
	{#if selected}
		{@const parts = splitProjectPath(selected.path)}
		<div class="flex flex-col gap-4 px-4 py-4">
			<div>
				<p class="font-mono text-xs break-all text-muted-foreground">{parts.dir || './'}</p>
				<h3 class="mt-0.5 text-base font-semibold break-all">{selected.title}</h3>
			</div>
			<dl class="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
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
			<div>
				<h4 class="text-xs font-medium tracking-wide text-muted-foreground uppercase">Preview</h4>
				<pre
					class="hairline mt-2 overflow-x-auto rounded-[var(--vael-radius-md)] bg-[var(--vael-bg-sunken)] p-3 font-mono text-xs leading-5">{previewLines.join(
						'\n'
					)}</pre>
			</div>
		</div>
	{:else}
		<p class="px-4 py-8 text-sm text-muted-foreground">Select a file to see its details.</p>
	{/if}
{/snippet}

<section data-vael-part="layout-section" class="flex min-h-0 flex-1 flex-col">
	<header
		class="hairline-b relative flex items-end gap-4 px-4 pt-4 sm:px-6"
		data-vael-part="section-header"
	>
		<div class="min-w-0 pb-3">
			<h2 class="text-lg font-semibold tracking-tight">Explorer</h2>
			<p class="mt-0.5 text-sm text-muted-foreground">
				Select a sample file; its details stay beside the list.
			</p>
		</div>
		<!-- Small spot illustration as a flourish at the end of the rule. -->
		<HeaderArt art="compass" class="ml-auto hidden h-16 w-44 sm:block" />
	</header>

	<div class="flex min-h-0 flex-1">
		<div class="min-w-0 flex-1 overflow-y-auto px-4 py-3 sm:px-6">
			<ul aria-label="Sample files" class="flex flex-col gap-0.5">
				{#each entries as entry (entry.id)}
					{@const parts = splitProjectPath(entry.path)}
					<li>
						<Button
							variant={entry.id === selectedId ? 'secondary' : 'ghost'}
							aria-current={entry.id === selectedId ? 'true' : undefined}
							class="h-auto min-h-11 w-full justify-start gap-2 rounded-[var(--vael-radius-md)] px-2 py-2 text-left whitespace-normal"
							onclick={() => {
								selectedId = entry.id;
							}}
						>
							<span class="min-w-0 flex-1 truncate font-mono text-[13px]">
								<span class="text-muted-foreground">{parts.dir || './'}</span>{entry.title}
							</span>
							{#if entry.dirty}
								<span class="shrink-0 text-xs">Unsaved</span>
							{/if}
						</Button>
					</li>
				{/each}
			</ul>

			{#if selected}
				<div class="mt-3 md:hidden">
					<Button
						variant="outline"
						size="sm"
						class="min-h-11 gap-2"
						onclick={() => (detailsOpen = true)}
					>
						<PanelRight />
						Details for {selected.title}
					</Button>
				</div>
			{/if}
		</div>

		<aside
			data-vael-part="inspector"
			aria-label="File details"
			class="hairline-l hidden w-80 shrink-0 flex-col bg-[var(--vael-bg-surface)] md:flex"
		>
			<div class="hairline-b flex items-center justify-between px-4 py-2">
				<h3 class="text-sm font-medium">Details</h3>
				{#if selected}
					<Button
						variant="ghost"
						size="icon-sm"
						class="min-h-11 min-w-11"
						aria-label="Close details"
						onclick={dismiss}
					>
						<X />
					</Button>
				{/if}
			</div>
			<div class="min-h-0 flex-1 overflow-y-auto">
				{@render detailBody()}
			</div>
		</aside>
	</div>

	<Sheet.Root bind:open={detailsOpen}>
		<Sheet.Content side="right" class="w-[85vw] max-w-[340px] gap-0 p-0">
			<Sheet.Header class="hairline-b px-4 py-3">
				<Sheet.Title>File details</Sheet.Title>
				<Sheet.Description class="sr-only">Details of the selected sample file</Sheet.Description>
			</Sheet.Header>
			<div class="min-h-0 flex-1 overflow-y-auto">
				{@render detailBody()}
			</div>
			{#if selected}
				<div class="hairline-t p-3">
					<Button variant="outline" class="min-h-11 w-full gap-2" onclick={dismiss}>
						<X />
						Close details
					</Button>
				</div>
			{/if}
		</Sheet.Content>
	</Sheet.Root>
</section>
