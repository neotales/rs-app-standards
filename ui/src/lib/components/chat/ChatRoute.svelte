<script lang="ts">
	import { capability, type BackendMode } from '#lib/capability.js';
	import { ChatController } from '#lib/chat/controller.svelte.js';
	import ChatPane from '#lib/components/chat/ChatPane.svelte';
	import { APP_SHELL_CONTEXT, type AppShellContext } from '#lib/shell-context.js';
	import { getContext, untrack } from 'svelte';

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
	const controller = chatProp ?? shell?.chat ?? new ChatController();

	// The build artifact decides the engine: static never calls `/api/*`
	// (the pane runs the labelled local demo), server streams real turns
	// and never falls back to the demo on a provider error. Configuring
	// also loads that mode's saved history and choice, once per mode.
	// Untracked: configure reads/writes controller state, and re-running it
	// from this effect would re-adopt the stored choice over a locally
	// applied fail-closed choice whose commit failed.
	$effect(() => {
		untrack(() => controller.configure(effectiveMode));
	});

	function goHome(): void | Promise<void> {
		return onCloseProp?.() ?? shell?.goHome();
	}
</script>

<h1 class="sr-only">Chat</h1>

<aside id="chat-pane" class="flex min-h-0 flex-1 flex-col">
	<ChatPane {controller} onClose={goHome} />
</aside>
