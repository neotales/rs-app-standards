<script lang="ts">
	import { capability, type BackendMode } from '#lib/capability.js';
	import ChatPane from '#lib/components/chat/ChatPane.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import type { ChatController } from '#lib/chat/controller.svelte.js';
	import { APP_SHELL_CONTEXT, type AppShellContext } from '#lib/shell-context.js';
	import { getContext } from 'svelte';

	interface Props {
		/** Chat state override (tests); defaults to shell context. */
		chat?: ChatController;
		/** Backend mode override (tests); defaults to the build capability. */
		mode?: BackendMode;
		/** Navigate back to the workspace; defaults to shell navigation. */
		onClose?: () => void | Promise<void>;
	}

	let { chat: chatProp, mode: modeProp, onClose: onCloseProp }: Props = $props();

	const shell = getContext<AppShellContext | undefined>(APP_SHELL_CONTEXT);
	// svelte-ignore state_referenced_locally
	const effectiveMode: BackendMode = modeProp ?? shell?.mode ?? capability.mode;
	// svelte-ignore state_referenced_locally
	const chat = chatProp ?? shell?.chat;

	function goHome(): void | Promise<void> {
		return onCloseProp?.() ?? shell?.goHome();
	}
</script>

<h1 class="sr-only">Chat</h1>

{#if effectiveMode === 'server' && chat}
	<aside id="chat-pane" class="flex min-h-0 flex-1 flex-col">
		<ChatPane controller={chat} onClose={goHome} />
	</aside>
{:else}
	<section
		data-vael-part="chat"
		aria-label="Chat unavailable"
		class="flex min-h-0 flex-1 flex-col overflow-y-auto bg-background px-4 py-6"
	>
		<div class="max-w-prose space-y-3">
			<h2 class="text-base font-semibold">Chat is not available in this static preview</h2>
			<p class="text-sm leading-6">
				Chat runs only through the local <code>app-standards-server</code> on this machine. This static
				build has no server, so there is no chat here — and nothing you type is invented or sent anywhere.
			</p>
			<p class="text-sm leading-6 text-muted-foreground">
				To use chat, build the server artifact with <code>pnpm build</code> and serve it through
				<code>app-standards-server</code>, then reopen this page.
			</p>
			<Button variant="outline" size="sm" href="/" class="h-11 min-h-11 px-3">
				Back to workspace
			</Button>
		</div>
	</section>
{/if}
