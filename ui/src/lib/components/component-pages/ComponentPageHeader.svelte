<script lang="ts">
	import ThemePicker from '#lib/components/workspace/ThemePicker.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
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
		/** Which component page is showing, for the sibling links. */
		current:
			| 'index'
			| 'forms'
			| 'lists'
			| 'ai'
			| 'inputs'
			| 'validation'
			| 'feedback'
			| 'navigation'
			| 'charts'
			| 'calendar';
		/** Extra page actions shown beside the title (AI page badge/clear). */
		actions?: Snippet;
		/** Theme value/onChange overrides (standalone tests, no shell). */
		themeValue?: string;
		onThemeChange?: (value: string) => void;
	}

	let {
		title,
		description,
		current,
		actions,
		themeValue: themeValueProp,
		onThemeChange
	}: Props = $props();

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
		<div class="flex items-center gap-2">
			{@render actions()}
		</div>
	{/if}
	{#if !shell}
		<ThemePicker value={themeValue} onChange={handleThemeChange} />
	{/if}

	<nav aria-label="Component pages" class="flex flex-wrap gap-1">
		<Button
			variant={current === 'index' ? 'secondary' : 'ghost'}
			size="sm"
			href="/components"
			class="h-11 min-h-11 px-3"
			aria-current={current === 'index' ? 'page' : undefined}
		>
			Index
		</Button>
		<Button
			variant={current === 'forms' ? 'secondary' : 'ghost'}
			size="sm"
			href="/components/forms"
			class="h-11 min-h-11 px-3"
			aria-current={current === 'forms' ? 'page' : undefined}
		>
			Forms
		</Button>
		<Button
			variant={current === 'lists' ? 'secondary' : 'ghost'}
			size="sm"
			href="/components/lists"
			class="h-11 min-h-11 px-3"
			aria-current={current === 'lists' ? 'page' : undefined}
		>
			Lists &amp; dialogs
		</Button>
		<Button
			variant={current === 'ai' ? 'secondary' : 'ghost'}
			size="sm"
			href="/components/ai"
			class="h-11 min-h-11 px-3"
			aria-current={current === 'ai' ? 'page' : undefined}
		>
			AI elements
		</Button>
		<Button
			variant={current === 'inputs' ? 'secondary' : 'ghost'}
			size="sm"
			href="/components/inputs"
			class="h-11 min-h-11 px-3"
			aria-current={current === 'inputs' ? 'page' : undefined}
		>
			Inputs
		</Button>
		<Button
			variant={current === 'validation' ? 'secondary' : 'ghost'}
			size="sm"
			href="/components/validation"
			class="h-11 min-h-11 px-3"
			aria-current={current === 'validation' ? 'page' : undefined}
		>
			Validation
		</Button>
		<Button
			variant={current === 'feedback' ? 'secondary' : 'ghost'}
			size="sm"
			href="/components/feedback"
			class="h-11 min-h-11 px-3"
			aria-current={current === 'feedback' ? 'page' : undefined}
		>
			Feedback
		</Button>
		<Button
			variant={current === 'navigation' ? 'secondary' : 'ghost'}
			size="sm"
			href="/components/navigation"
			class="h-11 min-h-11 px-3"
			aria-current={current === 'navigation' ? 'page' : undefined}
		>
			Navigation
		</Button>
		<Button
			variant={current === 'charts' ? 'secondary' : 'ghost'}
			size="sm"
			href="/components/charts"
			class="h-11 min-h-11 px-3"
			aria-current={current === 'charts' ? 'page' : undefined}
		>
			Charts
		</Button>
		<Button
			variant={current === 'calendar' ? 'secondary' : 'ghost'}
			size="sm"
			href="/components/calendar"
			class="h-11 min-h-11 px-3"
			aria-current={current === 'calendar' ? 'page' : undefined}
		>
			Calendar
		</Button>
	</nav>
</div>
