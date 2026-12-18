<script lang="ts">
	import { Tabs as TabsPrimitive } from 'bits-ui';
	import { cn } from '#lib/utils.js';

	let {
		ref = $bindable(null),
		class: className,
		...restProps
	}: TabsPrimitive.TriggerProps = $props();
</script>

<TabsPrimitive.Trigger
	bind:ref
	data-slot="tabs-trigger"
	class={cn(
		"relative inline-flex h-[calc(100%_-_1px)] flex-1 items-center justify-center gap-1.5 rounded-md border border-transparent px-1.5 py-0.5 text-sm font-medium whitespace-nowrap text-[var(--vael-text-secondary)] transition-all group-data-vertical/tabs:w-full group-data-vertical/tabs:justify-start hover:text-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-1 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-50 has-data-[icon=inline-end]:pr-1 has-data-[icon=inline-start]:pl-1 dark:hover:text-foreground [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
		'group-data-[variant=line]/tabs-list:bg-transparent group-data-[variant=line]/tabs-list:aria-selected:bg-transparent dark:group-data-[variant=line]/tabs-list:aria-selected:border-transparent dark:group-data-[variant=line]/tabs-list:aria-selected:bg-transparent',
		// Selected state keyed on aria-selected, the attribute Bits
		// actually renders (`data-active:` utilities never match: Bits
		// sets data-state/aria-selected, not a data-active attribute).
		// Primary text at weight 600 over a 2px inset accent rule.
		// Inactive labels use --vael-text-secondary at full opacity
		// (≥4.5:1 on every Astra surface), never an opacity blend.
		'aria-selected:bg-background aria-selected:font-semibold aria-selected:text-[var(--vael-text-primary)] aria-selected:shadow-[inset_0_-2px_0_var(--vael-accent-text)] dark:aria-selected:bg-background dark:aria-selected:text-[var(--vael-text-primary)]',
		'after:absolute after:bg-[var(--vael-accent-text)] after:opacity-0 after:transition-opacity group-data-horizontal/tabs:after:inset-x-0 group-data-horizontal/tabs:after:bottom-[-5px] group-data-horizontal/tabs:after:h-0.5 group-data-vertical/tabs:after:inset-y-0 group-data-vertical/tabs:after:-right-1 group-data-vertical/tabs:after:w-0.5 group-data-[variant=line]/tabs-list:aria-selected:after:opacity-100',
		className
	)}
	{...restProps}
/>
