<script lang="ts">
	import type { PersonalSettingsController } from '#lib/account/controller.svelte.js';
	import ApplicationDefaultsDialog from '#lib/components/account/ApplicationDefaultsDialog.svelte';
	import LocalAvatar from '#lib/components/account/LocalAvatar.svelte';
	import PersonalSettingsSheet from '#lib/components/account/PersonalSettingsSheet.svelte';
	import ProfileDialog from '#lib/components/account/ProfileDialog.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.js';
	import { Settings, UserRound } from '@lucide/svelte';

	interface Props {
		/** Whether the shared Personal settings sheet is open (shell-owned,
		    so the shell's Global settings cog can open the same surface). */
		settingsOpen?: boolean;
		/** Shared personal-settings state owned by the page. */
		controller: PersonalSettingsController;
		/** Current theme preference, passed through to personal settings. */
		themeValue?: string;
		/** Called when the appearance picker chooses a theme. */
		onThemeChange?: (value: string) => void;
		/** Current editor palette preference, passed through to personal settings. */
		editorPaletteValue?: string;
		/** Called when the editor palette picker chooses a palette. */
		onEditorPaletteChange?: (value: string) => void;
		/** Palette the editor actually renders now, or null when following the app colours. */
		editorPaletteEffective?: import('#lib/editor/theme.js').EditorPalette | null;
		/** Why a chosen palette is overridden, or null when none is. */
		editorPaletteForcedReason?: import('#lib/editor/theme.js').EditorPaletteOverrideReason | null;
	}

	let {
		settingsOpen = $bindable(false),
		controller,
		themeValue = 'system',
		onThemeChange,
		editorPaletteValue = 'follow',
		onEditorPaletteChange,
		editorPaletteEffective = null,
		editorPaletteForcedReason = null
	}: Props = $props();

	let profileOpen = $state(false);
	let defaultsOpen = $state(false);
</script>

<DropdownMenu.Root>
	<DropdownMenu.Trigger>
		{#snippet child({ props })}
			<Button
				variant="ghost"
				class="size-11 min-h-11 min-w-11 shrink-0 rounded-full p-0"
				data-vael-part="account-trigger"
				aria-label="Account menu for {controller.settings
					.displayName} — local profile in this browser only, no sign-in"
				title="Local profile — this browser only (no sign-in)"
				{...props}
			>
				<LocalAvatar
					portrait={controller.portrait}
					displayName={controller.settings.displayName}
					class="size-8"
				/>
			</Button>
		{/snippet}
	</DropdownMenu.Trigger>
	<DropdownMenu.Content align="end" class="w-[calc(100vw_-_1.5rem)] max-w-72 p-1.5">
		<DropdownMenu.Label class="px-2 py-1.5">
			<span class="block truncate text-sm font-medium text-foreground">
				{controller.settings.displayName}
			</span>
			<span class="block text-xs font-normal">Local profile · this browser only</span>
		</DropdownMenu.Label>
		<DropdownMenu.Separator />
		<DropdownMenu.Group>
			<DropdownMenu.Item class="min-h-11 px-2.5" onSelect={() => (profileOpen = true)}>
				<UserRound aria-hidden="true" />
				<span>Profile</span>
				<span class="ml-auto text-xs text-muted-foreground">Name and portrait</span>
			</DropdownMenu.Item>
			<DropdownMenu.Item class="min-h-11 px-2.5" onSelect={() => (settingsOpen = true)}>
				<Settings aria-hidden="true" />
				<span>Personal settings</span>
				<span class="ml-auto text-xs text-muted-foreground">
					Theme · editor palette · density · motion
				</span>
			</DropdownMenu.Item>
		</DropdownMenu.Group>
		<DropdownMenu.Separator />
		<DropdownMenu.Group>
			<DropdownMenu.GroupHeading>Application defaults preview</DropdownMenu.GroupHeading>
			<DropdownMenu.Item class="min-h-11 px-2.5" onSelect={() => (defaultsOpen = true)}>
				<span>Preview local defaults</span>
				<span class="ml-auto text-xs text-muted-foreground">This browser only</span>
			</DropdownMenu.Item>
		</DropdownMenu.Group>
	</DropdownMenu.Content>
</DropdownMenu.Root>

<ProfileDialog bind:open={profileOpen} {controller} />
<PersonalSettingsSheet
	bind:open={settingsOpen}
	{controller}
	{themeValue}
	{onThemeChange}
	{editorPaletteValue}
	{onEditorPaletteChange}
	{editorPaletteEffective}
	{editorPaletteForcedReason}
/>
<ApplicationDefaultsDialog bind:open={defaultsOpen} {controller} {themeValue} />
