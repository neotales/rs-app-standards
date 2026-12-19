<script lang="ts">
	import ThemePicker from '#lib/components/workspace/ThemePicker.svelte';
	import {
		THEME_OPTIONS,
		applyThemePreference,
		storeThemePreference,
		type ThemePreference
	} from '#lib/theme.js';
	import { APP_SHELL_CONTEXT, type AppShellContext } from '#lib/shell-context.js';
	import { getContext, type Snippet } from 'svelte';

	interface Props {
		/** Page heading. */
		title: string;
		/** One plain sentence describing the working page. */
		description: string;
		/** Extra page actions shown beside the title (AI page badge/clear). */
		actions?: Snippet;
		/** Theme value/onChange overrides (standalone tests, no shell). */
		themeValue?: string;
		onThemeChange?: (value: string) => void;
	}

	let { title, description, actions, themeValue: themeValueProp, onThemeChange }: Props = $props();

	const shell = getContext<AppShellContext | undefined>(APP_SHELL_CONTEXT);
	// Fallback used only when no shell is present (standalone tests).
	// In the app the shell masthead already carries the one theme
	// picker, so this header never renders a second selector.
	let localTheme = $state<string>('system');

	const themeValue = $derived(themeValueProp ?? shell?.themeValue ?? localTheme);

	function handleThemeChange(value: string): void {
		if (onThemeChange) {
			onThemeChange(value);
			return;
		}
		if (shell) {
			shell.onThemeChange(value);
			return;
		}
		const option = THEME_OPTIONS.find((entry) => entry.value === value);
		if (!option) return;
		const preference = option.value as ThemePreference;
		localTheme = preference;
		applyThemePreference(preference, document.documentElement);
		storeThemePreference(preference);
	}
</script>

<div class="flex flex-wrap items-center gap-x-5 gap-y-3">
	<div class="min-w-0 flex-1 space-y-1 max-sm:basis-full">
		<h1 class="text-xl leading-7 font-semibold">{title}</h1>
		<p class="max-w-xl text-sm leading-6 text-muted-foreground">{description}</p>
	</div>
	{#if actions}
		<div class="flex flex-wrap items-center gap-2">
			{@render actions()}
		</div>
	{/if}
	{#if !shell}
		<ThemePicker value={themeValue} onChange={handleThemeChange} />
	{/if}
</div>
