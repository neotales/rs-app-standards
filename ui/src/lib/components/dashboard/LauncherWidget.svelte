<script lang="ts">
	import {
		Calendar,
		ChartColumn,
		Check,
		File,
		FileText,
		Folder,
		House,
		LayoutGrid,
		Link2,
		List,
		MessageSquare,
		SlidersHorizontal
	} from '@lucide/svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import type { LauncherLink } from '#lib/dashboard/types.js';

	interface Props {
		/** Shortcut links (validated: internal routes or HTTPS). */
		links: LauncherLink[];
	}

	let { links }: Props = $props();

	const ICONS: Record<LauncherLink['icon'], typeof House> = {
		home: House,
		message: MessageSquare,
		calendar: Calendar,
		chart: ChartColumn,
		sliders: SlidersHorizontal,
		grid: LayoutGrid,
		folder: Folder,
		file: File,
		list: List,
		check: Check,
		note: FileText,
		link: Link2
	};
</script>

{#if links.length === 0}
	<p class="text-sm text-muted-foreground">No shortcuts yet. Edit the layout to add one.</p>
{:else}
	<ul class="grid grid-cols-1 gap-1 min-[480px]:grid-cols-2" aria-label="Launch shortcuts">
		{#each links as link (link.url + link.label)}
			{@const LinkIcon = ICONS[link.icon]}
			<li>
				<Button
					variant="ghost"
					href={link.url}
					class="group h-auto min-h-11 w-full justify-start gap-3 px-3 py-2 whitespace-normal hover:bg-muted"
					target={link.url.startsWith('/') ? undefined : '_blank'}
					rel={link.url.startsWith('/') ? undefined : 'noopener noreferrer'}
				>
					<span
						class="flex size-9 shrink-0 items-center justify-center rounded-[var(--vael-radius-md)] bg-secondary text-secondary-foreground"
						aria-hidden="true"
					>
						<LinkIcon class="size-4.5" />
					</span>
					<span class="min-w-0 text-left">
						<span class="block truncate text-sm font-medium">{link.label}</span>
						<span class="block truncate font-mono text-xs text-muted-foreground">
							{link.url}
						</span>
					</span>
				</Button>
			</li>
		{/each}
	</ul>
{/if}
