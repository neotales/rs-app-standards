<script lang="ts">
	import FileTypeIcon from '#lib/components/workspace/FileTypeIcon.svelte';
	import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Select from '#lib/components/ui/select/index.js';
	import {
		effectiveEngine,
		isFinePointer,
		readEnginePreference,
		storeEnginePreference,
		type EditorEngineId,
		type EditorHandle
	} from '#lib/editor/types.js';
	import { editorPaletteCssVariables, type EditorPalette } from '#lib/editor/theme.js';
	import { saveAriaKeyShortcuts, saveShortcutLabel } from '#lib/keyboard/shortcuts.js';
	import { onDestroy, onMount, tick } from 'svelte';

	interface Props {
		/** Workspace-relative path of the active file. */
		path: string;
		content: string;
		dirty: boolean;
		/** 1-based caret line, for gutter emphasis. */
		caretLine: number;
		/** Incremented by the parent to request an undo-clearing reset. */
		resetToken?: number;
		/**
		 * Effective editor palette, or null to follow the application
		 * tokens. Independent of the application theme; changing it
		 * restyles the editor in place (drafts, caret, selection,
		 * focus, and undo are preserved, never remounted).
		 */
		editorPalette?: EditorPalette | null;
		/** Engine-agnostic handle for caret jumps (search, file open). */
		handle?: EditorHandle | null;
		/**
		 * Current workspace drafts by path, for cross-file JS/TS
		 * intelligence in both engines. Optional: without it,
		 * intelligence covers the active file alone.
		 */
		workspaceFiles?: () => Readonly<Record<string, string>>;
		onContent: (content: string, caretOffset: number) => void;
		onCaret: (offset: number) => void;
		onSave: () => void;
		onReset: () => void;
		/**
		 * Optional: called with the engine kind after a user-initiated
		 * engine switch actually mounts (including a load-failure
		 * fallback). Not called for the initial mount.
		 */
		onEngineChange?: (kind: EditorEngineId) => void;
	}

	let {
		path,
		content,
		dirty,
		caretLine,
		resetToken = 0,
		editorPalette = null,
		handle = $bindable(null),
		workspaceFiles,
		onContent,
		onCaret,
		onSave,
		onReset,
		onEngineChange
	}: Props = $props();

	const ENGINE_LABELS: Record<EditorEngineId, string> = {
		codemirror: 'CodeMirror',
		monaco: 'Monaco',
		textarea: 'Plain text'
	};

	let surfaceElement = $state<HTMLDivElement | null>(null);
	let gutterElement = $state<HTMLDivElement | null>(null);
	let resetOpen = $state(false);
	let textareaElement = $state<HTMLTextAreaElement | null>(null);
	let hostElement = $state<HTMLDivElement | null>(null);
	let pickerTrigger = $state<HTMLButtonElement | null>(null);
	/** What the template renders; starts as the textarea fallback. */
	let engineKind = $state<EditorEngineId>('textarea');
	let pickerValue = $state<EditorEngineId>('codemirror');

	const finePointer = isFinePointer();
	let active: EditorHandle | null = null;
	let lastCaret = 0;
	let lastEngineText: string | null = null;
	let pendingJump: { offset: number; end: number } | null = null;
	let opChain: Promise<void> = Promise.resolve();
	let prevSync: { path: string; content: string; token: number } | null = null;
	/** True once the initial mount settled; only later switches report. */
	let initialMountDone = false;

	const lineNumbers = $derived(content.split('\n'));

	/**
	 * Palette variables scoped to the editor surface. CodeMirror and
	 * the textarea fallback read them (falling back to the
	 * application tokens when no palette is active); Monaco reads
	 * the same effective palette through `setPalette`.
	 */
	const paletteStyle = $derived(
		editorPalette
			? // Trailing semicolon is load-bearing: the template continues
				// with background-color/color declarations on the same style
				// attribute, and a missing separator swallows them into the
				// last custom property (textarea text then loses its pair).
				Object.entries(editorPaletteCssVariables(editorPalette))
					.map(([name, value]) => `${name}:${value}`)
					.join(';') + ';'
			: ''
	);

	function reportContent(text: string, caretOffset: number): void {
		lastEngineText = text;
		lastCaret = caretOffset;
		onContent(text, caretOffset);
	}

	function reportCaret(offset: number): void {
		lastCaret = offset;
		onCaret(offset);
	}

	/**
	 * Plain-textarea engine: the fallback surface. Implements the same
	 * handle contract; the bound `value` keeps it in sync with props.
	 */
	const textareaHandle: EditorHandle = {
		focus() {
			textareaElement?.focus();
		},
		jumpTo(offset, end = offset) {
			const area = textareaElement;
			if (!area) {
				pendingJump = { offset, end };
				return;
			}
			const length = area.value.length;
			const start = Math.max(0, Math.min(offset, length));
			const finish = Math.max(0, Math.min(end, length));
			area.focus();
			area.setSelectionRange(start, finish);
			const line = area.value.slice(0, start).split('\n').length;
			// 24px line height (leading-6); leave context above the target.
			area.scrollTop = Math.max(0, (line - 1) * 24 - 72);
			if (gutterElement) gutterElement.scrollTop = area.scrollTop;
			lastCaret = area.selectionStart ?? start;
		},
		getCaret() {
			return textareaElement?.selectionStart ?? lastCaret;
		},
		getSelection() {
			const area = textareaElement;
			if (!area) return { start: lastCaret, end: lastCaret };
			return { start: area.selectionStart ?? 0, end: area.selectionEnd ?? 0 };
		},
		async setDocument() {
			await tick();
		},
		async resetDocument() {
			await tick();
		},
		setPalette() {
			// The textarea surface reads the palette CSS variables
			// scoped by this component, so there is nothing to do.
		},
		async flush() {
			await tick();
		},
		destroy() {}
	};

	/** Stable handle handed to the parent; delegates to the live engine. */
	const exposedHandle: EditorHandle = {
		focus() {
			(active ?? textareaHandle).focus();
		},
		jumpTo(offset, end = offset) {
			lastCaret = offset;
			if (active) active.jumpTo(offset, end);
			else pendingJump = { offset, end };
		},
		getCaret() {
			return active?.getCaret() ?? lastCaret;
		},
		getSelection() {
			return active?.getSelection() ?? { start: lastCaret, end: lastCaret };
		},
		setDocument(p, c) {
			return enqueue(async () => {
				await active?.setDocument(p, c);
			});
		},
		resetDocument(p, c) {
			return enqueue(async () => {
				await active?.resetDocument(p, c);
			});
		},
		setPalette(palette) {
			active?.setPalette(palette);
		},
		async flush() {
			await opChain;
			await active?.flush().catch(() => undefined);
		},
		destroy() {
			active?.destroy();
			active = null;
		}
	};
	handle = exposedHandle;

	function enqueue(task: () => Promise<void>): Promise<void> {
		const run = opChain.then(task, task);
		opChain = run.catch(() => undefined);
		return run;
	}

	function applyPendingJump(): void {
		if (!pendingJump || !active) return;
		const jump = pendingJump;
		pendingJump = null;
		active.jumpTo(jump.offset, jump.end);
	}

	function destroyActive(): void {
		active?.destroy();
		active = null;
	}

	/**
	 * Mount `kind` for the current path/content. CodeMirror and Monaco
	 * load through dynamic imports in their own chunks; any load or
	 * mount failure falls back (Monaco → CodeMirror → textarea) with
	 * editing intact. Document and caret are preserved across engine
	 * switches; undo history is not (documented limitation).
	 */
	async function activate(kind: EditorEngineId, caret: number): Promise<void> {
		destroyActive();
		if (engineKind !== 'textarea') engineKind = 'textarea';
		await tick();
		if (kind === 'monaco' && !finePointer) kind = 'codemirror';
		if (kind === 'textarea') {
			engineKind = 'textarea';
			active = textareaHandle;
			pickerValue = 'textarea';
			applyPendingJump();
			return;
		}
		engineKind = kind;
		await tick();
		const host = hostElement;
		if (!host) throw new Error('editor host missing');
		if (kind === 'codemirror') {
			const mod = await import('../../editor/codemirror-engine.js');
			const engine = new mod.CodemirrorEngine({
				host,
				path,
				content,
				caretOffset: caret,
				finePointer,
				callbacks: {
					onContent: reportContent,
					onCaret: reportCaret,
					getWorkspaceFiles: workspaceFiles
				},
				palette: editorPalette
			});
			await engine.ready;
			active = engine;
		} else {
			const mod = await import('../../editor/monaco-engine.js');
			const engine = new mod.MonacoEngine({
				host,
				path,
				content,
				caretOffset: caret,
				callbacks: {
					onContent: reportContent,
					onCaret: reportCaret,
					getWorkspaceFiles: workspaceFiles
				},
				palette: editorPalette
			});
			await engine.ready;
			active = engine;
		}
		// A palette change that raced the mount syncs onto the new
		// engine here; re-applying the same palette is harmless.
		active.setPalette(editorPalette);
		pickerValue = kind;
		lastEngineText = content;
		applyPendingJump();
	}

	async function activateWithFallback(kind: EditorEngineId, caret: number): Promise<void> {
		const chain: EditorEngineId[] =
			kind === 'monaco'
				? ['monaco', 'codemirror', 'textarea']
				: kind === 'codemirror'
					? ['codemirror', 'textarea']
					: ['textarea'];
		for (const attempt of chain) {
			try {
				await activate(attempt, caret);
				if (initialMountDone) onEngineChange?.(engineKind);
				return;
			} catch (error) {
				// Load/mount failures degrade to the next engine; the
				// console keeps the reason diagnosable without naming
				// anything about the document being edited.
				console.error(`editor engine "${attempt}" failed to load; falling back`, error);
				destroyActive();
				engineKind = 'textarea';
			}
		}
		engineKind = 'textarea';
		active = textareaHandle;
		if (initialMountDone) onEngineChange?.('textarea');
	}

	function handleEngineChange(value: EditorEngineId | undefined): void {
		if (!value) {
			pickerValue = engineKind;
			return;
		}
		if (value === 'monaco' && !finePointer) {
			// Touch-primary pointers never load Monaco.
			pickerValue = engineKind === 'textarea' ? 'codemirror' : engineKind;
			return;
		}
		pickerValue = value;
		storeEnginePreference(value);
		const caret = exposedHandle.getCaret();
		void enqueue(async () => {
			await activateWithFallback(value, caret);
			// Engine switch transfers document + caret + focus.
			active?.jumpTo(caret);
		});
	}

	// Keep the mounted engine mirroring props: file switches and
	// undo-clearing resets arrive here; ordinary typing never does
	// (reportContent already recorded the new text).
	$effect(() => {
		const currentPath = path;
		const currentContent = content;
		const currentToken = resetToken;
		if (prevSync === null) {
			prevSync = { path: currentPath, content: currentContent, token: currentToken };
			return;
		}
		const prev = prevSync;
		prevSync = { path: currentPath, content: currentContent, token: currentToken };
		if (currentToken !== prev.token) {
			lastEngineText = currentContent;
			void enqueue(async () => {
				await active?.resetDocument(currentPath, currentContent);
			});
		} else if (currentPath !== prev.path) {
			void enqueue(async () => {
				await active?.setDocument(currentPath, currentContent);
			});
		} else if (currentContent !== lastEngineText && lastEngineText !== null) {
			lastEngineText = currentContent;
			void enqueue(async () => {
				await active?.setDocument(currentPath, currentContent);
			});
		}
	});

	// Palette switches restyle the live engine in place. The CSS
	// variables above drive CodeMirror/textarea; Monaco redefines
	// its theme. Neither remounts, so drafts, caret, selection,
	// focus, and undo survive. The prop is read into a local first:
	// with `active` still null on the first run, an optional-chain
	// call would short-circuit without evaluating its argument,
	// leaving the effect with no dependency on the palette.
	$effect(() => {
		const palette = editorPalette;
		active?.setPalette(palette);
	});

	onMount(() => {
		const preference = readEnginePreference();
		const effective = effectiveEngine(preference);
		pickerValue = effective;
		lastEngineText = content;
		const caret = lastCaret;
		void enqueue(async () => {
			await activateWithFallback(effective, caret);
			initialMountDone = true;
		});
	});

	onDestroy(() => {
		destroyActive();
	});

	function syncGutter(event: Event): void {
		if (gutterElement)
			gutterElement.scrollTop = (event.currentTarget as HTMLTextAreaElement).scrollTop;
	}

	function handleInput(event: Event): void {
		const target = event.currentTarget as HTMLTextAreaElement;
		reportContent(target.value, target.selectionStart ?? 0);
	}

	function handleCaret(event: Event): void {
		const target = event.currentTarget as HTMLTextAreaElement;
		reportCaret(target.selectionStart ?? 0);
	}

	/**
	 * Tab inserts two spaces instead of moving focus out of the editor.
	 * Shift+Tab is reverse traversal: it must never rewrite the buffer
	 * (the old handler replaced the selection with two spaces), so it
	 * falls through to the native focus move untouched.
	 */
	async function handleTextareaKeydown(event: KeyboardEvent): Promise<void> {
		if (event.key !== 'Tab' || event.shiftKey) return;
		const target = event.currentTarget as HTMLTextAreaElement;
		event.preventDefault();
		const start = target.selectionStart ?? 0;
		const end = target.selectionEnd ?? 0;
		reportContent(content.slice(0, start) + '  ' + content.slice(end), start + 2);
		await tick();
		target.setSelectionRange(start + 2, start + 2);
	}

	/**
	 * Keyboard escape hatch: Escape inside the editing surface moves
	 * focus to the editor picker when no engine popup handled the key
	 * (engine-handled presses are already default-prevented), so
	 * keyboard users are never trapped in a rich editor.
	 */
	function handleSurfaceKeydown(event: KeyboardEvent): void {
		if (event.key !== 'Escape' || event.defaultPrevented) return;
		pickerTrigger?.focus();
	}

	// Bound imperatively so the layout container needs no ARIA role.
	$effect(() => {
		const surface = surfaceElement;
		if (!surface) return;
		surface.addEventListener('keydown', handleSurfaceKeydown);
		return () => surface.removeEventListener('keydown', handleSurfaceKeydown);
	});

	function confirmReset(): void {
		resetOpen = false;
		onReset();
	}
</script>

<div data-vael-part="editor" class="flex min-h-0 flex-1 flex-col">
	<div class="hairline-b flex min-h-11 shrink-0 flex-wrap items-center gap-x-3 gap-y-1 px-3 py-1">
		<span data-vael-part="editor-tab" class="flex min-w-0 items-center gap-2">
			<FileTypeIcon {path} class="text-foreground" />
			<span class="min-w-0 truncate font-mono text-sm">{path}</span>
		</span>
		{#if dirty}
			<span class="flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
				<span aria-hidden="true" class="size-1.5 rounded-full bg-primary"></span>
				Unsaved
			</span>
		{/if}
		<span id="editor-escape-hint" class="hidden shrink-0 text-xs text-muted-foreground lg:inline">
			Esc to editor controls
		</span>
		<div class="ml-auto flex min-w-0 flex-wrap items-center gap-2">
			<span class="flex items-center gap-1.5">
				<label
					id="editor-engine-label"
					class="hidden text-xs text-muted-foreground sm:inline"
					for="editor-engine-trigger"
				>
					Editor
				</label>
				<Select.Root
					type="single"
					bind:value={pickerValue}
					onValueChange={(value: string) => handleEngineChange(value as EditorEngineId)}
				>
					<Select.Trigger
						id="editor-engine-trigger"
						bind:ref={pickerTrigger}
						size="sm"
						class="h-11 min-h-11 w-36 max-w-full shrink sm:w-40"
						aria-label="Editor engine: {ENGINE_LABELS[pickerValue]}"
					>
						<span class="truncate">{ENGINE_LABELS[pickerValue]}</span>
					</Select.Trigger>
					<Select.Content>
						<Select.Item value="codemirror" label="CodeMirror" class="min-h-11">
							CodeMirror
						</Select.Item>
						<Select.Item value="monaco" label="Monaco" disabled={!finePointer} class="min-h-11">
							{finePointer ? 'Monaco' : 'Monaco (desktop only)'}
						</Select.Item>
						<Select.Item value="textarea" label="Plain text" class="min-h-11">
							Plain text
						</Select.Item>
					</Select.Content>
				</Select.Root>
			</span>
			<Button
				variant="outline"
				size="sm"
				class="h-11 min-h-11 px-3"
				disabled={!dirty}
				onclick={() => (resetOpen = true)}
			>
				Reset
			</Button>
			<Button
				size="sm"
				class="h-11 min-h-11 px-3"
				disabled={!dirty}
				title={`Save (${saveShortcutLabel()})`}
				aria-keyshortcuts={saveAriaKeyShortcuts()}
				onclick={onSave}
			>
				Save
			</Button>
		</div>
	</div>

	<div
		bind:this={surfaceElement}
		data-vael-part="editor-surface"
		data-editor-palette={editorPalette?.id ?? 'follow'}
		aria-describedby="editor-escape-hint"
		class="flex min-h-0 flex-1 bg-[var(--vael-bg-surface)] focus-within:shadow-[inset_0_0_0_2px_var(--vael-focus-ring)] focus-within:ring-2 focus-within:ring-[var(--vael-focus-ring)] focus-within:ring-inset"
		style="{paletteStyle}background-color: var(--vael-editor-background, var(--vael-bg-surface)); color: var(--vael-editor-foreground, var(--vael-text-primary))"
	>
		{#if engineKind === 'textarea'}
			<div
				bind:this={gutterElement}
				aria-hidden="true"
				class="hairline-r w-12 shrink-0 overflow-hidden bg-[var(--vael-bg-sunken)] py-3 select-none"
				style="background-color: var(--vael-editor-gutter-background, var(--vael-bg-sunken)); color: var(--vael-editor-gutter-foreground, var(--vael-text-muted))"
			>
				{#each lineNumbers as _line, index (index)}
					<!-- Numbers inherit the gutter ink above (contrast-tested
					     per palette); the current line differs by weight only,
					     never by an app-theme colour that can vanish on the
					     gutter background. -->
					<div
						class="h-6 pr-3 text-right font-mono text-[12px] leading-6 {index + 1 === caretLine
							? 'font-bold'
							: 'font-medium'}"
					>
						{index + 1}
					</div>
				{/each}
			</div>
			<textarea
				bind:this={textareaElement}
				value={content}
				aria-label="Editing {path}"
				aria-describedby="editor-escape-hint"
				aria-multiline="true"
				spellcheck={false}
				autocomplete="off"
				autocapitalize="off"
				class="min-w-0 flex-1 resize-none overflow-auto bg-transparent px-4 py-3 font-mono text-[13px] leading-6 whitespace-pre text-foreground outline-none focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--vael-focus-ring)]"
				style="caret-color: var(--vael-editor-caret, var(--vael-accent-text)); color: var(--vael-editor-foreground, var(--vael-text-primary))"
				oninput={handleInput}
				onclick={handleCaret}
				onkeyup={handleCaret}
				onselect={handleCaret}
				onscroll={syncGutter}
				onkeydown={handleTextareaKeydown}></textarea>
		{:else}
			<div
				bind:this={hostElement}
				class="min-w-0 flex-1 overflow-hidden"
				data-editor-host={engineKind}
			></div>
		{/if}
	</div>
</div>

<AlertDialog.Root bind:open={resetOpen}>
	<AlertDialog.Content>
		<AlertDialog.Header>
			<AlertDialog.Title>Discard unsaved changes?</AlertDialog.Title>
			<AlertDialog.Description>
				{path} will return to its last saved copy in this browser. The edits in the editor right now will
				be lost.
			</AlertDialog.Description>
		</AlertDialog.Header>
		<AlertDialog.Footer>
			<AlertDialog.Cancel>Keep editing</AlertDialog.Cancel>
			<AlertDialog.Action variant="destructive-solid" onclick={confirmReset}>
				Discard changes
			</AlertDialog.Action>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>
