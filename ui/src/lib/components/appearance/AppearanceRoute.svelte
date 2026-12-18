<script lang="ts">
	import { PersonalSettingsController } from '#lib/account/controller.svelte.js';
	import {
		SKIN_OPTIONS,
		effectiveSkin,
		shouldLoadSkinArt,
		type SkinId
	} from '#lib/account/skins.js';
	import SkinArt from '#lib/components/account/SkinArt.svelte';
	import EditorPalettePicker from '#lib/components/workspace/EditorPalettePicker.svelte';
	import EditorPaletteSample from '#lib/components/workspace/EditorPaletteSample.svelte';
	import ThemePicker from '#lib/components/workspace/ThemePicker.svelte';
	import * as RadioGroup from '#lib/components/ui/radio-group/index.js';
	import {
		THEME_OPTIONS,
		applyThemePreference,
		storeThemePreference,
		themeOption,
		type ThemePreference
	} from '#lib/theme.js';
	import {
		editorPaletteOption,
		editorSampleTokens,
		isEditorPalettePreference,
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
			editorPaletteOption(localPalette).palette
	);
	const editorPaletteForcedReason = $derived(
		editorPaletteForcedReasonProp ?? shell?.editorPaletteForcedReason ?? null
	);
	const skinArtSkin = $derived(
		shell?.skin ??
			effectiveSkin(account.settings.skin, {
				highContrastTheme: themeValue.startsWith('high-contrast')
			})
	);
	const skinArtEnabled = $derived(
		shell?.skinArtEnabled ??
			shouldLoadSkinArt(account.settings.skin, {
				highContrastTheme: themeValue.startsWith('high-contrast')
			})
	);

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
	<SkinArt
		skin={skinArtSkin}
		variant="panorama"
		artEnabled={skinArtEnabled}
		class="-mx-4 -mt-6 mb-6 h-[36vh] max-h-[420px] min-h-[180px]"
	/>
	<div class="max-w-3xl space-y-8">
		<div class="space-y-2">
			<h1 class="text-base font-semibold">Appearance</h1>
			<p class="text-sm leading-6 text-muted-foreground">
				Colour theme, editor palette, and skins for this local profile. Everything here is stored
				only in this browser and applies at once. A skin is a complete optional environment —
				structure, navigation, headings, panels, and control shapes change around your work, and
				selected art skins show their panorama here — while your colour theme and editor choices
				stay exactly as they are.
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

		<section aria-labelledby="appearance-theme-heading" class="space-y-2">
			<h2 id="appearance-theme-heading" class="text-sm font-semibold">Colour theme</h2>
			<p class="text-sm text-muted-foreground">
				Theme: <span class="font-medium text-foreground">{themeOption(themeValue).label}</span>
			</p>
			<ThemePicker value={themeValue} onChange={handleThemeChange} />
			<p class="text-xs text-muted-foreground">
				Opens the searchable theme picker. System follows your device colour scheme.
			</p>
		</section>

		<section aria-labelledby="appearance-editor-palette-heading" class="space-y-2">
			<h2 id="appearance-editor-palette-heading" class="text-sm font-semibold">Editor palette</h2>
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
					Syntax colours only, for both editor engines. Independent of the app colour theme and
					skin; drafts, caret, selection, and undo are kept.
				</p>
			{/if}
		</section>

		<section aria-labelledby="appearance-skin-heading" class="space-y-2">
			<h2 id="appearance-skin-heading" class="text-sm font-semibold">Skin</h2>
			<p class="text-sm text-muted-foreground">
				Decorative structure and art, independent of your colour theme above. Professional is the
				default and shows no art.
			</p>
			<RadioGroup.Root
				aria-labelledby="appearance-skin-heading"
				value={account.settings.skin}
				onValueChange={(value: string) => account.setSkin(value as SkinId)}
				class="gap-1"
			>
				{#each SKIN_OPTIONS as option (option.id)}
					<div class="flex min-h-11 items-center gap-3">
						<RadioGroup.Item
							id="appearance-skin-{option.id}"
							value={option.id}
							aria-label={option.label}
							class="size-5 shrink-0"
						/>
						<label for="appearance-skin-{option.id}" class="min-h-11 flex-1 content-center">
							<span class="block text-sm">{option.label}</span>
							<span class="block text-xs text-muted-foreground">{option.description}</span>
						</label>
					</div>
				{/each}
			</RadioGroup.Root>
			<p class="text-xs text-muted-foreground">
				Skin art is static. It is skipped on Save-Data and slow connections, and skins turn off
				entirely in high-contrast themes and forced-colors mode. Density and motion remain in
				Personal settings.
			</p>
			<SkinArt
				skin={skinArtSkin}
				variant="companion"
				artEnabled={skinArtEnabled}
				class="h-40 w-full"
			/>
		</section>
	</div>
</div>
