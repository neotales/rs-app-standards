<script lang="ts">
	import AiCodeBlock from '#lib/components/ai-elements/AiCodeBlock.svelte';
	import type { AiMessage } from '#lib/components/ai-elements/controller.svelte.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Check, Copy, Pencil, RotateCcw } from '@lucide/svelte';
	import { onDestroy } from 'svelte';

	interface Props {
		/** Transcript entry to render (rendered as text only, never HTML). */
		message: AiMessage;
		/** True for the most recent assistant entry (actions/follow-ups offered). */
		isLastAssistant: boolean;
		/** True while any answer is streaming (destructive edits offered off). */
		busy: boolean;
		/** Load a user turn back into the composer for editing. */
		onEdit?: (text: string) => void;
		/** Re-run this assistant message's prompt. */
		onRegenerate?: (messageId: string) => void;
		/** Send a suggested follow-up question as a new turn. */
		onFollowUp?: (prompt: string) => void;
	}

	let { message, isLastAssistant, busy, onEdit, onRegenerate, onFollowUp }: Props = $props();

	let copied = $state(false);
	let copyFailed = $state(false);
	let copiedTimer: ReturnType<typeof setTimeout> | null = null;

	onDestroy(() => {
		if (copiedTimer !== null) clearTimeout(copiedTimer);
	});

	const paragraphs = $derived(
		message.text.split(/\n{2,}/).filter((paragraph) => paragraph.trim() !== '')
	);

	/** Full copyable text: the answer, plus its code and sources when present. */
	function copyText(): string {
		const parts: string[] = [message.text];
		if (message.code) {
			parts.push(
				`${message.code.path}:${message.code.startLine}–${message.code.endLine}\n${message.code.code}`
			);
		}
		if (message.sources && message.sources.length > 0) {
			parts.push(
				'Sources:\n' +
					message.sources
						.map((source) => `${source.path}:${source.line} ${source.excerpt}`)
						.join('\n')
			);
		}
		return parts.join('\n\n');
	}

	/** Copy the answer; failures surface inline with a retry, never silently. */
	async function copyAnswer(): Promise<void> {
		try {
			if (!navigator.clipboard?.writeText) throw new Error('clipboard unavailable');
			await navigator.clipboard.writeText(copyText());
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
</script>

<article class="px-4 py-4">
	<div class="flex items-center gap-2">
		<p class="text-xs font-semibold text-muted-foreground">
			{message.role === 'user' ? 'You' : 'Notebook assistant'}
		</p>
		{#if message.role === 'user' && onEdit && !busy}
			<Button
				variant="ghost"
				size="sm"
				class="ml-auto h-11 min-h-11 shrink-0 px-2"
				onclick={() => onEdit?.(message.text)}
				aria-label={`Edit your earlier question: ${message.text}`}
			>
				<Pencil />
				Edit
			</Button>
		{/if}
	</div>

	{#if message.role === 'user'}
		<p class="mt-1 text-sm leading-6 break-words whitespace-pre-wrap select-text">{message.text}</p>
	{:else if message.status === 'error'}
		<p role="alert" class="mt-1 text-sm text-[var(--vael-status-danger)]">
			{message.errorText ?? 'This answer could not be prepared locally.'}
		</p>
		{#if onRegenerate && isLastAssistant}
			<div class="mt-3 flex flex-wrap items-center gap-1">
				<Button
					variant="ghost"
					size="sm"
					class="h-11 min-h-11 px-2"
					onclick={() => onRegenerate(message.id)}
					aria-label="Try again"
				>
					<RotateCcw />
					Try again
				</Button>
			</div>
		{/if}
	{:else}
		{#if paragraphs.length > 0}
			<div class="mt-1 space-y-2">
				{#each paragraphs as paragraph, index (index)}
					<p class="text-sm leading-6 break-words whitespace-pre-wrap select-text">{paragraph}</p>
				{/each}
			</div>
		{:else if message.status === 'streaming'}
			<p class="mt-1 text-sm text-muted-foreground" aria-live="polite">Answering…</p>
		{/if}

		{#if message.status === 'done' && message.code}
			<div class="mt-3">
				<AiCodeBlock code={message.code} />
			</div>
		{/if}

		{#if message.status === 'done' && message.sources && message.sources.length > 0}
			<section aria-label="Sources" class="mt-3">
				<h2 class="text-xs font-semibold">Sources</h2>
				<p class="mt-0.5 text-xs text-muted-foreground">
					Exact lines from the bundled sample files.
				</p>
				<ul class="mt-2 space-y-2">
					{#each message.sources as source (source.path + ':' + source.line)}
						<li class="border-l-2 border-[var(--vael-border-strong)] pl-3">
							<span class="font-mono text-xs font-medium">{source.path}:{source.line}</span>
							<span class="block text-sm leading-5 break-words select-text">
								“{source.excerpt}”
							</span>
						</li>
					{/each}
				</ul>
			</section>
		{/if}

		{#if message.status === 'streaming' && paragraphs.length > 0}
			<p class="mt-2 text-xs text-muted-foreground" aria-live="polite">Answering…</p>
		{:else if message.status === 'stopped'}
			<p class="mt-2 text-xs text-muted-foreground">
				Stopped — the partial answer above is kept. Regenerate to run the same question again.
			</p>
		{/if}

		{#if message.status !== 'streaming'}
			<div class="mt-3 flex flex-wrap items-center gap-1">
				{#if message.text.trim() !== ''}
					<Button
						variant="ghost"
						size="sm"
						class="h-11 min-h-11 px-2"
						onclick={() => void copyAnswer()}
						aria-label="Copy answer"
					>
						{#if copied}
							<Check />
							Copied
						{:else if copyFailed}
							<Copy />
							Retry copy
						{:else}
							<Copy />
							Copy answer
						{/if}
					</Button>
				{/if}
				{#if onRegenerate && isLastAssistant}
					<Button
						variant="ghost"
						size="sm"
						class="h-11 min-h-11 px-2"
						onclick={() => onRegenerate(message.id)}
						aria-label="Regenerate answer"
					>
						<RotateCcw />
						Regenerate
					</Button>
				{/if}
			</div>
			{#if copyFailed}
				<p role="alert" class="mt-1 text-xs text-muted-foreground">
					The answer could not be copied in this browser. Select the answer text above to copy it
					manually.
				</p>
			{/if}
		{/if}

		{#if message.status === 'done' && isLastAssistant && message.followUps && message.followUps.length > 0 && onFollowUp}
			<div class="mt-3">
				<p class="text-xs text-muted-foreground">Follow up:</p>
				<div class="mt-1.5 flex flex-wrap gap-2">
					{#each message.followUps as followUp (followUp)}
						<Button
							variant="outline"
							size="sm"
							class="h-auto min-h-11 px-3 text-left whitespace-normal"
							disabled={busy}
							onclick={() => onFollowUp?.(followUp)}
						>
							{followUp}
						</Button>
					{/each}
				</div>
			</div>
		{/if}
	{/if}
</article>
