<script lang="ts">
	import { PersonalSettingsController } from '#lib/account/controller.svelte.js';
	import ThemeArt from '#lib/components/app/ThemeArt.svelte';
	import EditorPalettePicker from '#lib/components/workspace/EditorPalettePicker.svelte';
	import EditorPaletteSample from '#lib/components/workspace/EditorPaletteSample.svelte';
	import ThemePicker from '#lib/components/workspace/ThemePicker.svelte';
	import {
		THEME_OPTIONS,
		applyThemePreference,
		storeThemePreference,
		themeOption,
		type ThemePreference
	} from '#lib/theme.js';
	import {
		expressiveThemeId,
		hasThemeScene,
		shouldLoadThemeArt,
		themeScene
	} from '#lib/theme-scenes.js';
	import {
		editorPaletteOption,
		editorSampleTokens,
		isEditorPalettePreference,
		resolveEffectiveEditorPaletteForTheme,
		storeEditorPalettePreference,
		type EditorPalette,
		type EditorPaletteOverrideReason,
		type EditorPalettePreference
	} from '#lib/editor/theme.js';
	import { APP_SHELL_CONTEXT, type AppShellContext } from '#lib/shell-context.js';
	import { getContext, onMount } from 'svelte';

	interface Props {
		/** Local-profile settings override (tests); defaults to shell context. */
		account?: PersonalSettingsController;
		/** Theme value/onChange overrides (tests); default to shell context. */
		themeValue?: string;
		onThemeChange?: (value: string) => void;
		/** Editor palette overrides (tests); default to shell context. */
		editorPaletteValue?: string;
		onEditorPaletteChange?: (value: string) => void;
		editorPaletteEffective?: EditorPalette | null;
		editorPaletteForcedReason?: EditorPaletteOverrideReason | null;
	}

	let {
		account: accountProp,
		themeValue: themeValueProp,
		onThemeChange: onThemeChangeProp,
		editorPaletteValue: editorPaletteValueProp,
		onEditorPaletteChange: onEditorPaletteChangeProp,
		editorPaletteEffective: editorPaletteEffectiveProp,
		editorPaletteForcedReason: editorPaletteForcedReasonProp
	}: Props = $props();

	const shell = getContext<AppShellContext | undefined>(APP_SHELL_CONTEXT);
	// svelte-ignore state_referenced_locally
	const standaloneAccount = accountProp ?? shell?.account ?? new PersonalSettingsController();
	const account = standaloneAccount;

	let localTheme = $state<string>('system');
	let localPalette = $state<EditorPalettePreference>('follow');

	const themeValue = $derived(themeValueProp ?? shell?.themeValue ?? localTheme);
	const editorPaletteValue = $derived(
		editorPaletteValueProp ?? shell?.editorPaletteValue ?? localPalette
	);
	const editorPaletteEffective = $derived(
		editorPaletteEffectiveProp ??
			shell?.editorPaletteEffective ??
			resolveEffectiveEditorPaletteForTheme(localPalette, themeValue).palette
	);
	const editorPaletteForcedReason = $derived(
		editorPaletteForcedReasonProp ?? shell?.editorPaletteForcedReason ?? null
	);
	// Art follows the one whole-theme choice: the expressive theme the
	// preference selects, fetched only when the data-saving gates allow.
	const artThemeId = $derived(shell?.expressiveThemeId ?? expressiveThemeId(themeValue));
	const artEnabled = $derived(shell?.themeArtEnabled ?? shouldLoadThemeArt(themeValue, {}));
	// Art-free themes (no registered scene) show no panorama block and
	// reserve no companion space: the preview is the shell colours and
	// structure only, with no empty image placeholder.
	const previewHasScene = $derived(hasThemeScene(artThemeId));
	const previewScene = $derived(themeScene(artThemeId));
	// Landscape spots preview at intrinsic 3:2; panoramas at 1440/420.
	const previewAspect = $derived(previewScene?.landscapeSrc !== undefined ? '3 / 2' : '1440 / 420');

	onMount(() => {
		// Standalone rendering (tests) has no shell to load settings.
		if (!shell && !accountProp) account.load();
	});

	function handleThemeChange(value: string): void {
		if (onThemeChangeProp) {
			onThemeChangeProp(value);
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

	function handleEditorPaletteChange(value: string): void {
		if (!isEditorPalettePreference(value)) return;
		if (onEditorPaletteChangeProp) {
			onEditorPaletteChangeProp(value);
			return;
		}
		if (shell) {
			shell.onEditorPaletteChange(value);
			return;
		}
		localPalette = value;
		storeEditorPalettePreference(value);
	}
</script>

<div class="min-h-0 flex-1 overflow-y-auto px-4 py-6">
	<div
		class="mx-auto grid w-full max-w-5xl gap-x-8 gap-y-6 [grid-template-areas:'head'_'theme'_'preview'_'palette'] lg:grid-cols-[minmax(0,1fr)_360px] lg:[grid-template-areas:'head_head'_'theme_preview'_'palette_preview']"
	>
		<div class="space-y-2 [grid-area:head]">
			<h1 class="text-xl leading-7 font-semibold">Appearance</h1>
			<p class="text-sm leading-6 text-muted-foreground">
				Changes apply immediately in this browser.
			</p>
			{#if account.storageError !== null}
				<p
					role="alert"
					data-vael-part="status-alert"
					class="rounded-md bg-[var(--vael-status-danger-tint)] px-3 py-2 text-sm text-[var(--vael-status-danger)]"
				>
					{account.storageError}
				</p>
			{/if}
		</div>

		<section aria-labelledby="appearance-theme-heading" class="space-y-2 [grid-area:theme]">
			<h2 id="appearance-theme-heading" class="text-base leading-6 font-semibold">Theme</h2>
			<p class="text-sm text-muted-foreground">
				One whole choice: colour, structure, and artwork follow together. System follows your device
				colour scheme.
			</p>
			<ThemePicker value={themeValue} onChange={handleThemeChange} />
			<p class="text-xs text-muted-foreground">
				Artwork is static and is skipped on Save-Data, reduced-data, and slow connections; your
				theme colours stay either way. Density and motion remain in Personal settings.
			</p>
		</section>

		<aside aria-label="Theme preview" class="self-start [grid-area:preview] lg:sticky lg:top-6">
			<div
				data-vael-part="theme-preview"
				class="space-y-3 rounded-[var(--vael-radius-md)] border border-[var(--vael-border-default)] bg-[var(--vael-bg-surface)] p-3"
			>
				<div
					aria-hidden="true"
					class="flex items-center gap-2 border-b border-[var(--vael-border-subtle)] pb-2"
				>
					<span class="text-sm font-semibold">fieldnotes</span>
					<span class="ml-auto flex gap-1.5">
						<span class="h-2 w-10 rounded-full bg-[var(--vael-bg-sunken)]"></span>
						<span class="h-2 w-10 rounded-full bg-[var(--vael-bg-sunken)]"></span>
						<span class="h-2 w-10 rounded-full bg-[var(--vael-bg-sunken)]"></span>
					</span>
				</div>
				{#if previewHasScene && artEnabled}
					<ThemeArt
						themeId={artThemeId}
						variant="panorama"
						{artEnabled}
						style="aspect-ratio: {previewAspect}"
						class="w-full rounded-[var(--vael-radius-sm)]"
					/>
				{:else if previewHasScene}
					<div
						aria-hidden="true"
						style="aspect-ratio: {previewAspect}"
						class="flex w-full items-center justify-center rounded-[var(--vael-radius-sm)] border border-dashed border-[var(--vael-border-default)] bg-[var(--vael-bg-sunken)] text-xs text-muted-foreground"
					>
						No artwork
					</div>
				{/if}
				<div class="flex items-center gap-3 border-t border-[var(--vael-border-subtle)] pt-3">
					{#if previewHasScene}
						<ThemeArt
							themeId={artThemeId}
							variant="companion"
							{artEnabled}
							class="hidden h-14 w-14 shrink-0 rounded-[var(--vael-radius-sm)] sm:block"
						/>
					{/if}
					<div class="min-w-0">
						<p class="text-sm font-medium">{themeOption(themeValue).label} preview</p>
						<p class="text-xs text-muted-foreground">
							The actual shell structure, with this theme applied.
						</p>
					</div>
				</div>
			</div>
		</aside>

		<section
			aria-labelledby="appearance-editor-palette-heading"
			class="space-y-2 [grid-area:palette]"
		>
			<h2 id="appearance-editor-palette-heading" class="text-base leading-6 font-semibold">
				Editor palette
			</h2>
			<p class="text-sm text-muted-foreground">
				Palette: <span class="font-medium text-foreground">
					{editorPaletteOption(editorPaletteValue).label}
				</span>
			</p>
			<EditorPalettePicker
				value={editorPaletteValue}
				onChange={handleEditorPaletteChange}
				forcedReason={editorPaletteForcedReason}
			/>
			<EditorPaletteSample tokens={editorSampleTokens(editorPaletteEffective)} />
			{#if editorPaletteForcedReason}
				<p class="text-xs text-muted-foreground">
					{editorPaletteForcedReason === 'forced-colors'
						? 'Forced colours are in use, so the editor follows the application colours. Your choice is kept.'
						: 'A high-contrast app theme is in use, so the editor follows the application colours. Your choice is kept.'}
				</p>
			{:else}
				<p class="text-xs text-muted-foreground">
					Syntax colours only, for both editor engines. Independent of the whole theme above;
					drafts, caret, selection, and undo are kept.
				</p>
			{/if}
		</section>
	</div>
</div>
