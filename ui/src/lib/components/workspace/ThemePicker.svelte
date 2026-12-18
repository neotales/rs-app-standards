<script lang="ts">
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Command from '#lib/components/ui/command/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import {
		THEME_PICKER_SECTIONS,
		themeOption,
		type ThemeOption,
		type ThemePreference
	} from '#lib/theme.js';
	import { ChevronDown, Palette } from '@lucide/svelte';

	interface Props {
		/** Current theme preference (`system` or a built-in theme id). */
		value: ThemePreference;
		/** Called with the chosen preference on Apply; storage/applying stays with the page. */
		onChange?: (value: ThemePreference) => void;
	}

	let { value = $bindable('system'), onChange }: Props = $props();

	let open = $state(false);
	let search = $state('');
	let highlighted = $state('');
	/** Staged choice: selecting a row stages it; Apply commits, Cancel discards. */
	let pending = $state('');

	const current = $derived(themeOption(value));
	const pendingOption = $derived(themeOption(pending || value));

	// Start each opening on the current theme, staged but not yet applied.
	$effect(() => {
		if (open) {
			highlighted = current.value;
			pending = current.value;
		}
	});

	function stageTheme(option: ThemeOption): void {
		pending = option.value;
		highlighted = option.value;
	}

	function applyPending(): void {
		value = pendingOption.value;
		onChange?.(pendingOption.value);
		open = false;
		search = '';
	}

	function cancelPending(): void {
		open = false;
		search = '';
	}

	function keywords(option: ThemeOption): string[] {
		return [
			option.label,
			option.value,
			option.group ?? 'system',
			option.mode ?? 'dark light',
			...option.swatches.map((swatch) => swatch.name)
		];
	}
</script>

<Dialog.Root bind:open>
	<Dialog.Trigger>
		{#snippet child({ props })}
			<Button
				variant="outline"
				size="sm"
				class="h-11 min-h-11 shrink-0 gap-1.5 px-2.5"
				aria-label="Appearance: {current.label}"
				{...props}
			>
				<Palette aria-hidden="true" class="max-[520px]:hidden" />
				<span class="max-w-24 truncate min-[521px]:max-w-36">{current.label}</span>
				<ChevronDown aria-hidden="true" />
			</Button>
		{/snippet}
	</Dialog.Trigger>
	<Dialog.Content
		data-vael-part="appearance-dialog"
		class="flex max-h-[88dvh] w-full max-w-[calc(100%_-_2rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-md"
	>
		<Dialog.Header class="shrink-0 px-4 pt-4 pr-14 pb-2">
			<Dialog.Title>Choose a theme</Dialog.Title>
			<Dialog.Description>
				One choice owns the whole appearance. System follows your device setting.
			</Dialog.Description>
		</Dialog.Header>
		<Command.Root bind:value={highlighted} label="Appearance themes" class="min-h-0 bg-transparent">
			<Command.Input
				bind:value={search}
				placeholder="Search themes"
				aria-label="Search themes"
				aria-controls="vael-theme-list"
			/>
			<Command.List id="vael-theme-list" class="max-h-[52dvh] pb-2 sm:max-h-96">
				<Command.Empty>No themes match “{search.trim()}”.</Command.Empty>
				{#each THEME_PICKER_SECTIONS as section (section.id)}
					<Command.Group heading={section.label} value={section.id}>
						{#each section.options as option (option.value)}
							{@const isCurrent = option.value === value}
							{@const isPending = option.value === pending}
							<Command.Item
								value={option.value}
								keywords={keywords(option)}
								data-checked={isPending ? 'true' : undefined}
								aria-current={isCurrent ? 'true' : undefined}
								class="min-h-11 px-3 py-2 {isPending ? 'bg-accent text-accent-foreground' : ''}"
								onSelect={() => stageTheme(option)}
							>
								<span class="flex shrink-0 items-center">
									{#each option.swatches as swatch (swatch.name)}
										<span
											role="img"
											aria-label="{swatch.name} {swatch.value}"
											title="{swatch.name} {swatch.value}"
											data-vael-swatch={swatch.name.toLowerCase()}
											class="-ml-1 size-5 shrink-0 rounded-full ring-1 ring-border first:ml-0"
											style="background-color: {swatch.value}"
										></span>
									{/each}
								</span>
								<span class="min-w-0 truncate">{option.label}</span>
								{#if isCurrent}
									<span class="ml-auto shrink-0 text-xs text-muted-foreground">Current</span>
								{:else if isPending}
									<span class="ml-auto shrink-0 text-xs">Selected</span>
								{/if}
								<span
									class="shrink-0 text-xs {isCurrent || isPending
										? ''
										: 'ml-auto'} text-muted-foreground"
								>
									{option.mode === null
										? 'Dark / light'
										: option.mode === 'dark'
											? 'Dark'
											: 'Light'}
								</span>
							</Command.Item>
						{/each}
					</Command.Group>
				{/each}
			</Command.List>
		</Command.Root>
		<div
			class="flex shrink-0 items-center gap-2 border-t px-4 py-2.5"
			data-vael-part="appearance-dialog-footer"
		>
			<p class="min-w-0 truncate text-xs text-muted-foreground">
				Current: <span class="font-medium text-foreground">{current.label}</span>
				{#if pending !== '' && pending !== value}
					· Chosen: <span class="font-medium text-foreground">{pendingOption.label}</span>
				{/if}
			</p>
			<span class="ml-auto flex shrink-0 gap-2">
				<Button variant="outline" size="sm" class="min-h-11" onclick={cancelPending}>Cancel</Button>
				<Button size="sm" class="min-h-11" onclick={applyPending}>Apply theme</Button>
			</span>
		</div>
	</Dialog.Content>
</Dialog.Root>
