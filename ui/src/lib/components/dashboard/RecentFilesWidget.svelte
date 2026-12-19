<script lang="ts">
	import { Button } from '#lib/components/ui/button/index.js';
	import { splitProjectPath, type ProjectEntry } from '#lib/layouts/projects.js';
	import { FileText } from '@lucide/svelte';

	interface Props {
		/** Bundled sample entries shown (already limited by the caller). */
		entries: ProjectEntry[];
		/** Open one entry in the workspace editor. */
		onOpen?: (entry: ProjectEntry) => void;
	}

	let { entries, onOpen }: Props = $props();
</script>

{#if entries.length === 0}
	<p class="text-sm text-muted-foreground">No workspace files to show.</p>
{:else}
	<ul class="flex flex-col" aria-label="Recent workspace files">
		{#each entries as entry (entry.id)}
			{@const parts = splitProjectPath(entry.path)}
			<li class="hairline-b last:border-b-0">
				<Button
					variant="ghost"
					class="h-auto min-h-11 w-full justify-start gap-3 rounded-none px-2 py-2 text-left whitespace-normal"
					disabled={!onOpen}
					onclick={() => onOpen?.(entry)}
					aria-label={`Open ${entry.path} in the workspace`}
				>
					<FileText class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
					<span class="min-w-0 flex-1 truncate font-mono text-[13px]">
						<span class="text-muted-foreground">{parts.dir}</span>{parts.title}
					</span>
					<span class="shrink-0 text-xs text-muted-foreground">{entry.lines} lines</span>
					{#if entry.dirty}
						<span class="shrink-0 text-xs">Unsaved</span>
					{/if}
				</Button>
			</li>
		{/each}
	</ul>
{/if}
