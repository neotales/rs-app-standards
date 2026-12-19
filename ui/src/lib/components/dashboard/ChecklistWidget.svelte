<script lang="ts">
	import { Checkbox } from '#lib/components/ui/checkbox/index.js';
	import type { ChecklistItem } from '#lib/dashboard/types.js';

	interface Props {
		/** Checklist rows shown read-only outside the edit session. */
		items: ChecklistItem[];
	}

	let { items }: Props = $props();
</script>

{#if items.length === 0}
	<p class="text-sm text-muted-foreground">Nothing on this list. Edit the layout to add items.</p>
{:else}
	<ul class="space-y-1" aria-label="Checklist">
		{#each items as item (item.text)}
			<li class="flex min-h-11 items-center gap-3 px-1 py-1.5">
				<Checkbox
					checked={item.done}
					disabled
					aria-label={`${item.text}, ${item.done ? 'done' : 'not done'}`}
				/>
				<span class="text-sm {item.done ? 'text-muted-foreground line-through' : ''}">
					{item.text}
				</span>
			</li>
		{/each}
	</ul>
{/if}
