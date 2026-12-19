<script lang="ts">
	import AppShell from '#lib/components/app/AppShell.svelte';
	import FormsRoute from '#lib/components/component-pages/FormsRoute.svelte';
	import ValidationRoute from '#lib/components/component-pages/ValidationRoute.svelte';
	import EventForm from '#lib/components/component-pages/EventForm.svelte';
	import ProfileDialog from '#lib/components/account/ProfileDialog.svelte';
	import { PersonalSettingsController } from '#lib/account/controller.svelte.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import type { EventDraft } from '#lib/components/component-pages/calendar.js';

	interface Props {
		/** Which surface the shell's route child renders. */
		surface?:
			'forms' | 'validation' | 'event-dialog' | 'profile-dialog' | 'send-form' | 'workspace';
		/** Shell pathname (route-scoped save fallback depends on it). */
		pathname?: string;
	}

	let { surface = 'workspace', pathname = '/' }: Props = $props();

	const account = new PersonalSettingsController();
	let profileOpen = $state(false);
	let eventOpen = $state(false);
	let submitted = $state('');
	let sendSubmitted = $state(false);

	const calendars = [{ id: 'work', name: 'Work', colorToken: '--vael-accent' }];
	const initialDraft: EventDraft = {
		calendarId: 'work',
		title: '',
		location: '',
		allDay: false,
		start: '2026-12-20T09:00',
		end: '2026-12-20T10:00'
	};
</script>

<AppShell {pathname}>
	{#if surface === 'forms'}
		<FormsRoute />
	{:else if surface === 'validation'}
		<ValidationRoute />
	{:else if surface === 'event-dialog'}
		<div class="px-4 py-6">
			<Button id="open-event-form" onclick={() => (eventOpen = true)}>Open event form</Button>
			{#if submitted !== ''}
				<p role="status">Submitted: {submitted}</p>
			{/if}
		</div>
		<Dialog.Root bind:open={eventOpen}>
			<Dialog.Content>
				<Dialog.Header>
					<Dialog.Title>New event</Dialog.Title>
					<Dialog.Description>Sample event form.</Dialog.Description>
				</Dialog.Header>
				<EventForm
					idPrefix="harness-event"
					{calendars}
					initial={initialDraft}
					submitLabel="Save event"
					onSubmit={(draft) => {
						submitted = draft.title;
						eventOpen = false;
					}}
					onCancel={() => (eventOpen = false)}
				/>
			</Dialog.Content>
		</Dialog.Root>
	{:else if surface === 'profile-dialog'}
		<div class="px-4 py-6">
			<Button id="open-profile" onclick={() => (profileOpen = true)}>Open profile</Button>
		</div>
		<ProfileDialog bind:open={profileOpen} controller={account} />
	{:else if surface === 'send-form'}
		<!-- A chat/send-style form with no save opt-in: Ctrl+S must never submit it. -->
		<form
			class="space-y-2 px-4 py-6"
			onsubmit={(event) => {
				event.preventDefault();
				sendSubmitted = true;
			}}
		>
			<Label for="send-draft">Message</Label>
			<Input id="send-draft" />
			<Button type="submit">Send</Button>
			{#if sendSubmitted}<p role="status">Sent</p>{/if}
		</form>
	{/if}
</AppShell>
