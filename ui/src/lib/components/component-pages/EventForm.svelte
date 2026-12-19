<script lang="ts">
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import * as Select from '#lib/components/ui/select/index.js';
	import { Switch } from '#lib/components/ui/switch/index.js';
	import {
		validateEventDraft,
		type EventDraft,
		type EventField,
		type SampleCalendar
	} from './calendar.js';
	import { onDestroy, tick } from 'svelte';

	interface Props {
		/** Prefix for stable field ids inside this form instance. */
		idPrefix: string;
		/** Calendars offered in the calendar select. */
		calendars: SampleCalendar[];
		/** Initial values; the form owns its edited copy from here on. */
		initial: EventDraft;
		/** Submit button label (`Add event` or `Save event`). */
		submitLabel: string;
		/** Called with a validated draft when the form is submitted. */
		onSubmit: (draft: EventDraft) => void;
		/** When given, a Cancel button closes without saving. */
		onCancel?: () => void;
	}

	let { idPrefix, calendars, initial, submitLabel, onSubmit, onCancel }: Props = $props();

	// Field order for error focus: the first invalid field in this
	// list receives focus on a failed submit.
	const FIELD_ORDER: EventField[] = ['title', 'calendarId', 'start', 'end', 'location'];

	// The form mounts fresh on each dialog/sheet open, so seeding
	// its edited copy from `initial` once is the intended behaviour.
	// svelte-ignore state_referenced_locally
	let draft = $state<EventDraft>({ ...initial });
	let touched = $state<Partial<Record<EventField, boolean>>>({});
	let submitAttempted = $state(false);
	// Set when the form unmounts (dialog/sheet closed, Escape, or
	// navigation away) so a submit still settling across `tick()`
	// never tries to focus a field that is no longer there.
	let disposed = false;
	onDestroy(() => {
		disposed = true;
	});

	const errors = $derived(validateEventDraft(draft, calendars));
	const calendarLabel = $derived(
		calendars.find((calendar) => calendar.id === draft.calendarId)?.name ?? 'Choose a calendar'
	);

	function showError(field: EventField): boolean {
		return errors[field] !== undefined && (touched[field] === true || submitAttempted);
	}

	function errorId(field: EventField): string {
		return `${idPrefix}-${field}-error`;
	}

	/**
	 * Switching between timed and all-day converts the bounds keeping
	 * the same local dates: timed-to-all-day keeps the start date and
	 * the last occupied date; all-day-to-timed defaults to 09:00–10:00
	 * on the first date (or the single date).
	 */
	function handleAllDayChange(checked: boolean): void {
		if (checked === draft.allDay) return;
		if (checked) {
			const startDate = draft.start.slice(0, 10);
			let endDate = draft.end.slice(0, 10);
			if (draft.end.slice(11, 16) === '00:00' && draft.end > draft.start && endDate > startDate) {
				// Timed end at midnight occupies up to the previous day.
				const parts = endDate.split('-').map(Number);
				const previous = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] - 1));
				endDate = `${previous.getUTCFullYear()}-${String(previous.getUTCMonth() + 1).padStart(2, '0')}-${String(previous.getUTCDate()).padStart(2, '0')}`;
			}
			draft = { ...draft, allDay: true, start: startDate, end: endDate };
		} else {
			const startDate = draft.start.slice(0, 10);
			const endDate = draft.end === draft.start ? startDate : draft.end.slice(0, 10);
			draft = {
				...draft,
				allDay: false,
				start: `${startDate}T09:00`,
				end: `${endDate}T10:00`
			};
		}
	}

	function fieldElementId(field: EventField): string {
		return `${idPrefix}-${field}`;
	}

	async function handleSubmit(event: SubmitEvent): Promise<void> {
		event.preventDefault();
		submitAttempted = true;
		for (const field of FIELD_ORDER) touched[field] = true;
		const firstInvalid = (): EventField | null =>
			FIELD_ORDER.find((field) => errors[field] !== undefined) ?? null;
		if (firstInvalid() !== null) {
			// Focus the first invalid field once, on submit only,
			// after the error render. No delayed callbacks are left
			// behind: an immediate Tab, Escape, or close after
			// submitting keeps that focus/close instead of being
			// overridden, and `disposed` guards the tick
			// continuation if the form unmounted meanwhile.
			await tick();
			const invalid = firstInvalid();
			if (!disposed && invalid !== null) {
				document.getElementById(fieldElementId(invalid))?.focus();
			}
			return;
		}
		onSubmit({ ...draft });
	}
</script>

<form novalidate data-vael-save-form onsubmit={handleSubmit} class="space-y-4">
	<div class="space-y-1.5">
		<Label for="{idPrefix}-title">Title</Label>
		<Input
			id="{idPrefix}-title"
			bind:value={draft.title}
			class="h-11 min-h-11"
			placeholder="Event title"
			aria-invalid={showError('title') ? true : undefined}
			aria-describedby={showError('title') ? errorId('title') : undefined}
			onblur={() => (touched.title = true)}
		/>
		{#if showError('title')}
			<p id={errorId('title')} class="text-sm text-[var(--vael-status-danger)]">
				{errors.title}
			</p>
		{/if}
	</div>

	<div class="grid gap-4 sm:grid-cols-2">
		<div class="space-y-1.5">
			<Label for="{idPrefix}-calendarId">Calendar</Label>
			<Select.Root type="single" bind:value={draft.calendarId}>
				<Select.Trigger
					id="{idPrefix}-calendarId"
					class="h-11 min-h-11 w-full"
					aria-label="Calendar: {calendarLabel}"
					aria-invalid={showError('calendarId') ? true : undefined}
					aria-describedby={showError('calendarId') ? errorId('calendarId') : undefined}
					onfocus={() => (touched.calendarId = true)}
				>
					<span class="truncate">{calendarLabel}</span>
				</Select.Trigger>
				<Select.Content>
					{#each calendars as calendar (calendar.id)}
						<Select.Item value={calendar.id} label={calendar.name} class="min-h-11">
							{calendar.name}
						</Select.Item>
					{/each}
				</Select.Content>
			</Select.Root>
			{#if showError('calendarId')}
				<p id={errorId('calendarId')} class="text-sm text-[var(--vael-status-danger)]">
					{errors.calendarId}
				</p>
			{/if}
		</div>

		<div class="space-y-1.5">
			<Label for="{idPrefix}-location">Location (optional)</Label>
			<Input
				id="{idPrefix}-location"
				bind:value={draft.location}
				class="h-11 min-h-11"
				placeholder="Place"
				aria-invalid={showError('location') ? true : undefined}
				aria-describedby={showError('location') ? errorId('location') : undefined}
				onblur={() => (touched.location = true)}
			/>
			{#if showError('location')}
				<p id={errorId('location')} class="text-sm text-[var(--vael-status-danger)]">
					{errors.location}
				</p>
			{/if}
		</div>
	</div>

	<div class="flex min-h-11 items-center gap-3">
		<Switch
			id="{idPrefix}-all-day"
			checked={draft.allDay}
			onCheckedChange={handleAllDayChange}
			aria-label="All-day event"
		/>
		<Label for="{idPrefix}-all-day">All-day event</Label>
	</div>

	{#if draft.allDay}
		<div class="grid gap-4 sm:grid-cols-2">
			<div class="space-y-1.5">
				<Label for="{idPrefix}-start">Start date</Label>
				<Input
					id="{idPrefix}-start"
					type="date"
					bind:value={draft.start}
					class="h-11 min-h-11"
					aria-invalid={showError('start') ? true : undefined}
					aria-describedby={showError('start') ? errorId('start') : undefined}
					onblur={() => (touched.start = true)}
				/>
				{#if showError('start')}
					<p id={errorId('start')} class="text-sm text-[var(--vael-status-danger)]">
						{errors.start}
					</p>
				{/if}
			</div>
			<div class="space-y-1.5">
				<Label for="{idPrefix}-end">End date</Label>
				<Input
					id="{idPrefix}-end"
					type="date"
					bind:value={draft.end}
					class="h-11 min-h-11 tabular-nums"
					aria-invalid={showError('end') ? true : undefined}
					aria-describedby={showError('end') ? errorId('end') : undefined}
					onblur={() => (touched.end = true)}
				/>
				{#if showError('end')}
					<p id={errorId('end')} class="text-sm text-[var(--vael-status-danger)]">
						{errors.end}
					</p>
				{/if}
				<p class="text-xs text-muted-foreground">The end date is the last day of the event.</p>
			</div>
		</div>
	{:else}
		<div class="grid gap-4 sm:grid-cols-2">
			<div class="space-y-1.5">
				<Label for="{idPrefix}-start">Starts at</Label>
				<Input
					id="{idPrefix}-start"
					type="datetime-local"
					bind:value={draft.start}
					class="h-11 min-h-11 tabular-nums"
					aria-invalid={showError('start') ? true : undefined}
					aria-describedby={showError('start') ? errorId('start') : undefined}
					onblur={() => (touched.start = true)}
				/>
				{#if showError('start')}
					<p id={errorId('start')} class="text-sm text-[var(--vael-status-danger)]">
						{errors.start}
					</p>
				{/if}
			</div>
			<div class="space-y-1.5">
				<Label for="{idPrefix}-end">Ends at</Label>
				<Input
					id="{idPrefix}-end"
					type="datetime-local"
					bind:value={draft.end}
					class="h-11 min-h-11 tabular-nums"
					aria-invalid={showError('end') ? true : undefined}
					aria-describedby={showError('end') ? errorId('end') : undefined}
					onblur={() => (touched.end = true)}
				/>
				{#if showError('end')}
					<p id={errorId('end')} class="text-sm text-[var(--vael-status-danger)]">
						{errors.end}
					</p>
				{/if}
			</div>
		</div>
	{/if}

	<div class="flex flex-wrap gap-2 pt-1">
		<Button type="submit" data-vael-save-submit size="sm" class="h-11 min-h-11 px-4">
			{submitLabel}
		</Button>
		{#if onCancel}
			<Button
				type="button"
				variant="secondary"
				size="sm"
				class="h-11 min-h-11 px-4"
				onclick={onCancel}
			>
				Cancel
			</Button>
		{/if}
	</div>
</form>
