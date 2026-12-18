<script lang="ts">
	import ComponentPageHeader from './ComponentPageHeader.svelte';
	import ChartsDemo from '#lib/components/control-demos/ChartsDemo.svelte';

	interface Props {
		/** Theme value/onChange overrides (tests); default to the shell. */
		themeValue?: string;
		onThemeChange?: (value: string) => void;
	}

	let { themeValue, onThemeChange }: Props = $props();
</script>

<div data-vael-part="component-charts" class="min-h-0 flex-1 overflow-y-auto px-4 py-6">
	<div class="mx-auto w-full max-w-5xl space-y-8">
		<ComponentPageHeader
			title="Charts"
			description="Interactive line, bar, and donut charts over the bundled files, with filtering and a data table."
			current="charts"
			{themeValue}
			{onThemeChange}
		/>
		<ChartsDemo />
	</div>
</div>
