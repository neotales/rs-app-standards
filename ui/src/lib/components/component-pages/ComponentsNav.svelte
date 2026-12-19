<script lang="ts">
	import { Button } from '#lib/components/ui/button/index.js';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.js';
	import { ChevronDown } from '@lucide/svelte';
	import { COMPONENT_PAGES, componentPageForPath } from './nav.js';

	interface Props {
		/** Current route pathname; marks the active page link. */
		pathname: string;
	}

	let { pathname }: Props = $props();

	const current = $derived(componentPageForPath(pathname));
</script>

<!--
	One persistent component-pages nav, rendered by the components
	layout above every route's own scrolling container. The bar has a
	fixed height and sits outside the variable-width page wrappers
	(max-w-5xl, Calendar's max-w-6xl, AI's full width), so its slot and
	every link's box stay identical across pages, scrollbars included.
	The switch to the compact picker is based on this nav's own
	container width, not the viewport: the eleven links need 946px
	(measured link row 914px; container queries measure the
	content box), so inline links show only at the
	`@min-[930px]` container width. When a collapsible
	rail or inspector narrows the content column below that, the
	fixed-width dropdown picker replaces them in the same slot
	instead of wrapping or overflowing. (Tailwind's `@lg` container
	breakpoint is only 32rem, far narrower than the eleven-link row,
	so an arbitrary min-width is used on purpose.)
-->
<nav
	aria-label="Component pages"
	data-vael-part="components-nav"
	class="hairline-b @container flex h-12 shrink-0 items-center px-4"
>
	<div
		class="hidden min-w-0 flex-1 items-center gap-1 overflow-x-auto @min-[930px]:flex"
		data-vael-part="components-nav-links"
	>
		{#each COMPONENT_PAGES as page (page.href)}
			{@const active = current?.href === page.href}
			<Button
				variant="ghost"
				size="sm"
				href={page.href}
				data-vael-part="components-nav-link"
				class="h-11 min-h-11 shrink-0 rounded-none px-3 shadow-[inset_0_-2px_0_0_transparent] {active
					? 'text-foreground shadow-[inset_0_-2px_0_0_var(--vael-accent-text)]'
					: 'text-muted-foreground'}"
				aria-current={active ? 'page' : undefined}
			>
				{page.label}
			</Button>
		{/each}
	</div>

	<div class="@min-[930px]:hidden" data-vael-part="components-nav-picker">
		<DropdownMenu.Root>
			<DropdownMenu.Trigger>
				{#snippet child({ props })}
					<Button
						variant="outline"
						size="sm"
						class="h-11 min-h-11 w-56 justify-between px-3"
						aria-label="Component pages, current page: {current?.label ?? 'Index'}"
						{...props}
					>
						<span class="truncate">{current?.label ?? 'Index'}</span>
						<ChevronDown aria-hidden="true" />
					</Button>
				{/snippet}
			</DropdownMenu.Trigger>
			<DropdownMenu.Content align="start" class="w-56 p-1.5">
				{#each COMPONENT_PAGES as page (page.href)}
					{@const active = current?.href === page.href}
					<DropdownMenu.Item
						class="min-h-11 w-full justify-start px-2.5 text-muted-foreground {active
							? 'text-foreground'
							: ''}"
						textValue={page.label}
						aria-current={active ? 'page' : undefined}
					>
						{#snippet child({ props })}
							<Button
								variant="ghost"
								size="sm"
								href={page.href}
								data-vael-part="components-nav-menu-link"
								aria-current={active ? 'page' : undefined}
								{...props}
							>
								{page.label}
							</Button>
						{/snippet}
					</DropdownMenu.Item>
				{/each}
			</DropdownMenu.Content>
		</DropdownMenu.Root>
	</div>
</nav>
