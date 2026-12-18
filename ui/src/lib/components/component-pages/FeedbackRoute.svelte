<script lang="ts">
	import ComponentPageHeader from './ComponentPageHeader.svelte';
	import FeedbackDemo from '#lib/components/control-demos/FeedbackDemo.svelte';

	interface Props {
		/** Theme value/onChange overrides (tests); default to the shell. */
		themeValue?: string;
		onThemeChange?: (value: string) => void;
	}

	let { themeValue, onThemeChange }: Props = $props();
</script>

<div data-vael-part="component-feedback" class="min-h-0 flex-1 overflow-y-auto px-4 py-6">
	<div class="mx-auto w-full max-w-5xl space-y-8">
		<ComponentPageHeader
			title="Feedback"
			description="Alerts, badges, tooltips, popovers, progress, loading states, and toasts with undo."
			current="feedback"
			{themeValue}
			{onThemeChange}
		/>
		<FeedbackDemo />
	</div>
</div>
