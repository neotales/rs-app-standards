<script lang="ts">
	import { PersonalSettingsController } from '#lib/account/controller.svelte.js';
	import { AppSettingsController } from '#lib/app-settings.svelte.js';
	import {
		effectiveThemeArtId,
		expressiveThemeId,
		shouldLoadThemeArt,
		type ThemeArtEnvironment
	} from '#lib/theme-scenes.js';
	import { ActivityController } from '#lib/activity/controller.svelte.js';
	import { capability, type BackendMode } from '#lib/capability.js';
	import { ChatController } from '#lib/chat/controller.svelte.js';
	import { DiagnosticsController } from '#lib/diagnostics/controller.svelte.js';
	import { LogsController } from '#lib/logs/controller.svelte.js';
	import { MetricsController } from '#lib/metrics/controller.svelte.js';
	import AccountMenu from '#lib/components/account/AccountMenu.svelte';
	import FantasyTrim from '#lib/components/app/FantasyTrim.svelte';
	import GlobalSettingsSheet from '#lib/components/app/GlobalSettingsSheet.svelte';
	import HolidayMotion from '#lib/components/app/HolidayMotion.svelte';
	import HolidayTrim from '#lib/components/app/HolidayTrim.svelte';
	import ThemeArt from '#lib/components/app/ThemeArt.svelte';
	import ThemePicker from '#lib/components/workspace/ThemePicker.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Sheet from '#lib/components/ui/sheet/index.js';
	import Editor from '#lib/components/workspace/Editor.svelte';
	import Navigator from '#lib/components/workspace/Navigator.svelte';
	import {
		SYSTEM_THEME_IDS,
		THEME_OPTIONS,
		applyThemePreference,
		readThemePreference,
		storeThemePreference,
		THEME_STORAGE_KEY,
		type ThemePreference
	} from '#lib/theme.js';
	import { loadThemeStructure } from '#lib/theme-structure.js';
	import {
		isEditorPalettePreference,
		readEditorPalettePreference,
		resolveEffectiveEditorPaletteForTheme,
		storeEditorPalettePreference,
		type EditorPalettePreference
	} from '#lib/editor/theme.js';
	import {
		APP_SHELL_CONTEXT,
		type AppShellContext,
		type DiagnosticsDockTab
	} from '#lib/shell-context.js';
	import { WorkspaceController } from '#lib/workspace/controller.svelte.js';
	import type { SearchHit } from '#lib/workspace/search.js';
	import {
		Activity,
		LayoutGrid,
		Menu,
		MessageSquare,
		Palette,
		PanelLeft,
		ScrollText,
		Settings,
		Shapes
	} from '@lucide/svelte';
	import { onMount, setContext, tick } from 'svelte';
	import type { Snippet } from 'svelte';

	interface Props {
		/** Route page content; the workspace editor stays mounted beside it. */
		children?: Snippet;
		/** Current pathname (from the layout's `$app/state` page). */
		pathname?: string;
		/** Build-time backend mode; defaults to the artifact's capability. */
		mode?: BackendMode;
		/** Client-side navigation home, supplied by the layout (`goto`). */
		onGoHome?: () => void | Promise<void>;
		/** App-wide settings controller override (tests). */
		appSettings?: AppSettingsController;
		/** Controller overrides (tests); defaults are created once here. */
		workspace?: WorkspaceController;
		activity?: ActivityController;
		chat?: ChatController;
		logs?: LogsController;
		metrics?: MetricsController;
		diagnostics?: DiagnosticsController;
		account?: PersonalSettingsController;
	}

	let {
		children,
		pathname = typeof window !== 'undefined' ? window.location.pathname : '/',
		mode: modeProp,
		onGoHome,
		workspace: workspaceProp,
		activity: activityProp,
		chat: chatProp,
		logs: logsProp,
		metrics: metricsProp,
		diagnostics: diagnosticsProp,
		account: accountProp,
		appSettings: appSettingsProp
	}: Props = $props();

	// Controllers are created exactly once, here in the shell that
	// outlives route pages; prop overrides are mount-time only.
	// svelte-ignore state_referenced_locally
	const activity = activityProp ?? new ActivityController();
	// svelte-ignore state_referenced_locally
	const workspace = workspaceProp ?? new WorkspaceController({ activity });
	// svelte-ignore state_referenced_locally
	const chat =
		chatProp ??
		new ChatController({
			onTurnFinished: (outcome) => activity.record('chat.turn_finished', outcome)
		});
	// svelte-ignore state_referenced_locally
	const logs = logsProp ?? new LogsController();
	// svelte-ignore state_referenced_locally
	const metrics = metricsProp ?? new MetricsController();
	// svelte-ignore state_referenced_locally
	const diagnostics = diagnosticsProp ?? new DiagnosticsController();
	// svelte-ignore state_referenced_locally
	const account =
		accountProp ??
		new PersonalSettingsController({
			onCommit: (key) => activity.record('settings.changed', key)
		});
	// svelte-ignore state_referenced_locally
	const appSettings = appSettingsProp ?? new AppSettingsController();
	// svelte-ignore state_referenced_locally
	const mode: BackendMode = modeProp ?? capability.mode;

	let themeValue = $state<string>('system');
	/** Editor palette preference (`follow` or a palette id); loaded in onMount. */
	let editorPaletteValue = $state<EditorPalettePreference>('follow');
	/** Live system colour scheme, for resolving the `system` app theme in JS. */
	let systemPrefersDark = $state(false);
	let navigatorSheetOpen = $state(false);
	/** Global settings sheet (cog), owned here so every cog (workspace pane,
	    sheets, Layouts pane) opens the same app-wide surface. Personal
	    settings stay in the account menu. */
	let globalSettingsOpen = $state(false);
	let settingsOpenerId: string | null = null;
	let wasGlobalSettingsOpen = false;

	/** Global diagnostics dock (overlay over any route; last-used tab kept). */
	let diagnosticsDockOpen = $state(false);
	let diagnosticsDockTab = $state<DiagnosticsDockTab>('logs');
	let dockOpenerId = 'diagnostics-dock-trigger';
	let wasDiagnosticsDockOpen = false;

	// The dock (and the log/metrics panels it pulls in) loads lazily on
	// first open, so the shell every route shares stays light.
	type DiagnosticsDockComponent =
		typeof import('#lib/components/diagnostics/DiagnosticsDock.svelte').default;
	let diagnosticsDockComponent = $state<DiagnosticsDockComponent | null>(null);

	function openDiagnosticsDock(tab?: DiagnosticsDockTab): void {
		if (tab !== undefined) diagnosticsDockTab = tab;
		diagnosticsDockOpen = true;
		if (diagnosticsDockComponent === null) {
			void import('#lib/components/diagnostics/DiagnosticsDock.svelte').then((module) => {
				diagnosticsDockComponent = module.default;
			});
		}
	}

	// Closing the dock returns focus to its trigger, like the settings sheet.
	$effect(() => {
		const openNow = diagnosticsDockOpen;
		if (wasDiagnosticsDockOpen && !openNow) {
			const openerId = dockOpenerId;
			void tick().then(() => {
				document.getElementById(openerId)?.focus();
			});
		}
		wasDiagnosticsDockOpen = openNow;
	});

	function openGlobalSettings(openerId: string): void {
		settingsOpenerId = openerId;
		globalSettingsOpen = true;
	}

	// Closing the settings sheet returns focus to the cog that opened it.
	$effect(() => {
		const open = globalSettingsOpen;
		if (wasGlobalSettingsOpen && !open && settingsOpenerId !== null) {
			const openerId = settingsOpenerId;
			settingsOpenerId = null;
			void tick().then(() => {
				document.getElementById(openerId)?.focus();
			});
		}
		wasGlobalSettingsOpen = open;
	});
	let navSheetOpen = $state(false);
	/** Forced-colors mode suppresses theme art entirely (checked in onMount). */
	let forcedColors = $state(false);
	/** Save-Data / effective-connection / reduced-data facts for the art gate. */
	let themeArtEnv = $state<ThemeArtEnvironment>({});

	const isWorkspace = $derived(pathname === '/');
	const isComponents = $derived(pathname === '/components' || pathname.startsWith('/components/'));
	const isLayouts = $derived(pathname.startsWith('/layouts'));

	/**
	 * Read the environment facts that gate theme art. Unknowns (no
	 * connection API, no media query support) count as allowing art.
	 */
	function readThemeArtEnv(): ThemeArtEnvironment {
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

	// Structure and art derive solely from the one whole-theme
	// preference: an expressive preference frames the shell even when
	// data-saving gates suppress the pictures (structure stays, colours
	// stay); ordinary, high-contrast, and system preferences are plain.
	const expressiveId = $derived(expressiveThemeId(themeValue));
	/**
	 * Expressive structure actually applied: forced colors suppress the
	 * expressive layout entirely (plain shell, stored choice kept) until
	 * forced colors lift, when the selected theme restores as-is.
	 */
	const effectiveStructureId = $derived(forcedColors ? null : expressiveId);
	/**
	 * Themes whose navigator sits on the right visually. The DOM keeps one
	 * stable navigator before the editor in every theme (stable reading and
	 * tab order); only CSS `order` moves it visually, and the mobile
	 * files drawer opens from the right for these themes.
	 */
	const rightFiles = $derived(
		effectiveStructureId === 'st-patricks' || effectiveStructureId === 'pixel-chronicle'
	);
	const artThemeId = $derived(effectiveThemeArtId(themeValue, { ...themeArtEnv, forcedColors }));
	const themeArtEnabled = $derived(
		// The app-wide artwork switch gates every decorative request on
		// top of the data/forced-color gates (which remain stronger).
		appSettings.settings.decorativeArtwork &&
			shouldLoadThemeArt(themeValue, { ...themeArtEnv, forcedColors })
	);

	/**
	 * The editor palette the editor actually renders. Independent
	 * of the app theme; a high-contrast app theme or forced colors
	 * force the application editor colours while keeping the stored
	 * choice, and follow uses the app theme's own follow recipe when
	 * it defines one (see `editor/theme.ts`).
	 */
	const resolvedAppThemeId = $derived(
		themeValue === 'system'
			? systemPrefersDark
				? SYSTEM_THEME_IDS.dark
				: SYSTEM_THEME_IDS.light
			: themeValue
	);
	const effectiveEditorPalette = $derived(
		resolveEffectiveEditorPaletteForTheme(editorPaletteValue, resolvedAppThemeId, forcedColors)
	);
	const editorPaletteForEditor = $derived(effectiveEditorPalette.palette);

	// Record each view once per pathname (initial load included) with the
	// route enum only — never the URL beyond the known route.
	let lastViewPath: string | null = null;
	$effect(() => {
		const current = pathname;
		if (current === lastViewPath) return;
		lastViewPath = current;
		const outcome =
			current === '/'
				? 'workspace'
				: current === '/logs'
					? 'logs'
					: current === '/diagnostics'
						? 'diagnostics'
						: current === '/chat'
							? 'chat'
							: current === '/appearance'
								? 'appearance'
								: current.startsWith('/components')
									? 'components'
									: current.startsWith('/layouts')
										? 'layouts'
										: undefined;
		if (outcome !== undefined) activity.record('view.opened', outcome);
	});

	onMount(() => {
		activity.load();
		workspace.load();
		const preference = readThemePreference();
		themeValue = preference;
		applyThemePreference(preference, document.documentElement);
		editorPaletteValue = readEditorPalettePreference();
		account.load();
		appSettings.load();

		themeArtEnv = readThemeArtEnv();
		const forcedQuery = window.matchMedia('(forced-colors: active)');
		const reducedDataQuery = window.matchMedia('(prefers-reduced-data: reduce)');
		forcedColors = forcedQuery.matches;
		const syncThemeArtEnv = () => {
			forcedColors = forcedQuery.matches;
			themeArtEnv = readThemeArtEnv();
		};
		forcedQuery.addEventListener('change', syncThemeArtEnv);
		reducedDataQuery.addEventListener('change', syncThemeArtEnv);
		const colorSchemeQuery = window.matchMedia('(prefers-color-scheme: dark)');
		systemPrefersDark = colorSchemeQuery.matches;
		const syncColorScheme = () => {
			systemPrefersDark = colorSchemeQuery.matches;
		};
		colorSchemeQuery.addEventListener('change', syncColorScheme);
		// Layer 1 structure loads only for the selected expressive theme.
		const stopStructure = $effect.root(() => {
			$effect(() => {
				void loadThemeStructure(themeValue);
			});
		});
		// Follow connection changes (Save-Data / effective-type) live so
		// the art gate never goes stale while the tab stays open.
		const connection = (
			navigator as Navigator & {
				connection?: {
					addEventListener?: (t: string, fn: () => void) => void;
					removeEventListener?: (t: string, fn: () => void) => void;
				};
			}
		).connection;
		const syncConnection = () => {
			themeArtEnv = readThemeArtEnv();
		};
		connection?.addEventListener?.('change', syncConnection);
		// Another tab's explicit choice wins live: re-resolve through the
		// same generated rules instead of keeping a stale preference.
		const syncStorage = (event: StorageEvent) => {
			if (event.key !== THEME_STORAGE_KEY) return;
			const preference = readThemePreference();
			themeValue = preference;
			applyThemePreference(preference, document.documentElement);
		};
		window.addEventListener('storage', syncStorage);
		return () => {
			stopStructure();
			connection?.removeEventListener?.('change', syncConnection);
			window.removeEventListener('storage', syncStorage);
			colorSchemeQuery.removeEventListener('change', syncColorScheme);
			forcedQuery.removeEventListener('change', syncThemeArtEnv);
			reducedDataQuery.removeEventListener('change', syncThemeArtEnv);
		};
	});

	async function openFile(path: string): Promise<void> {
		navigatorSheetOpen = false;
		await workspace.openFile(path);
	}

	async function jumpToHit(hit: SearchHit): Promise<void> {
		navigatorSheetOpen = false;
		await workspace.jumpToHit(hit);
	}

	/**
	 * Choose an editor palette. Only the editor surface restyles
	 * (CSS variables / a Monaco theme redefinition): the app theme
	 * attributes, engine choice, drafts, caret, selection, focus,
	 * and undo are all untouched.
	 */
	function handleEditorPaletteChange(value: string): void {
		if (!isEditorPalettePreference(value)) return;
		const changed = value !== editorPaletteValue;
		editorPaletteValue = value;
		storeEditorPalettePreference(value);
		if (changed) activity.record('appearance.editor_palette_changed', 'ok');
	}

	function handleThemeChange(value: string): void {
		const option = THEME_OPTIONS.find((entry) => entry.value === value);
		if (!option) return;
		const preference = option.value as ThemePreference;
		const changed = preference !== themeValue;
		themeValue = preference;
		// Attribute-only change: focus, selection, scroll, and drafts
		// in the editor are untouched, so nothing flashes or remounts.
		applyThemePreference(preference, document.documentElement);
		const stored = storeThemePreference(preference);
		if (!stored) activity.record('appearance.theme_changed', 'storage_error');
		else if (changed) activity.record('appearance.theme_changed', 'ok');
	}

	function handleKeydown(event: KeyboardEvent): void {
		// The editor save shortcut applies only on the workspace view and
		// never while typing in chat or filtering logs.
		if (!isWorkspace) return;
		const targetId = (event.target as HTMLElement | null)?.id;
		if (
			targetId === 'chat-composer' ||
			targetId === 'log-filter' ||
			targetId === 'local-log-filter' ||
			targetId === 'pipeline-log-filter' ||
			targetId === 'metrics-range'
		) {
			return;
		}
		if (event.key.toLowerCase() === 's' && (event.metaKey || event.ctrlKey)) {
			event.preventDefault();
			workspace.saveActive();
		}
	}

	const shellContext: AppShellContext = {
		workspace,
		account,
		activity,
		chat,
		logs,
		metrics,
		diagnostics,
		mode,
		get themeValue() {
			return themeValue;
		},
		get editorPaletteValue() {
			return editorPaletteValue;
		},
		get editorPaletteEffective() {
			return editorPaletteForEditor;
		},
		get editorPaletteForcedReason() {
			return effectiveEditorPalette.forcedReason;
		},
		get expressiveThemeId() {
			return artThemeId;
		},
		get themeArtEnabled() {
			return themeArtEnabled;
		},
		appSettings,
		openGlobalSettings: () => openGlobalSettings('layouts-global-settings-cog'),
		openDiagnosticsDock: (tab?: DiagnosticsDockTab) => openDiagnosticsDock(tab),
		onThemeChange: handleThemeChange,
		onEditorPaletteChange: handleEditorPaletteChange,
		goHome: () => onGoHome?.()
	};
	setContext(APP_SHELL_CONTEXT, shellContext);
</script>

<svelte:window onkeydown={handleKeydown} />

<div
	data-vael-part="shell"
	data-vael-artwork={themeArtEnabled ? 'on' : 'off'}
	class="relative flex h-dvh flex-col bg-background text-foreground"
>
	<header
		data-vael-part="app-header"
		class="hairline-b relative flex h-12 shrink-0 items-center gap-2 px-3"
	>
		<ThemeArt
			themeId={artThemeId}
			variant="backdrop"
			artEnabled={themeArtEnabled}
			class="absolute inset-0"
		/>
		<HolidayTrim themeId={artThemeId} artEnabled={themeArtEnabled} spot="nav" />
		<HolidayMotion themeId={artThemeId} artEnabled={themeArtEnabled} />
		<div data-vael-part="masthead" class="contents">
			<Button
				variant="ghost"
				size="icon-sm"
				class="min-h-11 min-w-11 md:hidden"
				aria-label="Open navigation menu"
				onclick={() => (navSheetOpen = true)}
			>
				<Menu />
			</Button>
			{#if isWorkspace}
				<Button
					variant="ghost"
					size="icon-sm"
					class="min-h-11 min-w-11 md:hidden"
					id="workspace-navigator-button"
					aria-label="Open workspace navigator"
					onclick={() => (navigatorSheetOpen = true)}
				>
					<PanelLeft />
				</Button>
			{/if}

			<Button variant="ghost" size="sm" href="/" class="h-11 min-h-11 shrink-0 px-2">
				<span data-vael-part="brand-sign" class="relative text-sm whitespace-nowrap">
					<span data-vael-part="brand-mark" class="hidden shrink-0" aria-hidden="true">
						<svg
							width="17"
							height="17"
							viewBox="0 0 24 24"
							fill="none"
							stroke="currentColor"
							stroke-width="2"
							stroke-linejoin="round"
							aria-hidden="true"
						>
							<path d="M6 3h8l5 5v13H6z" />
							<path d="M14 3v5h5" />
						</svg>
					</span>
					<span class="relative font-semibold">
						fieldnotes<HolidayTrim themeId={artThemeId} artEnabled={themeArtEnabled} spot="brand" />
					</span>
					<span class="hidden text-muted-foreground lg:inline"> sample workspace</span>
				</span>
			</Button>

			<nav aria-label="Primary" class="hidden items-center gap-1 md:flex">
				<Button
					variant={pathname === '/' ? 'secondary' : 'ghost'}
					size="sm"
					href="/"
					class="h-11 min-h-11 px-2 lg:px-3"
					aria-current={pathname === '/' ? 'page' : undefined}
				>
					Editor
				</Button>
				<Button
					variant={pathname === '/logs' ? 'secondary' : 'ghost'}
					size="sm"
					href="/logs"
					class="h-11 min-h-11 px-2 lg:px-3"
					aria-label="Logs"
					aria-current={pathname === '/logs' ? 'page' : undefined}
				>
					<ScrollText />
					<span class="hidden lg:inline">Logs</span>
				</Button>
				<Button
					variant={pathname === '/diagnostics' ? 'secondary' : 'ghost'}
					size="sm"
					href="/diagnostics"
					class="h-11 min-h-11 px-2 lg:px-3"
					aria-label="Diagnostics"
					aria-current={pathname === '/diagnostics' ? 'page' : undefined}
				>
					<Activity />
					<span class="hidden lg:inline">Diagnostics</span>
				</Button>
				<Button
					variant={pathname === '/chat' ? 'secondary' : 'ghost'}
					size="sm"
					href="/chat"
					class="h-11 min-h-11 px-2 lg:px-3"
					aria-label="Chat"
					aria-current={pathname === '/chat' ? 'page' : undefined}
				>
					<MessageSquare />
					<span class="hidden lg:inline">Chat</span>
				</Button>
				<Button
					variant={isComponents ? 'secondary' : 'ghost'}
					size="sm"
					href="/components"
					class="h-11 min-h-11 px-2 lg:px-3"
					aria-label="Components"
					aria-current={isComponents ? 'page' : undefined}
				>
					<Shapes />
					<span class="hidden lg:inline">Components</span>
				</Button>
				<Button
					variant={isLayouts ? 'secondary' : 'ghost'}
					size="sm"
					href="/layouts/overview"
					class="h-11 min-h-11 px-2 lg:px-3"
					aria-label="Layouts"
					aria-current={isLayouts ? 'page' : undefined}
				>
					<LayoutGrid />
					<span class="hidden lg:inline">Layouts</span>
				</Button>
				<Button
					variant={pathname === '/appearance' ? 'secondary' : 'ghost'}
					size="sm"
					href="/appearance"
					class="h-11 min-h-11 px-2 lg:px-3"
					aria-label="Appearance"
					aria-current={pathname === '/appearance' ? 'page' : undefined}
				>
					<Palette />
					<span class="hidden lg:inline">Appearance</span>
				</Button>
			</nav>

			<div class="ml-auto flex items-center gap-2 min-[1100px]:ml-0">
				<Button
					id="diagnostics-dock-trigger"
					variant="ghost"
					size="icon-sm"
					class="min-h-11 min-w-11"
					aria-label="Open diagnostics dock"
					title="Diagnostics dock"
					onclick={() => {
						dockOpenerId = 'diagnostics-dock-trigger';
						openDiagnosticsDock();
					}}
				>
					<Activity />
				</Button>
				<ThemePicker value={themeValue} onChange={handleThemeChange} />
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
			<ThemeArt
				themeId={artThemeId}
				variant="companion"
				artEnabled={themeArtEnabled}
				part="theme-companion"
				class="arch-companion"
			/>
		</div>
	</header>

	<GlobalSettingsSheet bind:open={globalSettingsOpen} controller={appSettings} />

	{#if diagnosticsDockComponent !== null}
		{@const DiagnosticsDock = diagnosticsDockComponent}
		<DiagnosticsDock
			bind:open={diagnosticsDockOpen}
			bind:tab={diagnosticsDockTab}
			{mode}
			{logs}
			{metrics}
			{diagnostics}
			{activity}
		/>
	{/if}

	<Sheet.Root bind:open={navSheetOpen}>
		<Sheet.Content side="left" class="w-[85vw] max-w-[320px] gap-0 p-0">
			<Sheet.Header class="hairline-b px-4 py-3">
				<Sheet.Title>Navigation</Sheet.Title>
				<Sheet.Description class="sr-only">Views of this app</Sheet.Description>
			</Sheet.Header>
			<nav aria-label="Primary" class="flex flex-col gap-1 px-3 py-3">
				<Button
					variant={pathname === '/' ? 'secondary' : 'ghost'}
					size="sm"
					href="/"
					class="h-11 min-h-11 justify-start px-3"
					aria-current={pathname === '/' ? 'page' : undefined}
					onclick={() => (navSheetOpen = false)}
				>
					Editor
				</Button>
				<Button
					variant={pathname === '/logs' ? 'secondary' : 'ghost'}
					size="sm"
					href="/logs"
					class="h-11 min-h-11 justify-start px-3"
					aria-current={pathname === '/logs' ? 'page' : undefined}
					onclick={() => (navSheetOpen = false)}
				>
					<ScrollText />
					Logs
				</Button>
				<Button
					variant={pathname === '/diagnostics' ? 'secondary' : 'ghost'}
					size="sm"
					href="/diagnostics"
					class="h-11 min-h-11 justify-start px-3"
					aria-current={pathname === '/diagnostics' ? 'page' : undefined}
					onclick={() => (navSheetOpen = false)}
				>
					<Activity />
					Diagnostics
				</Button>
				<Button
					variant={pathname === '/chat' ? 'secondary' : 'ghost'}
					size="sm"
					href="/chat"
					class="h-11 min-h-11 justify-start px-3"
					aria-current={pathname === '/chat' ? 'page' : undefined}
					onclick={() => (navSheetOpen = false)}
				>
					<MessageSquare />
					Chat
				</Button>
				<Button
					variant={isComponents ? 'secondary' : 'ghost'}
					size="sm"
					href="/components"
					class="h-11 min-h-11 justify-start px-3"
					aria-current={isComponents ? 'page' : undefined}
					onclick={() => (navSheetOpen = false)}
				>
					<Shapes />
					Components
				</Button>
				<Button
					variant={isLayouts ? 'secondary' : 'ghost'}
					size="sm"
					href="/layouts/overview"
					class="h-11 min-h-11 justify-start px-3"
					aria-label="Layouts"
					aria-current={isLayouts ? 'page' : undefined}
					onclick={() => (navSheetOpen = false)}
				>
					<LayoutGrid />
					Layouts
				</Button>
				<Button
					variant={pathname === '/appearance' ? 'secondary' : 'ghost'}
					size="sm"
					href="/appearance"
					class="h-11 min-h-11 justify-start px-3"
					aria-current={pathname === '/appearance' ? 'page' : undefined}
					onclick={() => (navSheetOpen = false)}
				>
					<Palette />
					Appearance
				</Button>
				<p class="px-3 pt-2 text-xs text-muted-foreground">
					{mode === 'server'
						? 'Local server mode · chat and logs stay on this machine'
						: 'Static preview · no server, nothing leaves this browser'}
				</p>
			</nav>
		</Sheet.Content>
	</Sheet.Root>

	<div
		data-vael-part="content"
		class={effectiveStructureId === null
			? 'relative flex min-h-0 flex-1'
			: 'relative flex min-h-0 flex-1 gap-2 p-2 sm:gap-3 sm:p-3'}
	>
		<ThemeArt
			themeId={artThemeId}
			variant="backdrop"
			artEnabled={themeArtEnabled}
			part="content-backdrop"
			class="content-backdrop"
		/>
		<div
			data-vael-part="workspace"
			class={isWorkspace
				? effectiveStructureId === null
					? 'flex min-h-0 min-w-0 flex-1'
					: 'flex min-h-0 min-w-0 flex-1 gap-2 sm:gap-3'
				: 'hidden'}
			inert={!isWorkspace}
			aria-hidden={!isWorkspace}
		>
			{#snippet navigatorPanel()}
				<aside
					data-vael-part="navigator-panel"
					class={effectiveStructureId === null
						? 'hairline-r hidden w-[260px] shrink-0 flex-col bg-[var(--vael-bg-sunken)] md:flex'
						: 'hidden w-[260px] shrink-0 flex-col overflow-hidden rounded-[var(--vael-radius-md)] border border-[var(--vael-border-default)] bg-[var(--vael-bg-sunken)] md:flex'}
				>
					<HolidayTrim themeId={artThemeId} artEnabled={themeArtEnabled} spot="panel-top" />
					<HolidayTrim themeId={artThemeId} artEnabled={themeArtEnabled} spot="panel-spot" />
					<FantasyTrim themeId={artThemeId} artEnabled={themeArtEnabled} spot="panel-spot" />
					<Navigator
						idPrefix="aside"
						files={workspace.fileEntries}
						activePath={workspace.activePath}
						bind:query={workspace.query}
						hits={workspace.hits}
						onOpenFile={openFile}
						onJump={jumpToHit}
					/>
					<ThemeArt
						themeId={artThemeId}
						variant="rail"
						artEnabled={themeArtEnabled}
						class="h-[min(270px,26dvh)] w-full shrink-0"
					/>
					<HolidayTrim themeId={artThemeId} artEnabled={themeArtEnabled} spot="pocket" />
					<FantasyTrim themeId={artThemeId} artEnabled={themeArtEnabled} spot="pocket" />
					<div class="hairline-t shrink-0 p-2">
						<Button
							id="global-settings-cog"
							variant="ghost"
							size="sm"
							class="h-11 min-h-11 w-full justify-start gap-2 px-2"
							aria-label="Global settings"
							onclick={() => openGlobalSettings('global-settings-cog')}
						>
							<Settings />
							Global settings
						</Button>
					</div>
				</aside>
			{/snippet}
			{@render navigatorPanel()}

			<Sheet.Root bind:open={navigatorSheetOpen}>
				<Sheet.Content
					side={rightFiles ? 'right' : 'left'}
					class="w-[85vw] max-w-[320px] gap-0 p-0"
				>
					<Sheet.Header class="hairline-b relative px-4 py-3">
						<HolidayTrim themeId={artThemeId} artEnabled={themeArtEnabled} spot="sheet-spot" />
						<Sheet.Title>Workspace navigator</Sheet.Title>
						<Sheet.Description class="sr-only">Files and search</Sheet.Description>
					</Sheet.Header>
					<div class="flex min-h-0 flex-1 flex-col">
						<Navigator
							idPrefix="sheet"
							files={workspace.fileEntries}
							activePath={workspace.activePath}
							bind:query={workspace.query}
							hits={workspace.hits}
							onOpenFile={openFile}
							onJump={jumpToHit}
						/>
						<ThemeArt
							themeId={artThemeId}
							variant="rail"
							artEnabled={themeArtEnabled}
							class="h-[min(270px,26dvh)] w-full shrink-0"
						/>
						<FantasyTrim themeId={artThemeId} artEnabled={themeArtEnabled} spot="sheet-spot" />
						<div class="hairline-t shrink-0 p-2">
							<Button
								id="global-settings-cog-sheet"
								variant="ghost"
								size="sm"
								class="h-11 min-h-11 w-full justify-start gap-2 px-2"
								aria-label="Global settings"
								onclick={() => {
									navigatorSheetOpen = false;
									void tick().then(() => openGlobalSettings('workspace-navigator-button'));
								}}
							>
								<Settings />
								Global settings
							</Button>
						</div>
					</div>
				</Sheet.Content>
			</Sheet.Root>

			<main
				aria-label="Editor"
				data-vael-part="work-panel"
				class={effectiveStructureId === null
					? 'flex min-w-0 flex-1 flex-col'
					: 'flex min-w-0 flex-1 flex-col overflow-hidden rounded-[var(--vael-radius-md)] border border-[var(--vael-border-default)] bg-[var(--vael-bg-surface)]'}
			>
				{#if workspace.storageError !== null}
					<div
						role="alert"
						data-vael-part="status-alert"
						class="hairline-b shrink-0 bg-[var(--vael-status-danger-tint)] px-3 py-2 text-sm text-[var(--vael-status-danger)]"
					>
						{workspace.storageError}
					</div>
				{/if}
				<Editor
					path={workspace.activePath}
					content={workspace.activeContent}
					dirty={workspace.dirtyPaths.has(workspace.activePath)}
					caretLine={workspace.caret.line}
					resetToken={workspace.resetToken}
					editorPalette={editorPaletteForEditor}
					bind:handle={workspace.editorHandle}
					workspaceFiles={() => workspace.drafts}
					onContent={(content, offset) => workspace.handleContent(content, offset)}
					onCaret={(offset) => workspace.handleCaret(offset)}
					onSave={() => workspace.saveActive()}
					onReset={() => void workspace.resetActive()}
					onEngineChange={(kind) => activity.record('editor.engine_changed', kind)}
				/>
			</main>
		</div>

		<div
			class={isWorkspace ? 'hidden' : 'flex min-h-0 min-w-0 flex-1 flex-col'}
			inert={isWorkspace}
			aria-hidden={isWorkspace}
		>
			<div
				data-vael-part="view-panel"
				class={effectiveStructureId === null
					? 'flex min-h-0 flex-1 flex-col bg-[var(--vael-bg-canvas)]'
					: 'flex min-h-0 flex-1 flex-col overflow-hidden rounded-[var(--vael-radius-md)] border border-[var(--vael-border-default)] bg-[var(--vael-bg-canvas)]'}
			>
				{#if pathname !== '/chat' && pathname !== '/appearance'}
					<HolidayTrim themeId={artThemeId} artEnabled={themeArtEnabled} spot="card-spot" />
					<FantasyTrim themeId={artThemeId} artEnabled={themeArtEnabled} spot="card-spot" />
				{/if}
				{@render children?.()}
			</div>
		</div>
	</div>

	<footer
		data-vael-part="status"
		class={appSettings.settings.showStatusBar
			? 'hairline-t relative flex h-7 shrink-0 items-center gap-4 px-3 font-mono text-xs text-muted-foreground'
			: 'sr-only'}
	>
		{#if isWorkspace}
			<span>Ln {workspace.caret.line}, Col {workspace.caret.column}</span>
		{/if}
		<span
			data-vael-part="backend-mode"
			class="ml-auto whitespace-nowrap"
			title={mode === 'server'
				? 'Local server mode · chat and logs stay on this machine'
				: 'Static preview · no server, nothing leaves this browser'}
		>
			{mode === 'server' ? 'Local server mode' : 'Static preview'}
		</span>
		{#if isWorkspace}
			<span aria-live="polite" class="whitespace-nowrap">
				{workspace.dirtyPaths.size === 0
					? 'All files saved'
					: `${workspace.dirtyPaths.size} ${
							workspace.dirtyPaths.size === 1 ? 'file' : 'files'
						} unsaved`}
			</span>
		{/if}
	</footer>
</div>
