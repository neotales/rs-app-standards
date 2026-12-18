<script lang="ts">
	import { splitFencedCode } from '#lib/chat/client.js';
	import type { ChatController } from '#lib/chat/controller.svelte.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Textarea } from '#lib/components/ui/textarea/index.js';
	import { Plus, SendHorizontal, Square, X } from '@lucide/svelte';
	import { onMount } from 'svelte';

	interface Props {
		controller: ChatController;
		onClose: () => void;
	}

	let { controller, onClose }: Props = $props();

	let draft = $state('');
	let composerElement = $state<HTMLTextAreaElement | null>(null);
	let scrollerElement = $state<HTMLDivElement | null>(null);
	let stickToBottom = $state(true);

	onMount(() => {
		composerElement?.focus();
	});

	// Follow the stream only while the reader is already at the bottom;
	// scrolling up stops the follow so a reply never yanks the view away.
	$effect(() => {
		const last = controller.messages[controller.messages.length - 1];
		void controller.messages.length;
		void last?.text;
		void last?.status;
		if (scrollerElement && stickToBottom) {
			scrollerElement.scrollTop = scrollerElement.scrollHeight;
		}
	});

	function handleScroll(): void {
		const el = scrollerElement;
		if (!el) return;
		stickToBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
	}

	function handleResize(): void {
		if (scrollerElement && stickToBottom) {
			scrollerElement.scrollTop = scrollerElement.scrollHeight;
		}
	}

	function submit(): void {
		const text = draft;
		if (text.trim() === '' || controller.busy) return;
		draft = '';
		stickToBottom = true;
		void controller.send(text);
		composerElement?.focus();
	}

	function handleComposerKeydown(event: KeyboardEvent): void {
		if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
			event.preventDefault();
			submit();
		}
	}

	function handlePaneKeydown(event: KeyboardEvent): void {
		if (event.key === 'Escape') onClose();
	}
</script>

<svelte:window onkeydown={handlePaneKeydown} onresize={handleResize} />

<section data-vael-part="chat" aria-label="Chat" class="flex h-full min-h-0 flex-col bg-background">
	<header class="hairline-b flex h-12 shrink-0 items-center gap-2 px-3">
		<h2 class="text-sm font-semibold">Chat</h2>
		<div class="ml-auto flex items-center gap-1">
			<Button
				variant="ghost"
				size="sm"
				disabled={controller.busy || !controller.hasConversation}
				onclick={() => controller.newChat()}
			>
				<Plus />
				New chat
			</Button>
			<Button variant="ghost" size="icon-sm" aria-label="Close chat" onclick={onClose}>
				<X />
			</Button>
		</div>
	</header>

	{#if controller.errorMessage !== null}
		<div
			role="alert"
			data-vael-part="status-alert"
			class="hairline-b shrink-0 bg-[var(--vael-status-danger-tint)] px-3 py-2 text-sm text-[var(--vael-status-danger)]"
		>
			{controller.errorMessage}
		</div>
	{/if}

	<div bind:this={scrollerElement} class="min-h-0 flex-1 overflow-y-auto" onscroll={handleScroll}>
		{#if controller.messages.length === 0}
			<div class="space-y-2 px-4 py-6 text-sm text-muted-foreground">
				<p>No messages yet.</p>
				<p>
					Ask a question about this project. Only the text you type is sent — workspace files are
					not shared automatically.
				</p>
			</div>
		{:else}
			{#each controller.messages as message, index (message.id)}
				<article class="px-4 py-3 {index < controller.messages.length - 1 ? 'hairline-b' : ''}">
					<p class="text-xs font-semibold text-muted-foreground">
						{message.role === 'user' ? 'You' : 'Assistant'}
					</p>
					{#if message.text !== ''}
						<div class="mt-1 space-y-2">
							{#each splitFencedCode(message.text) as segment, segmentIndex (segmentIndex)}
								{#if segment.type === 'code'}
									<pre
										class="overflow-x-auto rounded-md border bg-[var(--vael-bg-sunken)] px-3 py-2 font-mono text-[12.5px] leading-5 select-text">{segment.text}</pre>
								{:else if segment.text.trim() !== '' || segmentIndex === 0}
									<p class="text-sm leading-6 break-words whitespace-pre-wrap select-text">
										{segment.text}
									</p>
								{/if}
							{/each}
						</div>
					{:else if message.status === 'streaming'}
						<p class="mt-1 text-sm text-muted-foreground">Replying…</p>
					{/if}
					{#if message.status === 'error'}
						<p role="alert" class="mt-1 text-sm text-destructive">{message.errorText}</p>
					{:else if message.status === 'cancelled'}
						<p class="mt-1 text-xs text-muted-foreground">Stopped</p>
					{/if}
				</article>
			{/each}
		{/if}
	</div>

	<form
		class="hairline-t shrink-0 px-3 py-3"
		onsubmit={(event) => {
			event.preventDefault();
			submit();
		}}
	>
		<label class="sr-only" for="chat-composer">Chat message</label>
		<Textarea
			id="chat-composer"
			bind:ref={composerElement}
			bind:value={draft}
			rows={3}
			placeholder="Message the local chat server"
			class="max-h-40 min-h-16 resize-none"
			onkeydown={handleComposerKeydown}
		/>
		<div class="flex items-center gap-2 pt-2">
			<p class="text-xs text-muted-foreground">Enter to send · Shift+Enter for a new line</p>
			<div class="ml-auto flex items-center gap-2">
				{#if controller.busy}
					<Button type="button" variant="outline" size="sm" onclick={() => controller.stop()}>
						<Square />
						Stop
					</Button>
				{:else}
					<Button type="submit" size="sm" disabled={draft.trim() === ''}>
						<SendHorizontal />
						Send
					</Button>
				{/if}
			</div>
		</div>
	</form>
</section>
