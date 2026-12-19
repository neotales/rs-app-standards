<script lang="ts">
	import { tick } from 'svelte';
	import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Checkbox } from '#lib/components/ui/checkbox/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import * as Select from '#lib/components/ui/select/index.js';
	import { Textarea } from '#lib/components/ui/textarea/index.js';
	import {
		ArrowDown,
		ArrowUp,
		ChevronDown,
		GripVertical,
		Pencil,
		Plus,
		RotateCcw,
		Save,
		Trash2,
		Upload,
		X
	} from '@lucide/svelte';
	import {
		WIDGET_REGISTRY,
		createWidget,
		exportDashboardYaml,
		loadDashboard,
		parseDashboardYaml,
		saveDashboard,
		validateDashboardConfig,
		type DashboardConfig,
		type DashboardWidget,
		type LauncherIcon,
		type WidgetKind,
		type WidgetWidth
	} from '#lib/dashboard/index.js';
	import { defaultDashboard } from '#lib/dashboard/sample.js';
	import { saveAriaKeyShortcuts } from '#lib/keyboard/shortcuts.js';
	import { projectEntries, type ProjectEntry } from '#lib/layouts/projects.js';
	import AreaChartWidget from './AreaChartWidget.svelte';
	import ChecklistWidget from './ChecklistWidget.svelte';
	import DonutChartWidget from './DonutChartWidget.svelte';
	import LauncherWidget from './LauncherWidget.svelte';
	import NotesWidget from './NotesWidget.svelte';
	import RecentFilesWidget from './RecentFilesWidget.svelte';

	interface Props {
		/** Bundled sample entries for charts/recent files (tests). */
		entries?: ProjectEntry[];
		/** Open a recent file in the workspace (shell wiring). */
		onOpenFile?: (entry: ProjectEntry) => void;
	}

	let { entries = projectEntries(), onOpenFile }: Props = $props();

	let saved = $state<DashboardConfig>(defaultDashboard());
	let editing = $state(false);
	let draft = $state<DashboardConfig>(defaultDashboard());
	let loadError = $state<string | null>(null);
	let statusMessage = $state<string | null>(null);
	let saveErrors = $state<string[]>([]);
	let dragId = $state<string | null>(null);

	let chooserOpen = $state(false);
	let importOpen = $state(false);
	let exportOpen = $state(false);
	let resetOpen = $state(false);
	let importText = $state('');
	let importErrors = $state<string[]>([]);
	let importPreview = $state<DashboardConfig | null>(null);
	let importPreviewFor = $state('');
	let exportText = $state('');

	const shown = $derived(editing ? draft : saved);

	// Browser-local load (client only; the prerender shows the default).
	$effect(() => {
		const loaded = loadDashboard();
		if (loaded.config) {
			saved = loaded.config;
			draft = cloneConfig(loaded.config);
		}
		if (loaded.error) loadError = loaded.error;
	});

	/** Deep-clone plain dashboard data (state proxies are not cloneable). */
	function cloneConfig(config: DashboardConfig): DashboardConfig {
		return JSON.parse(JSON.stringify(config)) as DashboardConfig;
	}
	function cloneConfigWidget(widget: DashboardWidget): DashboardWidget {
		return JSON.parse(JSON.stringify(widget)) as DashboardWidget;
	}

	/** Refocus the Edit layout button after an edit session ends (its
	    Save/Cancel buttons unmount with the session, which would
	    otherwise strand keyboard focus on <body>). */
	async function focusEditButton(): Promise<void> {
		await tick();
		document.querySelector<HTMLElement>('#dashboard-edit-button')?.focus();
	}

	function startEdit(): void {
		draft = cloneConfig(saved);
		saveErrors = [];
		statusMessage = null;
		editing = true;
		// The Edit button unmounts when the session starts; move focus
		// to the title field so keyboard users land in the editor (and
		// Ctrl+S routing has the right active surface) instead of body.
		void tick().then(() => document.querySelector<HTMLElement>('#dashboard-edit-title')?.focus());
	}

	function cancelEdit(): void {
		draft = cloneConfig(saved);
		editing = false;
		saveErrors = [];
		statusMessage = 'Edit cancelled. Your saved layout is unchanged.';
		void focusEditButton();
	}

	function saveEdit(): void {
		const result = validateDashboardConfig(cloneConfig(draft));
		if (!result.ok) {
			saveErrors = result.errors;
			statusMessage = null;
			return;
		}
		const stored = saveDashboard(result.config);
		if (!stored.ok) {
			// The previously saved layout stays in place; the draft is kept
			// so the user can retry or cancel.
			saveErrors = [stored.error];
			return;
		}
		saved = result.config;
		draft = cloneConfig(result.config);
		editing = false;
		saveErrors = [];
		statusMessage = 'Layout saved in this browser.';
		void focusEditButton();
	}

	function patchWidget(id: string, patch: (widget: DashboardWidget) => DashboardWidget): void {
		draft = {
			...draft,
			widgets: draft.widgets.map((widget) =>
				widget.id === id ? patch(cloneConfigWidget(widget)) : widget
			)
		};
	}

	function moveWidget(id: string, delta: number): void {
		const widgets = [...draft.widgets];
		const index = widgets.findIndex((w) => w.id === id);
		const target = index + delta;
		if (index < 0 || target < 0 || target >= widgets.length) return;
		const [moved] = widgets.splice(index, 1);
		widgets.splice(target, 0, moved);
		draft = { ...draft, widgets };
	}

	function dropOn(targetId: string): void {
		if (!dragId || dragId === targetId) return;
		const widgets = [...draft.widgets];
		const from = widgets.findIndex((w) => w.id === dragId);
		const to = widgets.findIndex((w) => w.id === targetId);
		if (from < 0 || to < 0) return;
		const [moved] = widgets.splice(from, 1);
		widgets.splice(to, 0, moved);
		draft = { ...draft, widgets };
		dragId = null;
	}

	function removeWidget(id: string): void {
		draft = { ...draft, widgets: draft.widgets.filter((w) => w.id !== id) };
	}

	function uniqueId(kind: WidgetKind): string {
		let n = draft.widgets.filter((w) => w.kind === kind).length + 1;
		let id = `${kind}-${n}`;
		while (draft.widgets.some((w) => w.id === id)) {
			n += 1;
			id = `${kind}-${n}`;
		}
		return id;
	}

	function addWidget(kind: WidgetKind): void {
		if (draft.widgets.length >= 32) {
			statusMessage = 'A dashboard holds at most 32 widgets.';
			chooserOpen = false;
			return;
		}
		const def = WIDGET_REGISTRY.find((d) => d.kind === kind);
		const widget = createWidget(kind, uniqueId(kind), def?.label ?? kind);
		draft = { ...draft, widgets: [...draft.widgets, widget] };
		chooserOpen = false;
	}

	function resetDashboard(): void {
		resetOpen = false;
		const fresh = defaultDashboard();
		const stored = saveDashboard(fresh);
		if (!stored.ok) {
			saveErrors = [stored.error];
			statusMessage = null;
			return;
		}
		saved = cloneConfig(fresh);
		draft = cloneConfig(fresh);
		editing = false;
		saveErrors = [];
		statusMessage = 'Layout reset to the default. Saved in this browser.';
	}

	function openExport(): void {
		try {
			exportText = exportDashboardYaml(shown);
		} catch {
			exportText = '';
		}
		exportOpen = true;
	}

	function downloadExport(): void {
		const blob = new Blob([exportText], { type: 'text/yaml' });
		const url = URL.createObjectURL(blob);
		const anchor = document.createElement('a');
		anchor.href = url;
		anchor.download = 'dashboard.yaml';
		anchor.click();
		URL.revokeObjectURL(url);
	}

	async function copyExport(): Promise<void> {
		try {
			await navigator.clipboard.writeText(exportText);
			statusMessage = 'YAML copied.';
		} catch {
			statusMessage = 'Copy failed. Select the YAML and copy it manually.';
		}
	}

	function previewImport(): void {
		const result = parseDashboardYaml(importText);
		if (result.ok) {
			importPreview = result.config;
			importPreviewFor = importText;
			importErrors = [];
		} else {
			importPreview = null;
			importPreviewFor = '';
			importErrors = result.errors;
		}
	}

	/** Any edit to the import text invalidates the stale preview. */
	function onImportTextInput(): void {
		importPreview = null;
		importPreviewFor = '';
		importErrors = [];
	}

	function applyImport(): void {
		// Apply only the exact text that was previewed — never a stale
		// preview left over from an earlier edit of the textarea.
		if (!importPreview || importText !== importPreviewFor) return;
		// Atomic apply into the editing copy only: the saved layout is
		// untouched until the user saves. A rejected import never reaches
		// here, so current and saved state are preserved on error.
		draft = cloneConfig(importPreview);
		editing = true;
		saveErrors = [];
		importOpen = false;
		statusMessage =
			'Imported into the editing copy. Save to keep it in this browser, or Cancel to discard it.';
	}

	const WIDTH_OPTIONS: { value: string; width: WidgetWidth; label: string }[] = [
		{ value: '4', width: 4, label: '4 of 12' },
		{ value: '6', width: 6, label: '6 of 12' },
		{ value: '8', width: 8, label: '8 of 12' },
		{ value: '12', width: 12, label: 'Full width' }
	];

	const IMPORT_PLACEHOLDER = 'version: 1\ntitle: Home\nwidgets: []';

	const ICON_OPTIONS: { value: LauncherIcon; label: string }[] = (
		[
			['home', 'Home'],
			['message', 'Message'],
			['calendar', 'Calendar'],
			['chart', 'Chart'],
			['sliders', 'Sliders'],
			['grid', 'Grid'],
			['folder', 'Folder'],
			['file', 'File'],
			['list', 'List'],
			['check', 'Check'],
			['note', 'Note'],
			['link', 'Link']
		] as [LauncherIcon, string][]
	).map(([value, label]) => ({ value, label }));
</script>

<section
	data-vael-part="dashboard"
	data-vael-save-scope={editing || undefined}
	class="min-h-0 flex-1 overflow-y-auto"
	aria-label="Dashboard"
>
	<header class="hairline-b flex flex-wrap items-end gap-3 px-4 pt-4 pb-3 sm:px-6">
		<div class="min-w-40 flex-1 basis-64">
			{#if editing}
				<Label for="dashboard-edit-title" class="sr-only">Dashboard title</Label>
				<Input
					id="dashboard-edit-title"
					bind:value={draft.title}
					maxlength={80}
					class="h-10 max-w-sm text-base font-semibold"
					aria-label="Dashboard title"
				/>
			{:else}
				<h1 id="dashboard-title" class="text-lg font-semibold tracking-tight break-words">
					{shown.title}
				</h1>
			{/if}
			<p class="mt-0.5 text-sm text-muted-foreground">
				{#if editing}
					Editing a copy — Save keeps it in this browser, Cancel discards it.
				{:else}
					Layout is stored in this browser only.
				{/if}
			</p>
		</div>
		<div class="flex flex-wrap items-center gap-2">
			{#if editing}
				<Button variant="outline" class="min-h-11" onclick={() => (chooserOpen = true)}>
					<Plus aria-hidden="true" /> Add widget
				</Button>
				<Button
					class="min-h-11"
					data-vael-save-action
					aria-keyshortcuts={saveAriaKeyShortcuts()}
					onclick={saveEdit}
				>
					<Save aria-hidden="true" /> Save
				</Button>
				<Button variant="ghost" class="min-h-11" onclick={cancelEdit}>
					<X aria-hidden="true" /> Cancel
				</Button>
			{:else}
				<Button id="dashboard-edit-button" variant="outline" class="min-h-11" onclick={startEdit}>
					<Pencil aria-hidden="true" /> Edit layout
				</Button>
				<DropdownMenu.Root>
					<DropdownMenu.Trigger>
						{#snippet child({ props })}
							<Button variant="outline" class="min-h-11" aria-label="YAML menu" {...props}>
								YAML <ChevronDown aria-hidden="true" />
							</Button>
						{/snippet}
					</DropdownMenu.Trigger>
					<DropdownMenu.Content align="end">
						<DropdownMenu.Item onclick={openExport}>Export YAML…</DropdownMenu.Item>
						<DropdownMenu.Item
							onclick={() => {
								importText = '';
								importErrors = [];
								importPreview = null;
								importOpen = true;
							}}
						>
							<Upload aria-hidden="true" /> Import YAML…
						</DropdownMenu.Item>
						<DropdownMenu.Separator />
						<DropdownMenu.Item onclick={() => (resetOpen = true)}>
							<RotateCcw aria-hidden="true" /> Reset layout…
						</DropdownMenu.Item>
					</DropdownMenu.Content>
				</DropdownMenu.Root>
			{/if}
		</div>
	</header>

	{#if loadError}
		<p role="alert" class="px-4 pt-3 text-sm text-destructive sm:px-6">{loadError}</p>
	{/if}
	{#if saveErrors.length > 0}
		<div role="alert" class="px-4 pt-3 sm:px-6">
			<ul class="space-y-1 text-sm text-destructive">
				{#each saveErrors as error (error)}
					<li>{error}</li>
				{/each}
			</ul>
		</div>
	{/if}
	{#if statusMessage}
		<p role="status" class="px-4 pt-3 text-sm text-muted-foreground sm:px-6">{statusMessage}</p>
	{/if}

	<div class="px-4 py-5 sm:px-6">
		{#if shown.widgets.length === 0}
			<p class="text-sm text-muted-foreground">
				No widgets yet.{editing
					? ' Use “Add widget” to place one.'
					: ' Choose “Edit layout” to add one.'}
			</p>
		{:else}
			<ul class="dashboard-grid" aria-label="Dashboard widgets">
				{#each shown.widgets as widget (widget.id)}
					<li
						class="dashboard-cell"
						style="--w:{widget.width}"
						ondragover={(e) => editing && e.preventDefault()}
						ondrop={() => editing && dropOn(widget.id)}
					>
						<section
							class="h-full px-1 py-2 {dragId === widget.id ? 'opacity-50' : ''}"
							aria-label={widget.title}
						>
							<div class="mb-2 flex flex-wrap items-center gap-2">
								{#if editing}
									<span
										class="inline-flex min-h-11 min-w-11 cursor-grab items-center justify-center text-muted-foreground"
										draggable="true"
										role="button"
										tabindex="0"
										aria-label={`Drag to reorder ${widget.title}`}
										title="Drag to reorder, or use the move buttons"
										ondragstart={() => (dragId = widget.id)}
										ondragend={() => (dragId = null)}
										onkeydown={(e) => {
											if (e.key === 'ArrowUp') {
												e.preventDefault();
												moveWidget(widget.id, -1);
											}
											if (e.key === 'ArrowDown') {
												e.preventDefault();
												moveWidget(widget.id, 1);
											}
										}}
									>
										<GripVertical aria-hidden="true" />
									</span>
									<Label for="widget-{widget.id}-title-input" class="sr-only">
										Title for {widget.title}
									</Label>
									<Input
										id="widget-{widget.id}-title-input"
										value={widget.title}
										maxlength={80}
										class="h-9 min-h-9 w-36"
										aria-label={`Title for ${widget.title}`}
										oninput={(e) =>
											patchWidget(widget.id, (w) => ({
												...w,
												title: (e.currentTarget as HTMLInputElement).value
											}))}
									/>
									<Select.Root
										type="single"
										value={String(widget.width)}
										onValueChange={(v) =>
											patchWidget(widget.id, (w) => ({ ...w, width: Number(v) as WidgetWidth }))}
									>
										<Select.Trigger
											class="h-11 min-h-11 w-28"
											aria-label={`Width for ${widget.title}`}
										>
											<span class="truncate">
												{WIDTH_OPTIONS.find((o) => o.width === widget.width)?.label}
											</span>
										</Select.Trigger>
										<Select.Content>
											{#each WIDTH_OPTIONS as option (option.value)}
												<Select.Item value={option.value} label={option.label} class="min-h-11">
													{option.label}
												</Select.Item>
											{/each}
										</Select.Content>
									</Select.Root>
									<Button
										variant="ghost"
										size="icon"
										class="min-h-11 min-w-11"
										aria-label={`Move ${widget.title} up`}
										onclick={() => moveWidget(widget.id, -1)}
									>
										<ArrowUp aria-hidden="true" />
									</Button>
									<Button
										variant="ghost"
										size="icon"
										class="min-h-11 min-w-11"
										aria-label={`Move ${widget.title} down`}
										onclick={() => moveWidget(widget.id, 1)}
									>
										<ArrowDown aria-hidden="true" />
									</Button>
									<Button
										variant="ghost"
										size="icon"
										class="min-h-11 min-w-11"
										aria-label={`Remove ${widget.title}`}
										onclick={() => removeWidget(widget.id)}
									>
										<Trash2 aria-hidden="true" />
									</Button>
								{:else}
									<h2 id="widget-{widget.id}-title" class="text-sm font-semibold tracking-tight">
										{widget.title}
									</h2>
								{/if}
							</div>

							{#if widget.kind === 'launcher'}
								<LauncherWidget links={widget.settings.links} interactive={!editing} />
								{#if editing}
									<div class="mt-4 space-y-3">
										{#each widget.settings.links as link, i (i)}
											<div class="flex flex-wrap items-end gap-2">
												<div class="min-w-28 flex-1">
													<Label for="link-{widget.id}-{i}-label">Label</Label>
													<Input
														id="link-{widget.id}-{i}-label"
														value={link.label}
														maxlength={40}
														class="h-9 min-h-9"
														oninput={(e) =>
															patchWidget(widget.id, (w) => {
																if (w.kind !== 'launcher') return w;
																const links = w.settings.links.map((l, j) =>
																	j === i
																		? { ...l, label: (e.currentTarget as HTMLInputElement).value }
																		: l
																);
																return { ...w, settings: { links } };
															})}
													/>
												</div>
												<div class="min-w-40 flex-[2]">
													<Label for="link-{widget.id}-{i}-url">Link</Label>
													<Input
														id="link-{widget.id}-{i}-url"
														value={link.url}
														class="h-9 min-h-9 font-mono text-[13px]"
														placeholder="/chat or https://example.com"
														oninput={(e) =>
															patchWidget(widget.id, (w) => {
																if (w.kind !== 'launcher') return w;
																const links = w.settings.links.map((l, j) =>
																	j === i
																		? { ...l, url: (e.currentTarget as HTMLInputElement).value }
																		: l
																);
																return { ...w, settings: { links } };
															})}
													/>
												</div>
												<Select.Root
													type="single"
													value={link.icon}
													onValueChange={(v) =>
														patchWidget(widget.id, (w) => {
															if (w.kind !== 'launcher') return w;
															const links = w.settings.links.map((l, j) =>
																j === i ? { ...l, icon: v as LauncherIcon } : l
															);
															return { ...w, settings: { links } };
														})}
												>
													<Select.Trigger
														class="h-11 min-h-11 w-32"
														aria-label={`Icon for ${link.label}`}
													>
														<span class="truncate">{link.icon}</span>
													</Select.Trigger>
													<Select.Content>
														{#each ICON_OPTIONS as option (option.value)}
															<Select.Item
																value={option.value}
																label={option.label}
																class="min-h-11"
															>
																{option.label}
															</Select.Item>
														{/each}
													</Select.Content>
												</Select.Root>
												<Button
													variant="ghost"
													size="icon"
													class="min-h-11 min-w-11"
													aria-label={`Remove link ${link.label}`}
													onclick={() =>
														patchWidget(widget.id, (w) => {
															if (w.kind !== 'launcher') return w;
															return {
																...w,
																settings: { links: w.settings.links.filter((_, j) => j !== i) }
															};
														})}
												>
													<Trash2 aria-hidden="true" />
												</Button>
											</div>
										{/each}
										<Button
											variant="outline"
											size="sm"
											class="min-h-11"
											onclick={() =>
												patchWidget(widget.id, (w) => {
													if (w.kind !== 'launcher') return w;
													return {
														...w,
														settings: {
															links: [
																...w.settings.links,
																{ label: 'New link', url: '/', icon: 'link' }
															]
														}
													};
												})}
										>
											<Plus aria-hidden="true" /> Add link
										</Button>
									</div>
								{/if}
							{:else if widget.kind === 'notes'}
								{#if editing}
									<Label for="notes-{widget.id}">Note text</Label>
									<Textarea
										id="notes-{widget.id}"
										value={widget.settings.text}
										maxlength={2000}
										rows={5}
										oninput={(e) =>
											patchWidget(widget.id, (w) => {
												if (w.kind !== 'notes') return w;
												return {
													...w,
													settings: { text: (e.currentTarget as HTMLTextAreaElement).value }
												};
											})}
									/>
									<p class="mt-1 text-xs text-muted-foreground">
										{widget.settings.text.length} of 2000 characters
									</p>
								{:else}
									<NotesWidget text={widget.settings.text} />
								{/if}
							{:else if widget.kind === 'checklist'}
								{#if editing}
									<ul class="space-y-2">
										{#each widget.settings.items as item, i (i)}
											<li class="flex flex-wrap items-center gap-2">
												<Checkbox
													checked={item.done}
													aria-label={`Mark “${item.text}” done`}
													onCheckedChange={(v) =>
														patchWidget(widget.id, (w) => {
															if (w.kind !== 'checklist') return w;
															const items = w.settings.items.map((it, j) =>
																j === i ? { ...it, done: v === true } : it
															);
															return { ...w, settings: { items } };
														})}
												/>
												<Input
													value={item.text}
													maxlength={120}
													class="h-9 min-h-9 min-w-40 flex-1"
													aria-label={`Checklist item ${i + 1}`}
													oninput={(e) =>
														patchWidget(widget.id, (w) => {
															if (w.kind !== 'checklist') return w;
															const items = w.settings.items.map((it, j) =>
																j === i
																	? { ...it, text: (e.currentTarget as HTMLInputElement).value }
																	: it
															);
															return { ...w, settings: { items } };
														})}
												/>
												<Button
													variant="ghost"
													size="icon"
													class="min-h-11 min-w-11"
													aria-label={`Remove item ${item.text}`}
													onclick={() =>
														patchWidget(widget.id, (w) => {
															if (w.kind !== 'checklist') return w;
															return {
																...w,
																settings: { items: w.settings.items.filter((_, j) => j !== i) }
															};
														})}
												>
													<Trash2 aria-hidden="true" />
												</Button>
											</li>
										{/each}
									</ul>
									<Button
										variant="outline"
										size="sm"
										class="mt-3 min-h-11"
										onclick={() =>
											patchWidget(widget.id, (w) => {
												if (w.kind !== 'checklist') return w;
												return {
													...w,
													settings: {
														items: [...w.settings.items, { text: 'New item', done: false }]
													}
												};
											})}
									>
										<Plus aria-hidden="true" /> Add item
									</Button>
								{:else}
									<ChecklistWidget items={widget.settings.items} />
								{/if}
							{:else if widget.kind === 'area-chart'}
								<AreaChartWidget {entries} idPrefix="widget-{widget.id}" />
							{:else if widget.kind === 'donut-chart'}
								<DonutChartWidget {entries} />
							{:else if widget.kind === 'recent-files'}
								<RecentFilesWidget
									entries={entries.slice(0, widget.settings.limit)}
									onOpen={editing ? undefined : onOpenFile}
								/>
								{#if editing}
									<div class="mt-3 flex items-center gap-2">
										<Label for="limit-{widget.id}">Files to show</Label>
										<Select.Root
											type="single"
											value={String(widget.settings.limit)}
											onValueChange={(v) =>
												patchWidget(widget.id, (w) => {
													if (w.kind !== 'recent-files') return w;
													return { ...w, settings: { limit: Number(v) } };
												})}
										>
											<Select.Trigger
												id="limit-{widget.id}"
												class="h-11 min-h-11 w-24"
												aria-label="Files to show"
											>
												<span>{widget.settings.limit}</span>
											</Select.Trigger>
											<Select.Content>
												{#each [3, 6, 9, 12] as n (n)}
													<Select.Item value={String(n)} label={String(n)} class="min-h-11">
														{n}
													</Select.Item>
												{/each}
											</Select.Content>
										</Select.Root>
									</div>
								{/if}
							{/if}
						</section>
					</li>
				{/each}
			</ul>
		{/if}
	</div>
</section>

<Dialog.Root bind:open={chooserOpen}>
	<Dialog.Content>
		<Dialog.Header>
			<Dialog.Title>Add a widget</Dialog.Title>
			<Dialog.Description>
				Premade widgets with typed settings. You can move, resize and remove them after adding.
			</Dialog.Description>
		</Dialog.Header>
		<ul class="space-y-2" aria-label="Available widgets">
			{#each WIDGET_REGISTRY as def (def.kind)}
				{@const DefIcon = def.icon}
				<li>
					<Button
						variant="outline"
						class="h-auto w-full justify-start gap-3 px-3 py-3 text-left whitespace-normal"
						onclick={() => addWidget(def.kind)}
					>
						<DefIcon class="size-5 shrink-0" aria-hidden="true" />
						<span>
							<span class="block text-sm font-medium">{def.label}</span>
							<span class="block text-xs font-normal text-muted-foreground">{def.description}</span>
						</span>
					</Button>
				</li>
			{/each}
		</ul>
	</Dialog.Content>
</Dialog.Root>

<Dialog.Root bind:open={importOpen}>
	<Dialog.Content class="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
		<Dialog.Header>
			<Dialog.Title>Import dashboard YAML</Dialog.Title>
			<Dialog.Description>
				Paste a YAML v1 dashboard document. It is checked first; nothing is fetched, rendered or
				followed, and your current layout stays untouched until you apply a valid preview.
			</Dialog.Description>
		</Dialog.Header>
		<div class="space-y-3">
			<Label for="dashboard-import-text">YAML</Label>
			<Textarea
				id="dashboard-import-text"
				bind:value={importText}
				oninput={onImportTextInput}
				rows={12}
				class="font-mono text-[13px]"
				placeholder={IMPORT_PLACEHOLDER}
			/>
			{#if importErrors.length > 0}
				<div role="alert">
					<ul class="space-y-1 text-sm text-destructive">
						{#each importErrors as error (error)}
							<li>{error}</li>
						{/each}
					</ul>
				</div>
			{/if}
			{#if importPreview}
				<p role="status" class="text-sm">
					Preview: “{importPreview.title}” with {importPreview.widgets.length}
					{importPreview.widgets.length === 1 ? 'widget' : 'widgets'} ({importPreview.widgets
						.map((w) => w.kind)
						.join(', ') || 'none'}). Applying replaces the editing copy only; Save keeps it in this
					browser.
				</p>
			{/if}
			<div class="flex flex-wrap gap-2">
				<Button variant="outline" class="min-h-11" onclick={previewImport}>Preview import</Button>
				<Button class="min-h-11" disabled={!importPreview} onclick={applyImport}>
					Apply preview
				</Button>
				<Button variant="ghost" class="min-h-11" onclick={() => (importOpen = false)}>
					Cancel
				</Button>
			</div>
		</div>
	</Dialog.Content>
</Dialog.Root>

<Dialog.Root bind:open={exportOpen}>
	<Dialog.Content class="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
		<Dialog.Header>
			<Dialog.Title>Export dashboard YAML</Dialog.Title>
			<Dialog.Description>
				Canonical YAML v1 for the layout as shown. Re-importing it returns the same layout.
			</Dialog.Description>
		</Dialog.Header>
		<div class="space-y-3">
			<Label for="dashboard-export-text">YAML</Label>
			<Textarea
				id="dashboard-export-text"
				value={exportText}
				readonly
				rows={14}
				class="font-mono text-[13px]"
			/>
			<div class="flex flex-wrap gap-2">
				<Button class="min-h-11" onclick={downloadExport}>Download dashboard.yaml</Button>
				<Button variant="outline" class="min-h-11" onclick={copyExport}>Copy YAML</Button>
				<Button variant="ghost" class="min-h-11" onclick={() => (exportOpen = false)}>Close</Button>
			</div>
		</div>
	</Dialog.Content>
</Dialog.Root>

<AlertDialog.Root bind:open={resetOpen}>
	<AlertDialog.Content>
		<AlertDialog.Header>
			<AlertDialog.Title>Reset the dashboard layout?</AlertDialog.Title>
			<AlertDialog.Description>
				This replaces your saved layout in this browser with the default layout. This cannot be
				undone from here; export your YAML first if you want to keep it.
			</AlertDialog.Description>
		</AlertDialog.Header>
		<AlertDialog.Footer>
			<AlertDialog.Cancel>Keep my layout</AlertDialog.Cancel>
			<AlertDialog.Action onclick={resetDashboard}>Reset layout</AlertDialog.Action>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>

<style>
	/* Wide screens: 12-column asymmetric rhythm. Narrow: single column
	   in the same DOM reading order. */
	.dashboard-grid {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 1.25rem 1.5rem;
		list-style: none;
		margin: 0;
		padding: 0;
	}
	@media (min-width: 1024px) {
		.dashboard-grid {
			grid-template-columns: repeat(12, minmax(0, 1fr));
		}
		.dashboard-cell {
			grid-column: span var(--w) / span var(--w);
			min-width: 0;
		}
	}
</style>
