<script lang="ts">
	import * as Command from '#lib/components/ui/command/index.js';
	import type { WorkspaceController } from '#lib/workspace/controller.svelte.js';
	import type { DiagnosticsDockTab } from '#lib/shell-context.js';
	import { saveShortcutLabel } from '#lib/keyboard/shortcuts.js';
	import { tick } from 'svelte';

	interface PaletteRoute {
		/** Visible command label. */
		label: string;
		/** Real client route this command navigates to. */
		href: string;
		/** Extra search terms (aliases, section names). */
		keywords?: string[];
	}

	interface Props {
		/** Whether the palette dialog is open. */
		open?: boolean;
		/** Workspace state: file list and current dirty state. */
		workspace: WorkspaceController;
		/** Element to return focus to when the palette closes without an action. */
		opener?: HTMLElement | null;
		/** Open a workspace file (shell navigates home first when needed). */
		onOpenFile: (path: string) => void | Promise<void>;
		/** Save the active workspace file. */
		onSaveActiveFile: () => void;
		/** Open the global diagnostics dock, optionally on a tab. */
		onOpenDiagnostics: (tab?: DiagnosticsDockTab) => void;
		/** Open the app-wide global settings sheet. */
		onOpenGlobalSettings: () => void;
	}

	let {
		open = $bindable(false),
		workspace,
		opener = null,
		onOpenFile,
		onSaveActiveFile,
		onOpenDiagnostics,
		onOpenGlobalSettings
	}: Props = $props();

	/** Every route the shell actually serves, grouped as in the header. */
	const ROUTES: PaletteRoute[] = [
		{ label: 'Editor', href: '/', keywords: ['workspace', 'files'] },
		{ label: 'Logs', href: '/logs' },
		{ label: 'Diagnostics', href: '/diagnostics', keywords: ['metrics', 'traces', 'errors'] },
		{ label: 'Chat', href: '/chat' },
		{ label: 'Dashboard', href: '/dashboard', keywords: ['widgets', 'yaml', 'home'] },
		{ label: 'Components', href: '/components' },
		{ label: 'Components: Forms', href: '/components/forms' },
		{ label: 'Components: Inputs', href: '/components/inputs' },
		{ label: 'Components: Validation', href: '/components/validation' },
		{ label: 'Components: Feedback', href: '/components/feedback' },
		{ label: 'Components: Navigation', href: '/components/navigation' },
		{ label: 'Components: Charts', href: '/components/charts' },
		{ label: 'Components: AI elements', href: '/components/ai', keywords: ['ai', 'file', 'tree'] },
		{ label: 'Components: Calendar', href: '/components/calendar' },
		{
			label: 'Components: Data grid',
			href: '/components/data-grid',
			keywords: ['table', 'grid', 'records', 'virtual', 'scroll']
		},
		{ label: 'Layouts overview', href: '/layouts/overview' },
		{ label: 'Layouts explorer', href: '/layouts/explorer' },
		{ label: 'Layouts workbench', href: '/layouts/workbench' },
		{ label: 'Appearance', href: '/appearance', keywords: ['theme', 'palette'] },
		{ label: 'Sign-in demo', href: '/sign-in', keywords: ['local', 'demo', 'account'] }
	];

	const DOCK_TABS: { label: string; tab: DiagnosticsDockTab }[] = [
		{ label: 'Open diagnostics dock — Logs', tab: 'logs' },
		{ label: 'Open diagnostics dock — Traces', tab: 'traces' },
		{ label: 'Open diagnostics dock — Metrics', tab: 'metrics' },
		{ label: 'Open diagnostics dock — Errors', tab: 'errors' }
	];

	let search = $state('');
	let inputElement = $state<HTMLInputElement | null>(null);
	/** Set when a chosen command moves focus itself (navigation, file
	    open, another dialog); the palette must then not steal it back. */
	let suppressFocusReturn = false;
	let wasOpen = false;

	// Fresh search per opening; on a plain close (Escape/overlay) focus
	// returns to the element that opened the palette, so keyboard users
	// resume where they were — including inside an underlying dialog,
	// which stays open underneath (nested Escape closes only this layer).
	$effect(() => {
		const isOpen = open;
		if (isOpen) {
			search = '';
			suppressFocusReturn = false;
			// The dialog container takes initial focus from Bits; move
			// it to the search input explicitly so typing lands in the
			// filter in every engine, not just where autofocus races win.
			void tick().then(() => inputElement?.focus());
		} else if (wasOpen) {
			const target = suppressFocusReturn ? null : opener;
			void tick().then(() => {
				if (target !== null && target.isConnected && !target.hasAttribute('inert')) {
					target.focus();
				}
			});
		}
		wasOpen = isOpen;
	});

	/** Close, let this layer unmount, then run the chosen command. */
	async function runAfterClose(action: () => void | Promise<void>): Promise<void> {
		suppressFocusReturn = true;
		open = false;
		await tick();
		await action();
	}
</script>

<Command.Dialog
	bind:open
	title="Command palette"
	description="Search for a command to run, a view to open, or a workspace file."
	class="top-16 sm:top-1/4"
>
	<div data-vael-command-palette class="contents">
		<Command.Input
			bind:value={search}
			bind:ref={inputElement}
			aria-label="Search commands"
			placeholder="Search commands…"
		/>
		<Command.List>
			<Command.Empty>No commands match your search.</Command.Empty>

			<Command.Group heading="Go to">
				{#each ROUTES as route (route.href)}
					<Command.LinkItem
						value={`go-${route.href}`}
						href={route.href}
						keywords={route.keywords}
						onSelect={() => runAfterClose(() => {})}
					>
						{route.label}
					</Command.LinkItem>
				{/each}
			</Command.Group>

			<Command.Group heading="Workspace files">
				{#each workspace.fileEntries as file (file.path)}
					<Command.Item
						value={`file-${file.path}`}
						keywords={[file.path]}
						data-checked={file.path === workspace.activePath ? true : undefined}
						onSelect={() => runAfterClose(() => onOpenFile(file.path))}
					>
						<span class="min-w-0 truncate">{file.path}</span>
						{#if file.path !== workspace.activePath && file.dirty}
							<span class="ml-auto shrink-0 text-xs text-muted-foreground">Unsaved</span>
						{/if}
					</Command.Item>
				{/each}
			</Command.Group>

			<Command.Group heading="Actions">
				<Command.Item
					value="action-save-file"
					keywords={['save', 'current', 'file']}
					disabled={!workspace.dirtyPaths.has(workspace.activePath)}
					onSelect={() => runAfterClose(onSaveActiveFile)}
				>
					Save current file
					<Command.Shortcut>{saveShortcutLabel()}</Command.Shortcut>
				</Command.Item>
				{#each DOCK_TABS as entry (entry.tab)}
					<Command.Item
						value={`action-diagnostics-${entry.tab}`}
						keywords={['diagnostics', 'dock', 'logs', 'traces', 'metrics', 'errors']}
						onSelect={() => runAfterClose(() => onOpenDiagnostics(entry.tab))}
					>
						{entry.label}
					</Command.Item>
				{/each}
				<Command.Item
					value="action-global-settings"
					keywords={['settings', 'global', 'cog', 'artwork', 'status', 'bar']}
					onSelect={() => runAfterClose(onOpenGlobalSettings)}
				>
					Open global settings
				</Command.Item>
			</Command.Group>
		</Command.List>
	</div>
</Command.Dialog>
