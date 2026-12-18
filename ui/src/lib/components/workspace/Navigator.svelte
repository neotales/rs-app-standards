<script lang="ts">
	import FileTypeIcon from '#lib/components/workspace/FileTypeIcon.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import * as Tabs from '#lib/components/ui/tabs/index.js';
	import type { SearchHit } from '#lib/workspace/search.js';
	import { Search } from '@lucide/svelte';

	interface FileEntry {
		path: string;
		dirty: boolean;
	}

	interface Props {
		/** Workspace files in display order, with unsaved state. */
		files: FileEntry[];
		activePath: string;
		query: string;
		hits: SearchHit[];
		/** Prefix for element ids (the navigator renders twice: aside + sheet). */
		idPrefix: string;
		onOpenFile: (path: string) => void;
		onJump: (hit: SearchHit) => void;
	}

	let {
		files,
		activePath,
		query = $bindable(),
		hits,
		idPrefix,
		onOpenFile,
		onJump
	}: Props = $props();

	let tab = $state('files');

	const hitFileCount = $derived(new Set(hits.map((hit) => hit.path)).size);

	/** Split a hit line into before/match/after for highlighting. */
	function highlight(hit: SearchHit): { before: string; match: string; after: string } {
		const needle = query.trim().toLowerCase();
		const at = hit.text.toLowerCase().indexOf(needle);
		if (at === -1) return { before: hit.text, match: '', after: '' };
		return {
			before: hit.text.slice(0, at),
			match: hit.text.slice(at, at + query.trim().length),
			after: hit.text.slice(at + query.trim().length)
		};
	}

	function splitPath(path: string): { dir: string; base: string } {
		const slash = path.lastIndexOf('/');
		return slash === -1
			? { dir: '', base: path }
			: { dir: path.slice(0, slash + 1), base: path.slice(slash + 1) };
	}
</script>

<Tabs.Root data-vael-part="navigator" bind:value={tab} class="flex min-h-0 flex-1 flex-col gap-0">
	<div class="hairline-b px-2 pt-2 pb-2">
		<Tabs.List class="w-full">
			<Tabs.Trigger value="files" class="flex-1">Files</Tabs.Trigger>
			<Tabs.Trigger value="search" class="flex-1">Search</Tabs.Trigger>
		</Tabs.List>
	</div>

	<Tabs.Content value="files" class="min-h-0 flex-1 overflow-y-auto px-2 py-2">
		<ul aria-label="Workspace files" class="flex flex-col gap-0.5">
			{#each files as file (file.path)}
				{@const parts = splitPath(file.path)}
				{@const depth = parts.dir.split('/').filter(Boolean).length}
				<li>
					<Button
						variant="ghost"
						aria-current={file.path === activePath ? 'true' : undefined}
						aria-label={file.dirty ? `${file.path}, unsaved changes` : file.path}
						class="h-auto w-full justify-start gap-2 rounded-md px-2 py-1.5 text-left font-mono text-[13px] leading-5 font-normal outline-none hover:bg-[var(--vael-bg-surface)] focus-visible:ring-2 focus-visible:ring-ring [@media(pointer:coarse)]:min-h-11 {file.path ===
						activePath
							? 'bg-accent text-accent-foreground'
							: 'text-foreground'}"
						style="padding-left: {0.5 + depth * 0.75}rem"
						onclick={() => onOpenFile(file.path)}
					>
						<span
							aria-hidden="true"
							data-vael-current-marker={file.path === activePath ? 'true' : undefined}
							class="my-0.5 w-[3px] shrink-0 self-stretch rounded-full {file.path === activePath
								? 'bg-[var(--vael-accent-text)]'
								: 'bg-transparent'}"
						></span>
						<FileTypeIcon
							path={file.path}
							class={file.path === activePath ? 'text-accent-foreground' : 'text-muted-foreground'}
						/>
						<span class="min-w-0 truncate">
							{#if parts.dir}<span class="text-muted-foreground">{parts.dir}</span>{/if}<span>
								{parts.base}
							</span>
						</span>
						{#if file.dirty}
							<span aria-hidden="true" class="ml-auto size-1.5 shrink-0 rounded-full bg-primary"
							></span>
						{/if}
					</Button>
				</li>
			{/each}
		</ul>
	</Tabs.Content>

	<Tabs.Content value="search" class="flex min-h-0 flex-1 flex-col px-3 py-3">
		<div class="relative">
			<Search
				aria-hidden="true"
				class="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
			/>
			<label class="sr-only" for="{idPrefix}-search">Search workspace files</label>
			<Input
				id="{idPrefix}-search"
				type="search"
				bind:value={query}
				placeholder="Search files"
				class="pl-8"
				autocomplete="off"
			/>
		</div>

		{#if query.trim() === ''}
			<p class="pt-3 text-sm text-muted-foreground">
				Matches are literal text in the current file contents, including unsaved edits.
			</p>
		{:else if hits.length === 0}
			<p class="pt-3 text-sm text-muted-foreground">No matches for “{query.trim()}”.</p>
		{:else}
			<p class="pt-3 pb-1 text-xs text-muted-foreground" aria-live="polite">
				{hits.length}
				{hits.length === 1 ? 'match' : 'matches'} in {hitFileCount}
				{hitFileCount === 1 ? 'file' : 'files'}
			</p>
			<ul aria-label="Search results" class="min-h-0 flex-1 overflow-y-auto">
				{#each hits as hit (`${hit.path}:${hit.line}:${hit.offset}`)}
					{@const parts = highlight(hit)}
					<li>
						<Button
							variant="ghost"
							class="h-auto w-full justify-start gap-0 rounded-md px-2 py-1.5 text-left font-normal outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring [@media(pointer:coarse)]:min-h-11"
							onclick={() => onJump(hit)}
						>
							<span class="min-w-0 flex-1">
								<span class="flex items-center gap-2">
									<FileTypeIcon path={hit.path} class="text-muted-foreground" />
									<span class="min-w-0 truncate font-mono text-xs text-muted-foreground">
										{hit.path}:{hit.line}
									</span>
								</span>
								<span class="block truncate pl-6 font-mono text-[13px] leading-5">
									{parts.before}<mark class="bg-accent text-accent-foreground">
										{parts.match}
									</mark>{parts.after}
								</span>
							</span>
						</Button>
					</li>
				{/each}
			</ul>
		{/if}
	</Tabs.Content>
</Tabs.Root>
