<script lang="ts">
	import ComponentPageHeader from './ComponentPageHeader.svelte';
	import ValidationDemo from '#lib/components/control-demos/ValidationDemo.svelte';

	interface Props {
		/** Theme value/onChange overrides (tests); default to the shell. */
		themeValue?: string;
		onThemeChange?: (value: string) => void;
	}

	let { themeValue, onThemeChange }: Props = $props();
</script>

<div data-vael-part="component-validation" class="min-h-0 flex-1 overflow-y-auto px-4 py-6">
	<div class="mx-auto w-full max-w-5xl space-y-8">
		<ComponentPageHeader
			title="Validation"
			description="Blur and submit validation with a linked error summary, focus to the first error, and reset."
			current="validation"
			{themeValue}
			{onThemeChange}
		/>
		<ValidationDemo />
	</div>
</div>
