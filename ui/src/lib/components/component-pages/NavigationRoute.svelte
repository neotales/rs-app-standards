<script lang="ts">
	import ComponentPageHeader from './ComponentPageHeader.svelte';
	import NavigationDemo from '#lib/components/control-demos/NavigationDemo.svelte';

	interface Props {
		/** Theme value/onChange overrides (tests); default to the shell. */
		themeValue?: string;
		onThemeChange?: (value: string) => void;
	}

	let { themeValue, onThemeChange }: Props = $props();
</script>

<div data-vael-part="component-navigation" class="min-h-0 flex-1 overflow-y-auto px-4 py-6">
	<div class="mx-auto w-full max-w-5xl space-y-8">
		<ComponentPageHeader
			title="Navigation"
			description="Animated tabs, accordion, collapsible, breadcrumb, pagination, context menu, and hover card."
			current="navigation"
			{themeValue}
			{onThemeChange}
		/>
		<NavigationDemo />
	</div>
</div>
