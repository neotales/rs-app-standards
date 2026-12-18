<script lang="ts">
	import EditorPaletteSample from '#lib/components/workspace/EditorPaletteSample.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Command from '#lib/components/ui/command/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import {
		EDITOR_PALETTE_SECTIONS,
		editorPaletteOption,
		editorSampleTokens,
		type EditorPaletteOption,
		type EditorPaletteOverrideReason,
		type EditorPalettePreference
	} from '#lib/editor/theme.js';
	import { ChevronDown } from '@lucide/svelte';

	interface Props {
		/** Current editor palette preference (`follow` or a palette id). */
		value?: EditorPalettePreference;
		/** Called with the chosen preference; storage/applying stays with the page. */
		onChange?: (value: EditorPalettePreference) => void;
		/**
		 * Why a chosen palette is currently overridden, or null when
		 * the chosen palette applies (or follow is chosen). While
		 * overridden, the sample shows the application colours the
		 * editor actually renders.
		 */
		forcedReason?: EditorPaletteOverrideReason | null;
	}

	let { value = $bindable('follow'), onChange, forcedReason = null }: Props = $props();

	let open = $state(false);
	let search = $state('');
	let highlighted = $state('');

	const current = $derived(editorPaletteOption(value));
	const highlightedOption = $derived(editorPaletteOption(highlighted || value));
	// While an override forces the application colours, previewing a
	// preset would mislead: show what the editor actually renders.
	const previewTokens = $derived(
		forcedReason ? editorSampleTokens(null) : editorSampleTokens(highlightedOption.palette)
	);

	// Start keyboard navigation on the current palette each time the picker opens.
	$effect(() => {
		if (open) highlighted = current.value;
	});

	function selectPalette(option: EditorPaletteOption): void {
		value = option.value;
		onChange?.(option.value);
		open = false;
		search = '';
	}
</script>

<Dialog.Root bind:open>
	<Dialog.Trigger>
		{#snippet child({ props })}
			<Button
				variant="outline"
				size="sm"
				class="h-11 min-h-11 w-full shrink-0 gap-1.5 px-3"
				aria-label="Editor palette: {current.label}"
				data-vael-part="editor-palette-trigger"
				{...props}
			>
				<span class="min-w-0 flex-1 truncate text-left">{current.label}</span>
				<ChevronDown aria-hidden="true" class="shrink-0" />
			</Button>
		{/snippet}
	</Dialog.Trigger>
	<Dialog.Content
		data-vael-part="editor-palette-dialog"
		class="flex max-h-[88dvh] w-full max-w-[calc(100%_-_2rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-md"
	>
		<Dialog.Header class="shrink-0 px-4 pt-4 pr-14 pb-2">
			<Dialog.Title>Editor palette</Dialog.Title>
			<Dialog.Description>
				Syntax colours for CodeMirror and Monaco, independent of the app colour theme and skin.
			</Dialog.Description>
		</Dialog.Header>
		<Command.Root bind:value={highlighted} label="Editor palettes" class="min-h-0 bg-transparent">
			<Command.Input
				bind:value={search}
				placeholder="Search editor palettes"
				aria-label="Search editor palettes"
				aria-controls="vael-editor-palette-list"
			/>
			<Command.List id="vael-editor-palette-list" class="max-h-[40dvh] pb-2 sm:max-h-80">
				<Command.Empty>No editor palettes match “{search.trim()}”.</Command.Empty>
				{#each EDITOR_PALETTE_SECTIONS as section (section.id)}
					<Command.Group heading={section.label} value={section.id}>
						{#each section.options as option (option.value)}
							{@const isCurrent = option.value === value}
							<Command.Item
								value={option.value}
								keywords={option.keywords}
								data-checked={isCurrent ? 'true' : undefined}
								aria-current={isCurrent ? 'true' : undefined}
								class="min-h-11 px-3 py-2 {isCurrent ? 'bg-accent text-accent-foreground' : ''}"
								onSelect={() => selectPalette(option)}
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
								<span class="shrink-0 text-xs text-muted-foreground">
									{option.mode === null ? 'App' : option.mode === 'dark' ? 'Dark' : 'Light'}
								</span>
							</Command.Item>
						{/each}
					</Command.Group>
				{/each}
			</Command.List>
		</Command.Root>
		<div class="shrink-0 space-y-2 border-t px-4 py-3">
			<EditorPaletteSample tokens={previewTokens} />
			<p data-vael-part="editor-palette-attribution" class="text-xs text-muted-foreground">
				{highlightedOption.attribution}
			</p>
			{#if forcedReason}
				<p class="text-xs text-muted-foreground">
					{forcedReason === 'forced-colors'
						? 'Forced colours are in use, so the editor follows the application colours. Your choice is kept and applies when forced colours turn off.'
						: 'A high-contrast app theme is in use, so the editor follows the application colours. Your choice is kept and applies when the app theme changes.'}
				</p>
			{/if}
		</div>
		<p class="shrink-0 border-t px-4 py-2.5 text-xs text-muted-foreground">
			Current: <span class="font-medium text-foreground">{current.label}</span>
			{#if forcedReason && current.palette}
				<span> (overridden by the application colours above)</span>
			{/if}
		</p>
	</Dialog.Content>
</Dialog.Root>
