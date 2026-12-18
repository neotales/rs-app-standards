<script lang="ts">
	import ComponentPageHeader from './ComponentPageHeader.svelte';
	import InputsDemo from '#lib/components/control-demos/InputsDemo.svelte';

	interface Props {
		/** Theme value/onChange overrides (tests); default to the shell. */
		themeValue?: string;
		onThemeChange?: (value: string) => void;
	}

	let { themeValue, onThemeChange }: Props = $props();
</script>

<div data-vael-part="component-inputs" class="min-h-0 flex-1 overflow-y-auto px-4 py-6">
	<div class="mx-auto w-full max-w-5xl space-y-8">
		<ComponentPageHeader
			title="Inputs"
			description="Checkbox, combobox, slider, toggle group, calendar/range pickers, and a code input over live sample state."
			current="inputs"
			{themeValue}
			{onThemeChange}
		/>
		<InputsDemo />
	</div>
</div>
