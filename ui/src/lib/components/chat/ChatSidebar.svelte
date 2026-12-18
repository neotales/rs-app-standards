<script lang="ts">
	import type { ChatConversation, ChatController } from '#lib/chat/controller.svelte.js';
	import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Separator } from '#lib/components/ui/separator/index.js';
	import { Pencil, Plus, Trash2, X } from '@lucide/svelte';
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

	// Newest-updated first; the fresh empty active conversation shows too.
	const listed = $derived(
		[...controller.conversations]
			.filter(
				(conversation) =>
					conversation.messages.length > 0 || conversation.id === controller.activeId
			)
			.sort((a, b) => b.updatedAt - a.updatedAt)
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

	function startRename(conversation: ChatConversation): void {
		renamingId = conversation.id;
		renameDraft = conversation.title;
		renameError = '';
	}

	function commitRename(id: string): void {
		if (renameDraft.trim() === '') {
			renameError = 'The name can’t be empty.';
			return;
		}
		if (controller.renameConversation(id, renameDraft)) {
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
		if (target) controller.deleteConversation(target.id);
		await tick();
	}

	function confirmClear(): void {
		clearOpen = false;
		controller.clearConversations();
		onConversationChosen?.();
	}
</script>

<div class="flex min-h-0 flex-1 flex-col">
	<div class="flex items-center gap-2 px-3 pt-3 pb-2">
		<h2 class="text-sm font-semibold">Conversations</h2>
		<Button
			variant="outline"
			size="sm"
			class="ml-auto h-11 min-h-11 px-2"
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
			<ul class="space-y-0.5">
				{#each listed as conversation (conversation.id)}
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
										onclick={() => commitRename(conversation.id)}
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
									onclick={() => (pendingDelete = conversation)}
								>
									<Trash2 />
								</Button>
							</div>
						{/if}
					</li>
				{/each}
			</ul>
		{/if}
	</div>

	<div class="shrink-0 px-3 pb-3">
		<Separator class="mb-3" />
		{#if controller.historyChoice === 'save'}
			<p class="text-xs leading-5 text-muted-foreground">
				History is saved in this browser only (up to 20 conversations per mode). Deleting here
				removes it from this browser.
			</p>
			<Button
				variant="ghost"
				size="sm"
				class="mt-1 h-11 min-h-11 px-2"
				onclick={() => controller.setHistoryChoice('ephemeral')}
			>
				Keep private instead
			</Button>
		{:else if controller.historyChoice === 'ephemeral'}
			<p class="text-xs leading-5 text-muted-foreground">
				Private session: conversations live in memory only and are gone after a reload.
			</p>
			<Button
				variant="ghost"
				size="sm"
				class="mt-1 h-11 min-h-11 px-2"
				onclick={() => controller.setHistoryChoice('save')}
			>
				Save history in this browser
			</Button>
		{:else}
			<p class="text-xs leading-5 text-muted-foreground">
				Choose above whether history is saved in this browser. Until then nothing is stored.
			</p>
		{/if}
		<div class="pt-1">
			<Button
				variant="ghost"
				size="sm"
				class="h-11 min-h-11 px-2 text-destructive"
				disabled={!canClear}
				onclick={() => (clearOpen = true)}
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
		if (!next) pendingDelete = null;
	}}
>
	<AlertDialog.Content>
		<AlertDialog.Header>
			<AlertDialog.Title>Delete this conversation?</AlertDialog.Title>
			<AlertDialog.Description>
				“{pendingDelete?.title ?? ''}” and its messages will be removed
				{#if controller.historyChoice === 'save'}
					from this browser.{:else}from this session.{/if}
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

<AlertDialog.Root bind:open={clearOpen}>
	<AlertDialog.Content>
		<AlertDialog.Header>
			<AlertDialog.Title>Clear all conversations?</AlertDialog.Title>
			<AlertDialog.Description>
				Every conversation in this mode
				{#if controller.historyChoice === 'save'}
					will be removed from this browser.{:else}will be removed from this session.{/if}
				The other mode’s history is not touched. This cannot be undone.
			</AlertDialog.Description>
		</AlertDialog.Header>
		<AlertDialog.Footer>
			<AlertDialog.Cancel class="min-h-11">Keep conversations</AlertDialog.Cancel>
			<AlertDialog.Action variant="destructive-solid" class="min-h-11" onclick={confirmClear}>
				Clear all conversations
			</AlertDialog.Action>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>
