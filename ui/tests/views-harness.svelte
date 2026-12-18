<script lang="ts">
	import AppShell from '#lib/components/app/AppShell.svelte';
	import type { BackendMode } from '#lib/capability.js';
	import type { ChatController } from '#lib/chat/controller.svelte.js';
	import type { DiagnosticsController } from '#lib/diagnostics/controller.svelte.js';
	import type { LogsController } from '#lib/logs/controller.svelte.js';
	import type { MetricsController } from '#lib/metrics/controller.svelte.js';
	import AppearanceRoute from '#lib/components/appearance/AppearanceRoute.svelte';
	import FormsRoute from '#lib/components/component-pages/FormsRoute.svelte';
	import ListsRoute from '#lib/components/component-pages/ListsRoute.svelte';
	import ChatRoute from '#lib/components/chat/ChatRoute.svelte';
	import DiagnosticsRoute from '#lib/components/diagnostics/DiagnosticsRoute.svelte';
	import LogsRoute from '#lib/components/logs/LogsRoute.svelte';
	import WorkspacePage from '../src/routes/(app)/+page.svelte';

	interface Props {
		pathname?: string;
		mode?: BackendMode;
		chat?: ChatController;
		logs?: LogsController;
		metrics?: MetricsController;
		diagnostics?: DiagnosticsController;
	}

	let { pathname = '/', mode, chat, logs, metrics, diagnostics }: Props = $props();
</script>

<!--
	Test harness mirroring `(app)/+layout.svelte`: the shell persists
	while the route page child swaps, exactly as SvelteKit client-side
	navigation mounts it. Rerendering with a new pathname simulates
	navigating (and back) without remounting the shell.
-->
<AppShell {pathname} {mode} {chat} {logs} {metrics} {diagnostics}>
	{#if pathname === '/logs'}
		<LogsRoute />
	{:else if pathname === '/diagnostics'}
		<DiagnosticsRoute />
	{:else if pathname === '/chat'}
		<ChatRoute />
	{:else if pathname === '/components/forms'}
		<FormsRoute />
	{:else if pathname === '/components/lists'}
		<ListsRoute />
	{:else if pathname === '/appearance'}
		<AppearanceRoute />
	{:else}
		<WorkspacePage />
	{/if}
</AppShell>
