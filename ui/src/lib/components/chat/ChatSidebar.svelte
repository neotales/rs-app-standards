<script lang="ts">
	import type { ChatConversation, ChatController } from '#lib/chat/controller.svelte.js';
	import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Separator } from '#lib/components/ui/separator/index.js';
	import { Pencil, Plus, Save, Trash2, X } from '@lucide/svelte';
	import { tick } from 'svelte';

	interface Props {
		controller: ChatController;
		/** Called after choosing/creating a conversation (closes a narrow sheet). */
		onConversationChosen?: () => void;
	}

	let { controller, onConversationChosen }: Props = $props();

	// This sidebar renders twice (desktop aside + narrow sheet); keep ids unique.
	const instanceKey = Math.random().toString(36).slice(2, 10);

	let renamingId = $state<string | null>(null);
	let renameDraft = $state('');
	let renameError = $state('');
	let pendingDelete = $state<ChatConversation | null>(null);
	let clearOpen = $state(false);
	let deleteSavedOpen = $state(false);
	let rootEl = $state<HTMLDivElement | null>(null);
	let openerEl: HTMLElement | null = null;

	// Newest-updated first; the fresh empty active conversation shows too.
	const listed = $derived(
		[...controller.conversations]
			.filter(
				(conversation) =>
					conversation.messages.length > 0 || conversation.id === controller.activeId
			)
			.sort((a, b) => b.updatedAt - a.updatedAt)
	);
	const savedListed = $derived(listed.filter((c) => c.origin !== 'private'));
	const privateListed = $derived(listed.filter((c) => c.origin === 'private'));
	const savedHeading = $derived(
		controller.historyChoice === 'ephemeral' ? 'Previously saved' : 'Saved in this browser'
	);
	const canClear = $derived(
		!controller.busy && controller.conversations.some((c) => c.messages.length > 0)
	);

	function formatDate(ts: number): string {
		try {
			return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
		} catch {
			return '';
		}
	}

	function rememberOpener(event: MouseEvent): void {
		openerEl = event.currentTarget instanceof HTMLElement ? event.currentTarget : null;
	}

	/** Return keyboard focus to the control that opened a dialog (or New). */
	async function restoreFocus(): Promise<void> {
		const opener = openerEl;
		openerEl = null;
		await tick();
		if (opener?.isConnected && !(opener instanceof HTMLButtonElement && opener.disabled)) {
			opener.focus();
			// A closing dialog's own focus scope can land after our first
			// attempt; re-assert once more on the next tick if needed.
			await tick();
			if (document.activeElement !== opener && opener.isConnected) opener.focus();
			// The dialog's own focus scope finishes restoring a beat later
			// (to <body> when nothing was focused before it opened);
			// re-assert ours after that cleanup has run.
			await new Promise((resolve) => setTimeout(resolve, 60));
			if (document.activeElement !== opener && opener.isConnected) opener.focus();
			return;
		}
		const fallback =
			rootEl?.querySelector<HTMLElement>('[data-chat-new]') ??
			rootEl?.querySelector<HTMLElement>('button:not([disabled])');
		fallback?.focus();
	}

	function startRename(conversation: ChatConversation): void {
		renamingId = conversation.id;
		renameDraft = conversation.title;
		renameError = '';
	}

	async function commitRename(id: string): Promise<void> {
		if (renameDraft.trim() === '') {
			renameError = 'The name can’t be empty.';
			return;
		}
		if (await controller.renameConversation(id, renameDraft)) {
			renamingId = null;
			renameError = '';
		}
	}

	function handleRenameKeydown(event: KeyboardEvent, id: string): void {
		if (event.key === 'Enter') {
			event.preventDefault();
			commitRename(id);
		} else if (event.key === 'Escape') {
			event.stopPropagation();
			renamingId = null;
			renameError = '';
		}
	}

	function choose(id: string): void {
		if (controller.selectConversation(id)) onConversationChosen?.();
	}

	function createNew(): void {
		if (controller.newConversation()) onConversationChosen?.();
	}

	async function confirmDelete(): Promise<void> {
		const target = pendingDelete;
		pendingDelete = null;
		if (target) await controller.deleteConversation(target.id);
		await restoreFocus();
	}

	async function confirmClear(): Promise<void> {
		clearOpen = false;
		await controller.clearConversations();
		void restoreFocus();
		onConversationChosen?.();
	}

	async function confirmDeleteSaved(): Promise<void> {
		deleteSavedOpen = false;
		await controller.deleteSavedHistory();
		void restoreFocus();
	}

	/** Plural helper for saved-on-disk copy. */
	function savedCountText(count: number): string {
		return `${count} previously saved ${count === 1 ? 'conversation is' : 'conversations are'} still in this browser.`;
	}
</script>

{#snippet conversationItem(conversation: ChatConversation)}
	<li>
		{#if renamingId === conversation.id}
			<div class="space-y-1.5 px-1 py-1">
				<label class="sr-only" for={`rename-${instanceKey}-${conversation.id}`}>
					Conversation name
				</label>
				<Input
					id={`rename-${instanceKey}-${conversation.id}`}
					value={renameDraft}
					maxlength={80}
					aria-describedby={renameError
						? `rename-error-${instanceKey}-${conversation.id}`
						: undefined}
					oninput={(event) => (renameDraft = event.currentTarget.value)}
					onkeydown={(event) => handleRenameKeydown(event, conversation.id)}
				/>
				{#if renameError}
					<p
						id={`rename-error-${instanceKey}-${conversation.id}`}
						role="alert"
						class="text-xs text-destructive"
					>
						{renameError}
					</p>
				{/if}
				<div class="flex gap-1">
					<Button
						size="sm"
						class="h-11 min-h-11 px-2"
						disabled={controller.busy}
						onclick={() => void commitRename(conversation.id)}
					>
						Save name
					</Button>
					<Button
						variant="ghost"
						size="sm"
						class="h-11 min-h-11 px-2"
						onclick={() => {
							renamingId = null;
							renameError = '';
						}}
					>
						<X />
						Cancel
					</Button>
				</div>
			</div>
		{:else}
			<div class="flex items-center gap-0.5">
				<Button
					variant={conversation.id === controller.activeId ? 'secondary' : 'ghost'}
					class="h-auto min-h-11 min-w-0 flex-1 justify-start px-2 py-1.5 text-left"
					disabled={controller.busy}
					aria-current={conversation.id === controller.activeId ? 'true' : undefined}
					aria-label={`Open conversation: ${conversation.title}`}
					onclick={() => choose(conversation.id)}
				>
					<span class="min-w-0">
						<span class="block truncate text-sm">{conversation.title}</span>
						<span class="block text-xs text-muted-foreground">
							{conversation.messages.length}
							{conversation.messages.length === 1 ? 'message' : 'messages'} · {formatDate(
								conversation.updatedAt
							)}
						</span>
					</span>
				</Button>
				{#if conversation.origin === 'private' && controller.historyChoice === 'save'}
					<Button
						variant="ghost"
						size="icon-sm"
						class="h-11 min-h-11 w-11 shrink-0"
						disabled={controller.busy}
						aria-label={`Save conversation ${conversation.title} to this browser`}
						title="Save this conversation to this browser"
						onclick={() => void controller.promoteConversation(conversation.id)}
					>
						<Save />
					</Button>
				{/if}
				<Button
					variant="ghost"
					size="icon-sm"
					class="h-11 min-h-11 w-11 shrink-0"
					disabled={controller.busy}
					aria-label={`Rename conversation ${conversation.title}`}
					onclick={() => startRename(conversation)}
				>
					<Pencil />
				</Button>
				<Button
					variant="ghost"
					size="icon-sm"
					class="h-11 min-h-11 w-11 shrink-0"
					disabled={controller.busy}
					aria-label={`Delete conversation ${conversation.title}`}
					onclick={(event) => {
						rememberOpener(event);
						pendingDelete = conversation;
					}}
				>
					<Trash2 />
				</Button>
			</div>
		{/if}
	</li>
{/snippet}

{#snippet conversationGroup(heading: string, items: ChatConversation[])}
	{#if items.length > 0}
		<h3 class="px-2 pt-2 pb-1 text-xs font-semibold text-muted-foreground">{heading}</h3>
		<ul class="space-y-0.5">
			{#each items as conversation (conversation.id)}
				{@render conversationItem(conversation)}
			{/each}
		</ul>
	{/if}
{/snippet}

<div bind:this={rootEl} class="flex min-h-0 flex-1 flex-col">
	<div class="flex items-center gap-2 px-3 pt-3 pb-2">
		<h2 class="text-sm font-semibold">Conversations</h2>
		<Button
			variant="outline"
			size="sm"
			class="ml-auto h-11 min-h-11 px-2"
			data-chat-new="true"
			disabled={controller.busy}
			onclick={createNew}
		>
			<Plus />
			New
		</Button>
	</div>

	<div class="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
		{#if listed.length === 0}
			<p class="px-2 py-3 text-sm text-muted-foreground">No conversations yet.</p>
		{:else}
			{@render conversationGroup(savedHeading, savedListed)}
			{@render conversationGroup('This session only', privateListed)}
		{/if}
	</div>

	<div class="shrink-0 px-3 pb-3">
		<Separator class="mb-3" />
		{#if controller.historyChoice === 'save'}
			<p class="text-xs leading-5 text-muted-foreground">
				History is saved in this browser only (up to 20 conversations per mode). Conversations under
				“This session only” are not saved unless you save them explicitly. Deleting a saved
				conversation removes it here and from storage.
			</p>
			<Button
				variant="ghost"
				size="sm"
				class="mt-1 h-11 min-h-11 px-2"
				onclick={() => void controller.setHistoryChoice('ephemeral')}
			>
				Keep private instead
			</Button>
		{:else if controller.historyChoice === 'ephemeral'}
			<p class="text-xs leading-5 text-muted-foreground">
				Private session: new conversations live in memory only and are gone after a reload.
				Previously saved conversations stay in this browser until you delete them — private mode
				does not erase them.
			</p>
			{#if controller.diskSavedCount > 0}
				<p class="mt-1 text-xs leading-5 text-muted-foreground">
					{savedCountText(controller.diskSavedCount)}
				</p>
				<Button
					variant="ghost"
					size="sm"
					class="mt-1 h-11 min-h-11 px-2 text-destructive"
					disabled={controller.busy}
					onclick={(event) => {
						rememberOpener(event);
						deleteSavedOpen = true;
					}}
				>
					<Trash2 />
					Delete saved history
				</Button>
			{/if}
			<div>
				<Button
					variant="ghost"
					size="sm"
					class="mt-1 h-11 min-h-11 px-2"
					onclick={() => void controller.setHistoryChoice('save')}
				>
					Save history in this browser
				</Button>
			</div>
		{:else}
			<p class="text-xs leading-5 text-muted-foreground">
				Choose above whether history is saved in this browser. Until then nothing new is stored.
				{#if controller.diskSavedCount > 0}
					{savedCountText(controller.diskSavedCount)}
				{/if}
			</p>
			{#if controller.diskSavedCount > 0}
				<Button
					variant="ghost"
					size="sm"
					class="mt-1 h-11 min-h-11 px-2 text-destructive"
					disabled={controller.busy}
					onclick={(event) => {
						rememberOpener(event);
						deleteSavedOpen = true;
					}}
				>
					<Trash2 />
					Delete saved history
				</Button>
			{/if}
		{/if}
		<div class="pt-1">
			<Button
				variant="ghost"
				size="sm"
				class="h-11 min-h-11 px-2 text-destructive"
				disabled={!canClear}
				onclick={(event) => {
					rememberOpener(event);
					clearOpen = true;
				}}
			>
				<Trash2 />
				Clear all conversations
			</Button>
		</div>
	</div>
</div>

<AlertDialog.Root
	open={pendingDelete !== null}
	onOpenChange={(next) => {
		if (!next) {
			pendingDelete = null;
			void restoreFocus();
		}
	}}
>
	<AlertDialog.Content>
		<AlertDialog.Header>
			<AlertDialog.Title>Delete this conversation?</AlertDialog.Title>
			<AlertDialog.Description>
				“{pendingDelete?.title ?? ''}”
				{#if pendingDelete?.origin === 'private'}
					will be removed from this session only. It was never saved in this browser.
				{:else}
					and its stored copy will be removed from this browser.
				{/if}
				This cannot be undone.
			</AlertDialog.Description>
		</AlertDialog.Header>
		<AlertDialog.Footer>
			<AlertDialog.Cancel class="min-h-11">Keep conversation</AlertDialog.Cancel>
			<AlertDialog.Action
				variant="destructive-solid"
				class="min-h-11"
				onclick={() => void confirmDelete()}
			>
				Delete conversation
			</AlertDialog.Action>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>

<AlertDialog.Root
	open={clearOpen}
	onOpenChange={(next) => {
		clearOpen = next;
		if (!next) void restoreFocus();
	}}
>
	<AlertDialog.Content>
		<AlertDialog.Header>
			<AlertDialog.Title>Clear all conversations?</AlertDialog.Title>
			<AlertDialog.Description>
				{#if controller.historyChoice === 'ephemeral'}
					Every conversation listed here will be removed from this session. Previously saved
					conversations listed here are also deleted from this browser; saved history that is not
					listed stays until you use “Delete saved history”.
				{:else}
					Every conversation listed here will be removed. Saved conversations are deleted from this
					browser; “This session only” conversations are removed from this session.
				{/if}
				The other mode’s history is not touched. This cannot be undone.
			</AlertDialog.Description>
		</AlertDialog.Header>
		<AlertDialog.Footer>
			<AlertDialog.Cancel class="min-h-11">Keep conversations</AlertDialog.Cancel>
			<AlertDialog.Action
				variant="destructive-solid"
				class="min-h-11"
				onclick={() => void confirmClear()}
			>
				Clear all conversations
			</AlertDialog.Action>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>

<AlertDialog.Root
	open={deleteSavedOpen}
	onOpenChange={(next) => {
		deleteSavedOpen = next;
		if (!next) void restoreFocus();
	}}
>
	<AlertDialog.Content>
		<AlertDialog.Header>
			<AlertDialog.Title>Delete all saved history?</AlertDialog.Title>
			<AlertDialog.Description>
				{controller.diskSavedCount}
				{controller.diskSavedCount === 1 ? 'saved conversation' : 'saved conversations'}
				in this mode will be removed from this browser. Conversations under “This session only” are not
				affected. This cannot be undone.
			</AlertDialog.Description>
		</AlertDialog.Header>
		<AlertDialog.Footer>
			<AlertDialog.Cancel class="min-h-11">Keep saved history</AlertDialog.Cancel>
			<AlertDialog.Action
				variant="destructive-solid"
				class="min-h-11"
				onclick={() => void confirmDeleteSaved()}
			>
				Delete saved history
			</AlertDialog.Action>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>
