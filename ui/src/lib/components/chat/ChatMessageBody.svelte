<script lang="ts">
	import type { ChatMessage } from '#lib/chat/controller.svelte.js';
	import { CHAT_HISTORY_LIMITS } from '#lib/chat/history.js';
	import { splitMessageSegments } from '#lib/chat/render.js';
	import ChatCodeBlock from '#lib/components/chat/ChatCodeBlock.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Check, Copy, RotateCcw } from '@lucide/svelte';
	import { onDestroy } from 'svelte';

	interface Props {
		/** Transcript entry to render (always as text, never HTML). */
		message: ChatMessage;
		/** True for the most recent assistant entry (retry offered there). */
		isLastAssistant: boolean;
		/** True while any turn is streaming (retry offered off). */
		busy: boolean;
		/** True only when this message is its conversation's retry target. */
		retryable?: boolean;
		/** Re-run this message's turn; only from an explicit user action. */
		onRetry?: () => void;
	}

	let { message, isLastAssistant, busy, retryable = false, onRetry }: Props = $props();

	let copied = $state(false);
	let copyFailed = $state(false);
	let copiedTimer: ReturnType<typeof setTimeout> | null = null;

	onDestroy(() => {
		if (copiedTimer !== null) clearTimeout(copiedTimer);
	});

	/** Copy the message text; failures surface inline with a retry. */
	async function copyMessage(): Promise<void> {
		try {
			if (!navigator.clipboard?.writeText) throw new Error('clipboard unavailable');
			await navigator.clipboard.writeText(message.text);
		} catch {
			copyFailed = true;
			copied = false;
			return;
		}
		copyFailed = false;
		copied = true;
		if (copiedTimer !== null) clearTimeout(copiedTimer);
		copiedTimer = setTimeout(() => {
			copied = false;
			copiedTimer = null;
		}, 2000);
	}

	const segments = $derived(splitMessageSegments(message.text));
	const showRetry = $derived(
		message.role === 'assistant' &&
			isLastAssistant &&
			retryable &&
			!busy &&
			onRetry !== undefined &&
			(message.status === 'error' ||
				message.status === 'cancelled' ||
				message.status === 'interrupted')
	);
	/** Live text over the save cap, or a saved copy already cut to it. */
	const overSaveCap = $derived(
		Array.from(message.text).length > CHAT_HISTORY_LIMITS.maxMessageChars
	);
</script>

<div>
	<p class="text-xs font-semibold text-muted-foreground">
		{message.role === 'user' ? 'You' : 'Assistant'}
	</p>

	{#if message.text !== ''}
		<div class="mt-1 space-y-2">
			{#each segments as segment, index (index)}
				{#if segment.type === 'code'}
					<ChatCodeBlock code={segment.text} lang={segment.lang} />
				{:else if segment.text.trim() !== '' || index === 0}
					<p class="text-sm leading-6 break-words whitespace-pre-wrap select-text">
						{segment.text}
					</p>
				{/if}
			{/each}
		</div>
	{:else if message.status === 'streaming'}
		<p class="mt-1 text-sm text-muted-foreground" aria-live="polite">Replying…</p>
	{/if}

	{#if message.status === 'error'}
		<p role="alert" class="mt-1 text-sm text-[var(--vael-status-danger)]">
			{message.errorText ?? 'Something went wrong. Please try again.'}
		</p>
	{:else if message.status === 'cancelled'}
		<p class="mt-1 text-xs text-muted-foreground">Stopped</p>
	{:else if message.status === 'interrupted'}
		<p class="mt-1 text-xs text-muted-foreground">
			Interrupted — this reply did not finish before the page was reloaded. The partial text above
			is kept.
		</p>
	{:else if message.status === 'streaming' && message.text !== ''}
		<p class="mt-1 text-xs text-muted-foreground" aria-live="polite">Replying…</p>
	{/if}

	{#if overSaveCap}
		<p class="mt-1 text-xs text-muted-foreground">
			Long message — only the first {CHAT_HISTORY_LIMITS.maxMessageChars.toLocaleString()} characters
			are saved; the rest is shown until reload.
		</p>
	{:else if message.truncated}
		<p class="mt-1 text-xs text-muted-foreground">
			Saved copy truncated at {CHAT_HISTORY_LIMITS.maxMessageChars.toLocaleString()} characters.
		</p>
	{/if}

	{#if message.role === 'assistant' && message.status !== 'streaming'}
		<div class="mt-3 flex flex-wrap items-center gap-1">
			{#if message.text.trim() !== ''}
				<Button
					variant="ghost"
					size="sm"
					class="h-11 min-h-11 px-2"
					onclick={() => void copyMessage()}
					aria-label="Copy message"
				>
					{#if copied}
						<Check />
						Copied
					{:else if copyFailed}
						<Copy />
						Retry copy
					{:else}
						<Copy />
						Copy
					{/if}
				</Button>
			{/if}
			{#if showRetry}
				<Button
					variant="ghost"
					size="sm"
					class="h-11 min-h-11 px-2"
					onclick={() => onRetry?.()}
					aria-label="Try again"
				>
					<RotateCcw />
					Try again
				</Button>
			{/if}
		</div>
		{#if copyFailed}
			<p role="alert" class="mt-1 text-xs text-muted-foreground">
				The message could not be copied in this browser. Select the message text above to copy it
				manually.
			</p>
		{/if}
	{/if}
</div>
