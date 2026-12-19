<script lang="ts">
	import ComponentPageHeader from './ComponentPageHeader.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import * as RadioGroup from '#lib/components/ui/radio-group/index.js';
	import * as Select from '#lib/components/ui/select/index.js';
	import { Separator } from '#lib/components/ui/separator/index.js';
	import { Switch } from '#lib/components/ui/switch/index.js';
	import { Textarea } from '#lib/components/ui/textarea/index.js';
	import { tick } from 'svelte';

	interface Props {
		/** Theme value/onChange overrides (tests); default to the shell. */
		themeValue?: string;
		onThemeChange?: (value: string) => void;
	}

	let { themeValue, onThemeChange }: Props = $props();

	const CATEGORIES = [
		{ value: 'field-note', label: 'Field note' },
		{ value: 'meeting', label: 'Meeting notes' },
		{ value: 'reading', label: 'Reading' },
		{ value: 'sketch', label: 'Sketch' }
	] as const;

	const FILING_OPTIONS = [
		{ value: 'draft', label: 'Draft', description: 'Still being written.' },
		{ value: 'ready', label: 'Ready to file', description: 'Checked and ready for the index.' },
		{ value: 'filed', label: 'Filed', description: 'In the index; the code below is assigned.' }
	] as const;

	const DEFAULTS = {
		title: 'Harbour light at dusk',
		place: 'North pier',
		category: 'field-note',
		body: 'The lamp came on before the boats settled, and three gulls were standing on the rail in the last of the light.',
		priority: 'draft',
		share: false
	} as const;

	let title = $state<string>(DEFAULTS.title);
	let place = $state<string>(DEFAULTS.place);
	let category = $state<string>(DEFAULTS.category);
	let body = $state<string>(DEFAULTS.body);
	let priority = $state<string>(DEFAULTS.priority);
	let share = $state<boolean>(DEFAULTS.share);

	let touchedTitle = $state(false);
	let touchedBody = $state(false);
	let submitAttempted = $state(false);
	let savedSnapshot = $state<string | null>(null);
	let previewOpen = $state(false);
	let resetOpen = $state(false);

	const snapshot = $derived(JSON.stringify({ title, place, category, body, priority, share }));
	const isSaved = $derived(savedSnapshot !== null && savedSnapshot === snapshot);
	const saveStatus = $derived(
		savedSnapshot === null
			? 'Not saved yet.'
			: isSaved
				? 'Saved on this page only. Nothing is stored or sent anywhere.'
				: 'Unsaved changes.'
	);

	const titleError = $derived(title.trim() === '' ? 'Give the entry a title.' : '');
	const bodyError = $derived(
		body.trim().length < 20 ? 'Write at least 20 characters before saving.' : ''
	);
	const showTitleError = $derived(titleError !== '' && (touchedTitle || submitAttempted));
	const showBodyError = $derived(bodyError !== '' && (touchedBody || submitAttempted));
	const categoryLabel = $derived(
		CATEGORIES.find((option) => option.value === category)?.label ?? category
	);
	const priorityLabel = $derived(
		FILING_OPTIONS.find((option) => option.value === priority)?.label ?? priority
	);

	async function handleSubmit(event: SubmitEvent): Promise<void> {
		event.preventDefault();
		submitAttempted = true;
		touchedTitle = true;
		touchedBody = true;
		// Focus the first invalid field now, after the error render, and
		// again after the activation settles: keyboard activation
		// (Enter/Space on the submit button) otherwise restores focus to
		// the button once the click dispatch ends. The rAF path covers
		// pointer activation; the one-time keyup listener covers keyboard.
		const firstInvalidId = () =>
			titleError !== '' ? 'forms-title' : bodyError !== '' ? 'forms-body' : null;
		const immediateId = firstInvalidId();
		if (immediateId !== null) document.getElementById(immediateId)?.focus();
		await tick();
		const invalidId = firstInvalidId();
		if (invalidId !== null) {
			const focusInvalid = () => document.getElementById(invalidId)?.focus();
			focusInvalid();
			requestAnimationFrame(() => requestAnimationFrame(focusInvalid));
			const onKeyUp = () => focusInvalid();
			window.addEventListener('keyup', onKeyUp, { once: true });
			setTimeout(() => window.removeEventListener('keyup', onKeyUp), 1000);
			return;
		}
		// Local-only save: the snapshot stays in page state. Sample
		// input is never written to storage, logged, or sent.
		savedSnapshot = snapshot;
	}

	function confirmReset(): void {
		title = DEFAULTS.title;
		place = DEFAULTS.place;
		category = DEFAULTS.category;
		body = DEFAULTS.body;
		priority = DEFAULTS.priority;
		share = DEFAULTS.share;
		touchedTitle = false;
		touchedBody = false;
		submitAttempted = false;
		savedSnapshot = null;
		previewOpen = false;
	}
</script>

<div data-vael-part="component-forms" class="min-h-0 flex-1 overflow-y-auto px-4 py-6">
	<div class="mx-auto w-full max-w-5xl space-y-8">
		<ComponentPageHeader
			title="Forms"
			description="Write a sample notebook entry with the shared controls. Change the colour theme above and your edits stay."
			{themeValue}
			{onThemeChange}
		/>

		<form novalidate data-vael-save-form onsubmit={handleSubmit} class="max-w-3xl space-y-8">
			<section aria-labelledby="forms-entry-heading" class="space-y-4">
				<h2 id="forms-entry-heading" class="text-base leading-6 font-semibold">Entry</h2>

				<div class="space-y-1.5">
					<Label for="forms-title">Title</Label>
					<Input
						id="forms-title"
						bind:value={title}
						class="h-11 min-h-11"
						aria-invalid={showTitleError ? true : undefined}
						aria-describedby={showTitleError ? 'forms-title-error' : undefined}
						onblur={() => (touchedTitle = true)}
					/>
					{#if showTitleError}
						<p id="forms-title-error" class="text-sm text-[var(--vael-status-danger)]">
							{titleError}
						</p>
					{/if}
				</div>

				<div class="grid gap-4 sm:grid-cols-2">
					<div class="space-y-1.5">
						<Label for="forms-category">Category</Label>
						<Select.Root type="single" bind:value={category}>
							<Select.Trigger
								id="forms-category"
								class="h-11 min-h-11 w-full"
								aria-label="Category: {categoryLabel}"
							>
								<span class="truncate">{categoryLabel}</span>
							</Select.Trigger>
							<Select.Content>
								{#each CATEGORIES as option (option.value)}
									<Select.Item value={option.value} label={option.label} class="min-h-11">
										{option.label}
									</Select.Item>
								{/each}
							</Select.Content>
						</Select.Root>
					</div>

					<div class="space-y-1.5">
						<Label for="forms-place">Where</Label>
						<Input
							id="forms-place"
							bind:value={place}
							class="h-11 min-h-11"
							placeholder="Place, building, or path"
						/>
					</div>
				</div>

				<div class="space-y-1.5">
					<Label for="forms-body">Notebook entry</Label>
					<Textarea
						id="forms-body"
						bind:value={body}
						rows={5}
						class="min-h-32"
						aria-invalid={showBodyError ? true : undefined}
						aria-describedby={showBodyError ? 'forms-body-error' : 'forms-body-hint'}
						onblur={() => (touchedBody = true)}
					/>
					{#if showBodyError}
						<p id="forms-body-error" class="text-sm text-[var(--vael-status-danger)]">
							{bodyError}
						</p>
					{:else}
						<p id="forms-body-hint" class="text-xs text-muted-foreground">
							At least 20 characters.
						</p>
					{/if}
				</div>
			</section>

			<Separator />

			<section aria-labelledby="forms-filing-heading" class="space-y-4">
				<h2 id="forms-filing-heading" class="text-base leading-6 font-semibold">Filing</h2>

				<div class="space-y-1.5">
					<p id="forms-filing-label" class="text-sm leading-none font-medium">Filing state</p>
					<RadioGroup.Root aria-labelledby="forms-filing-label" bind:value={priority} class="gap-1">
						{#each FILING_OPTIONS as option (option.value)}
							<div class="flex min-h-11 items-center gap-3">
								<RadioGroup.Item
									id="forms-priority-{option.value}"
									value={option.value}
									aria-label={option.label}
									class="size-5 shrink-0"
								/>
								<label for="forms-priority-{option.value}" class="min-h-11 flex-1 content-center">
									<span class="block text-sm">{option.label}</span>
									<span class="block text-xs text-muted-foreground">{option.description}</span>
								</label>
							</div>
						{/each}
					</RadioGroup.Root>
				</div>

				<div class="flex min-h-11 items-center gap-3">
					<Switch id="forms-share" bind:checked={share} aria-describedby="forms-share-hint" />
					<Label for="forms-share">Share with the reading group</Label>
				</div>
				<p id="forms-share-hint" class="-mt-2 text-xs text-muted-foreground">
					Off keeps the entry in this notebook. On shows it as shared in the preview only — Lists
					won't change.
				</p>
			</section>

			<Separator />

			<section aria-labelledby="forms-reference-heading" class="space-y-4">
				<h2 id="forms-reference-heading" class="text-base leading-6 font-semibold">Reference</h2>
				<div class="grid gap-4 sm:grid-cols-2">
					<div class="space-y-1.5">
						<Label for="forms-entry-code">Entry code</Label>
						<Input
							id="forms-entry-code"
							value="FN-104"
							readonly
							class="h-11 min-h-11"
							aria-describedby="forms-entry-code-hint"
						/>
						<p id="forms-entry-code-hint" class="text-xs text-muted-foreground">
							Read-only. Assigned when an entry is filed.
						</p>
					</div>
					<div class="space-y-1.5">
						<Label for="forms-archived-title">Archived entry title</Label>
						<Input
							id="forms-archived-title"
							value="Spring index, first draft"
							disabled
							class="h-11 min-h-11"
							aria-describedby="forms-archived-hint"
						/>
						<p id="forms-archived-hint" class="text-xs text-muted-foreground">
							Disabled. Archived entries cannot be edited.
						</p>
					</div>
				</div>
			</section>

			<div class="space-y-3 border-t border-[var(--vael-border-subtle)] pt-4">
				<div class="flex flex-wrap items-center gap-2">
					<Button type="submit" data-vael-save-submit size="sm" class="h-11 min-h-11 px-4">
						Save entry
					</Button>
					<Button
						type="button"
						variant="secondary"
						size="sm"
						class="h-11 min-h-11 px-4"
						aria-expanded={previewOpen}
						aria-controls="forms-preview"
						onclick={() => (previewOpen = !previewOpen)}
					>
						{previewOpen ? 'Hide preview' : 'Preview entry'}
					</Button>
					<Button
						type="button"
						variant="destructive"
						size="sm"
						class="h-11 min-h-11 px-4"
						onclick={() => (resetOpen = true)}
					>
						Reset entry
					</Button>
				</div>
				<p aria-live="polite" class="text-sm text-muted-foreground">{saveStatus}</p>
			</div>
		</form>

		{#if previewOpen}
			<section
				id="forms-preview"
				aria-labelledby="forms-preview-heading"
				class="max-w-3xl space-y-3 border-t border-[var(--vael-border-subtle)] pt-4"
			>
				<h2 id="forms-preview-heading" class="text-base leading-6 font-semibold">Entry preview</h2>
				<dl class="grid gap-x-4 gap-y-2 text-sm sm:grid-cols-[10rem_minmax(0,1fr)]">
					<dt class="text-muted-foreground">Title</dt>
					<dd>{title.trim() === '' ? '—' : title}</dd>
					<dt class="text-muted-foreground">Category</dt>
					<dd>{categoryLabel}</dd>
					<dt class="text-muted-foreground">Where</dt>
					<dd>{place.trim() === '' ? '—' : place}</dd>
					<dt class="text-muted-foreground">Filing state</dt>
					<dd>{priorityLabel}</dd>
					<dt class="text-muted-foreground">Reading group</dt>
					<dd>{share ? 'Shared (preview only)' : 'Not shared'}</dd>
					<dt class="text-muted-foreground">Entry</dt>
					<dd class="whitespace-pre-wrap">{body.trim() === '' ? '—' : body}</dd>
				</dl>
			</section>
		{/if}

		<AlertDialog.Root bind:open={resetOpen}>
			<AlertDialog.Content>
				<AlertDialog.Header>
					<AlertDialog.Title>Reset this entry?</AlertDialog.Title>
					<AlertDialog.Description>
						Your edits on this page will return to the sample values. Workspace files are not
						affected.
					</AlertDialog.Description>
				</AlertDialog.Header>
				<AlertDialog.Footer>
					<AlertDialog.Cancel class="h-11 min-h-11">Keep editing</AlertDialog.Cancel>
					<AlertDialog.Action
						variant="destructive-solid"
						class="h-11 min-h-11"
						onclick={confirmReset}
					>
						Reset entry
					</AlertDialog.Action>
				</AlertDialog.Footer>
			</AlertDialog.Content>
		</AlertDialog.Root>
	</div>
</div>
