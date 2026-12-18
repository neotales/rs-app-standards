<script lang="ts">
	import { PersonalSettingsController } from '#lib/account/controller.svelte.js';
	import { effectiveSkin, shouldLoadSkinArt, type SkinEnvironment } from '#lib/account/skins.js';
	import AccountMenu from '#lib/components/account/AccountMenu.svelte';
	import SkinArt from '#lib/components/account/SkinArt.svelte';
	import { ChatController } from '#lib/chat/controller.svelte.js';
	import { LogsController } from '#lib/logs/controller.svelte.js';
	import { MetricsController } from '#lib/metrics/controller.svelte.js';
	import { DiagnosticsController } from '#lib/diagnostics/controller.svelte.js';
	import ChatPane from '#lib/components/chat/ChatPane.svelte';
	import LogDock from '#lib/components/logs/LogDock.svelte';
	import MetricsView from '#lib/components/metrics/MetricsView.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Sheet from '#lib/components/ui/sheet/index.js';
	import Editor from '#lib/components/workspace/Editor.svelte';
	import Navigator from '#lib/components/workspace/Navigator.svelte';
	import ThemePicker from '#lib/components/workspace/ThemePicker.svelte';
	import {
		SYSTEM_THEME_IDS,
		THEME_OPTIONS,
		applyThemePreference,
		readThemePreference,
		storeThemePreference,
		type ThemePreference
	} from '#lib/theme.js';
	import {
		isEditorPalettePreference,
		readEditorPalettePreference,
		resolveEffectiveEditorPalette,
		storeEditorPalettePreference,
		type EditorPalettePreference
	} from '#lib/editor/theme.js';
	import { SAMPLE_FILES } from '#lib/workspace/files.js';
	import { lineColumnAt, searchContents, type SearchHit } from '#lib/workspace/search.js';
	import { loadSavedFiles, persistSavedFile } from '#lib/workspace/storage.js';
	import { Activity, MessageSquare, PanelLeft, ScrollText } from '@lucide/svelte';
	import { onMount, tick } from 'svelte';

	const browser = typeof window !== 'undefined';

	function bundledContents(): Record<string, string> {
		return Object.fromEntries(SAMPLE_FILES.map((file) => [file.path, file.content]));
	}

	function initialSaved(): Record<string, string> {
		const contents = bundledContents();
		if (browser) {
			const { saved } = loadSavedFiles();
			for (const [path, content] of Object.entries(saved)) {
				if (path in contents) contents[path] = content;
			}
		}
		return contents;
	}

	/** Last saved content per file (bundled, plus browser-local saves). */
	let savedContents = $state(initialSaved());
	/** Editable draft per file; survives switching files and theme changes. */
	let drafts = $state<Record<string, string>>({ ...savedContents });
	let carets = $state<Record<string, number>>({});
	let activePath = $state(SAMPLE_FILES[0].path);
	let caretOffset = $state(0);
	let query = $state('');
	let themeValue = $state<string>('system');
	/** Editor palette preference (`follow` or a palette id); loaded in onMount. */
	let editorPaletteValue = $state<EditorPalettePreference>('follow');
	/** Live system colour scheme, for resolving the `system` app theme in JS. */
	let systemPrefersDark = $state(false);
	let storageError = $state<string | null>(browser ? loadSavedFiles().error : null);
	let sheetOpen = $state(false);
	let editorHandle = $state<import('#lib/editor/types.js').EditorHandle | null>(null);
	/** Incremented on reset so the editor rebuilds with fresh undo history. */
	let resetToken = $state(0);
	/** Chat state lives here so the pane can close/reopen without losing it. */
	const chat = new ChatController();
	/** Log dock state lives here so closing it keeps entries and resume point. */
	const logs = new LogsController();
	/** Metrics view state lives here so Back/reopen keeps the last read. */
	const metrics = new MetricsController();
	/** Traces/errors state for the diagnostics tabs; same Back/reopen rule. */
	const diagnostics = new DiagnosticsController();
	/**
	 * Browser-local profile/settings state. Loaded in onMount (like the
	 * theme preference) so first render agrees between server and client;
	 * changes only set root attributes, so drafts/caret are preserved.
	 */
	const account = new PersonalSettingsController();
	/** Forced-colors mode suppresses skins entirely (checked in onMount). */
	let forcedColors = $state(false);
	/** Save-Data / effective-connection / reduced-data facts for the art gate. */
	let skinEnv = $state<SkinEnvironment>({});

	/**
	 * Read the environment facts that gate skin art. Unknowns (no
	 * connection API, no media query support) count as allowing art.
	 */
	function readSkinEnv(): SkinEnvironment {
		const connection = (
			navigator as Navigator & {
				connection?: { saveData?: boolean; effectiveType?: string };
			}
		).connection;
		let reducedData = false;
		try {
			reducedData = window.matchMedia('(prefers-reduced-data: reduce)').matches;
		} catch {
			reducedData = false;
		}
		return {
			saveData: connection?.saveData ?? false,
			effectiveType: connection?.effectiveType,
			reducedData
		};
	}

	const skinSuppressed = $derived(forcedColors || themeValue.startsWith('high-contrast'));
	const currentSkin = $derived(
		effectiveSkin(account.settings.skin, {
			...skinEnv,
			forcedColors,
			highContrastTheme: themeValue.startsWith('high-contrast')
		})
	);
	const skinArtEnabled = $derived(
		shouldLoadSkinArt(account.settings.skin, {
			...skinEnv,
			forcedColors,
			highContrastTheme: themeValue.startsWith('high-contrast')
		})
	);

	// Keep the root skin attribute in sync with suppression (theme or
	// forced-colors changes) without touching the stored preference.
	$effect(() => {
		account.setSkinSuppressed(skinSuppressed);
	});

	/**
	 * The editor palette the editor actually renders. Independent
	 * of the app theme and skin; a high-contrast app theme or
	 * forced colors force the application editor colours while
	 * keeping the stored choice (see `editor/theme.ts`).
	 */
	const resolvedAppThemeId = $derived(
		themeValue === 'system'
			? systemPrefersDark
				? SYSTEM_THEME_IDS.dark
				: SYSTEM_THEME_IDS.light
			: themeValue
	);
	const effectiveEditorPalette = $derived(
		resolveEffectiveEditorPalette(editorPaletteValue, resolvedAppThemeId, forcedColors)
	);
	const editorPaletteForEditor = $derived(effectiveEditorPalette.palette);
	let chatOpen = $state(false);
	let chatToggleElement = $state<HTMLButtonElement | null>(null);
	let logsOpen = $state(false);
	let logsToggleElement = $state<HTMLButtonElement | null>(null);
	let metricsOpen = $state(false);
	let metricsToggleElement = $state<HTMLButtonElement | null>(null);

	const activeContent = $derived(drafts[activePath] ?? '');
	const caret = $derived(lineColumnAt(activeContent, caretOffset));
	const dirtyPaths = $derived(
		new Set(
			SAMPLE_FILES.map((file) => file.path).filter((path) => drafts[path] !== savedContents[path])
		)
	);
	const fileEntries = $derived(
		SAMPLE_FILES.map((file) => ({ path: file.path, dirty: dirtyPaths.has(file.path) }))
	);
	const hits = $derived(
		searchContents(
			SAMPLE_FILES.map((file) => ({ path: file.path, content: drafts[file.path] ?? '' })),
			query
		)
	);

	onMount(() => {
		const loaded = loadSavedFiles();
		storageError = loaded.error;
		for (const [path, content] of Object.entries(loaded.saved)) {
			if (path in savedContents) {
				savedContents[path] = content;
				drafts[path] = content;
			}
		}
		const preference = readThemePreference();
		themeValue = preference;
		applyThemePreference(preference, document.documentElement);
		editorPaletteValue = readEditorPalettePreference();
		account.load();

		skinEnv = readSkinEnv();
		const forcedQuery = window.matchMedia('(forced-colors: active)');
		const reducedDataQuery = window.matchMedia('(prefers-reduced-data: reduce)');
		forcedColors = forcedQuery.matches;
		const syncSkinEnv = () => {
			forcedColors = forcedQuery.matches;
			skinEnv = readSkinEnv();
		};
		forcedQuery.addEventListener('change', syncSkinEnv);
		reducedDataQuery.addEventListener('change', syncSkinEnv);
		const colorSchemeQuery = window.matchMedia('(prefers-color-scheme: dark)');
		systemPrefersDark = colorSchemeQuery.matches;
		const syncColorScheme = () => {
			systemPrefersDark = colorSchemeQuery.matches;
		};
		colorSchemeQuery.addEventListener('change', syncColorScheme);
		return () => {
			colorSchemeQuery.removeEventListener('change', syncColorScheme);
			forcedQuery.removeEventListener('change', syncSkinEnv);
			reducedDataQuery.removeEventListener('change', syncSkinEnv);
		};
	});

	/**
	 * Place the caret (and optional selection end) through the editor
	 * handle. Offsets are flat UTF-16 code units; the active engine
	 * clamps them, scrolls the target into view, and focuses. If the
	 * engine is still mounting or switching files, the jump is queued
	 * inside the editor and applied when the document lands.
	 */
	async function placeCaret(offset: number, end = offset): Promise<void> {
		caretOffset = offset;
		carets[activePath] = offset;
		await tick();
		editorHandle?.jumpTo(offset, end);
	}

	async function openFile(path: string): Promise<void> {
		activePath = path;
		sheetOpen = false;
		await placeCaret(carets[path] ?? 0);
	}

	async function jumpToHit(hit: SearchHit): Promise<void> {
		activePath = hit.path;
		sheetOpen = false;
		await placeCaret(hit.offset, hit.offset + hit.matchLength);
	}

	function handleContent(content: string, offset: number): void {
		drafts[activePath] = content;
		caretOffset = offset;
		carets[activePath] = offset;
	}

	function handleCaret(offset: number): void {
		caretOffset = offset;
		carets[activePath] = offset;
	}

	function saveActive(): void {
		if (!dirtyPaths.has(activePath)) return;
		const error = persistSavedFile(activePath, drafts[activePath]);
		if (error !== null) {
			storageError = error;
			return;
		}
		savedContents[activePath] = drafts[activePath];
		storageError = null;
	}

	async function resetActive(): Promise<void> {
		drafts[activePath] = savedContents[activePath];
		// A fresh reset token makes the editor rebuild this document
		// with empty undo history, so discarded edits stay discarded.
		resetToken += 1;
		await tick();
		await editorHandle?.flush();
		await placeCaret(0);
	}

	/**
	 * Choose an editor palette. Only the editor surface restyles
	 * (CSS variables / a Monaco theme redefinition): the app theme
	 * and skin attributes, engine choice, drafts, caret, selection,
	 * focus, and undo are all untouched.
	 */
	function handleEditorPaletteChange(value: string): void {
		if (!isEditorPalettePreference(value)) return;
		editorPaletteValue = value;
		storeEditorPalettePreference(value);
	}

	function handleThemeChange(value: string): void {
		const option = THEME_OPTIONS.find((entry) => entry.value === value);
		if (!option) return;
		const preference = option.value as ThemePreference;
		themeValue = preference;
		// Attribute-only change: focus, selection, scroll, and drafts
		// in the editor are untouched, so nothing flashes or remounts.
		applyThemePreference(preference, document.documentElement);
		storeThemePreference(preference);
	}

	function handleKeydown(event: KeyboardEvent): void {
		// The editor save shortcut does not apply while typing in chat or
		// filtering logs.
		const targetId = (event.target as HTMLElement | null)?.id;
		if (targetId === 'chat-composer' || targetId === 'log-filter' || targetId === 'metrics-range')
			return;
		if (event.key.toLowerCase() === 's' && (event.metaKey || event.ctrlKey)) {
			event.preventDefault();
			saveActive();
		}
	}

	async function openChat(): Promise<void> {
		chatOpen = true;
		await tick();
	}

	async function closeChat(): Promise<void> {
		chatOpen = false;
		await tick();
		chatToggleElement?.focus();
	}

	async function toggleChat(): Promise<void> {
		if (chatOpen) await closeChat();
		else await openChat();
	}

	async function openLogs(): Promise<void> {
		logsOpen = true;
		await tick();
		void logs.open();
	}

	async function closeLogs(): Promise<void> {
		logsOpen = false;
		logs.close();
		await tick();
		logsToggleElement?.focus();
	}

	async function toggleLogs(): Promise<void> {
		if (logsOpen) await closeLogs();
		else await openLogs();
	}

	async function openMetrics(): Promise<void> {
		metricsOpen = true;
		await tick();
		void metrics.refresh();
	}

	async function closeMetrics(): Promise<void> {
		metricsOpen = false;
		await tick();
		metricsToggleElement?.focus();
	}

	async function toggleMetrics(): Promise<void> {
		if (metricsOpen) await closeMetrics();
		else await openMetrics();
	}
</script>

<svelte:window onkeydown={handleKeydown} />

<div
	data-vael-part="shell"
	data-vael-skin={currentSkin}
	class="flex h-dvh flex-col bg-background text-foreground"
>
	<header data-vael-part="app-header" class="hairline-b flex h-12 shrink-0 items-center gap-3 px-3">
		<Button
			variant="ghost"
			size="icon-sm"
			class="md:hidden"
			aria-label="Open workspace navigator"
			onclick={() => (sheetOpen = true)}
		>
			<PanelLeft />
		</Button>

		<p class="min-w-0 truncate text-sm whitespace-nowrap">
			<span class="font-semibold">fieldnotes</span>
			<span class="hidden text-muted-foreground min-[520px]:inline"> sample workspace</span>
		</p>
		<p class="hidden text-xs text-muted-foreground lg:block">
			Editor saves stay in this browser. Chat goes to the local server — files are not shared.
		</p>

		<div class="ml-auto flex items-center gap-2">
			<Button
				bind:ref={chatToggleElement}
				variant={chatOpen ? 'secondary' : 'ghost'}
				size="sm"
				aria-label="Chat"
				aria-expanded={chatOpen}
				aria-controls="chat-pane"
				onclick={toggleChat}
			>
				<MessageSquare />
				<span class="hidden min-[520px]:inline">Chat</span>
			</Button>
			<Button
				bind:ref={logsToggleElement}
				variant={logsOpen ? 'secondary' : 'ghost'}
				size="sm"
				aria-label="Logs"
				aria-expanded={logsOpen}
				aria-controls="log-dock"
				onclick={toggleLogs}
			>
				<ScrollText />
				<span class="hidden min-[520px]:inline">Logs</span>
			</Button>
			<Button
				bind:ref={metricsToggleElement}
				variant={metricsOpen ? 'secondary' : 'ghost'}
				size="sm"
				aria-label="Diagnostics"
				aria-expanded={metricsOpen}
				aria-controls="diagnostics-view"
				onclick={toggleMetrics}
			>
				<Activity />
				<span class="hidden min-[520px]:inline">Diagnostics</span>
			</Button>
			<ThemePicker bind:value={themeValue} onChange={handleThemeChange} />
			<AccountMenu
				controller={account}
				{themeValue}
				onThemeChange={handleThemeChange}
				{editorPaletteValue}
				onEditorPaletteChange={handleEditorPaletteChange}
				editorPaletteEffective={editorPaletteForEditor}
				editorPaletteForcedReason={effectiveEditorPalette.forcedReason}
			/>
		</div>
	</header>

	<SkinArt skin={currentSkin} variant="frieze" artEnabled={skinArtEnabled} class="h-8 w-full" />

	<div class="flex min-h-0 flex-1">
		<aside class="hairline-r hidden w-[260px] shrink-0 flex-col bg-[var(--vael-bg-sunken)] md:flex">
			<Navigator
				idPrefix="aside"
				files={fileEntries}
				{activePath}
				bind:query
				{hits}
				onOpenFile={openFile}
				onJump={jumpToHit}
			/>
			<SkinArt
				skin={currentSkin}
				variant="vignette"
				artEnabled={skinArtEnabled}
				class="h-24 w-full"
			/>
		</aside>

		<Sheet.Root bind:open={sheetOpen}>
			<Sheet.Content side="left" class="w-[85vw] max-w-[320px] gap-0 p-0">
				<Sheet.Header class="hairline-b px-4 py-3">
					<Sheet.Title>Workspace navigator</Sheet.Title>
					<Sheet.Description class="sr-only">Files and search</Sheet.Description>
				</Sheet.Header>
				<div class="flex min-h-0 flex-1 flex-col">
					<Navigator
						idPrefix="sheet"
						files={fileEntries}
						{activePath}
						bind:query
						{hits}
						onOpenFile={openFile}
						onJump={jumpToHit}
					/>
					<SkinArt
						skin={currentSkin}
						variant="vignette"
						artEnabled={skinArtEnabled}
						class="h-24 w-full"
					/>
				</div>
			</Sheet.Content>
		</Sheet.Root>

		<main class="flex min-w-0 flex-1 flex-col {chatOpen ? 'max-md:hidden' : ''}">
			{#if storageError !== null}
				<div
					role="alert"
					data-vael-part="status-alert"
					class="hairline-b shrink-0 bg-[var(--vael-status-danger-tint)] px-3 py-2 text-sm text-[var(--vael-status-danger)]"
				>
					{storageError}
				</div>
			{/if}
			{#if metricsOpen}
				<MetricsView controller={metrics} {diagnostics} onBack={closeMetrics} />
			{:else}
				<Editor
					path={activePath}
					content={activeContent}
					dirty={dirtyPaths.has(activePath)}
					caretLine={caret.line}
					{resetToken}
					editorPalette={editorPaletteForEditor}
					bind:handle={editorHandle}
					onContent={handleContent}
					onCaret={handleCaret}
					onSave={saveActive}
					onReset={resetActive}
				/>
				{#if logsOpen}
					<LogDock controller={logs} onClose={closeLogs} />
				{/if}
			{/if}
		</main>

		{#if chatOpen}
			<aside id="chat-pane" class="hairline-l flex w-full shrink-0 flex-col md:w-[380px]">
				<ChatPane controller={chat} onClose={closeChat} />
			</aside>
		{/if}
	</div>

	<footer
		data-vael-part="status"
		class="hairline-t flex h-7 shrink-0 items-center gap-4 px-3 font-mono text-xs text-muted-foreground"
	>
		<span>Ln {caret.line}, Col {caret.column}</span>
		<span aria-live="polite">
			{dirtyPaths.has(activePath) ? 'Unsaved changes' : 'Saved'}
		</span>
		<SkinArt
			skin={currentSkin}
			variant="vignette"
			part="skin-footer-art"
			artEnabled={skinArtEnabled}
			class="hidden h-7 w-20 shrink-0 min-[900px]:block"
		/>
		<span class="ml-auto hidden sm:block">
			{dirtyPaths.size === 0
				? 'All files saved'
				: `${dirtyPaths.size} ${dirtyPaths.size === 1 ? 'file' : 'files'} unsaved`}
		</span>
	</footer>
</div>
