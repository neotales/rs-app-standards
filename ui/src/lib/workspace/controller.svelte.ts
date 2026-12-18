import type { ActivityController } from '#lib/activity/controller.svelte.js';
import type { EditorHandle } from '#lib/editor/types.js';
import { SvelteSet } from 'svelte/reactivity';
import { tick } from 'svelte';
import { SAMPLE_FILES } from './files.js';
import { lineColumnAt, searchContents, type SearchHit } from './search.js';
import { loadSavedFiles, persistSavedFile } from './storage.js';

interface WorkspaceControllerOptions {
	/**
	 * Optional local-activity recorder. The shell passes its activity
	 * controller so discrete actions (save/reset/open/search jump) are
	 * recorded with closed-vocabulary outcomes only — never paths,
	 * queries, or content.
	 */
	activity?: ActivityController;
}

function bundledContents(): Record<string, string> {
	return Object.fromEntries(SAMPLE_FILES.map((file) => [file.path, file.content]));
}

/**
 * Sample-workspace state: per-file drafts, carets, saved copies, the
 * active file, and search. Lives in the app shell layout (not the
 * workspace route page) so client-side navigation between views keeps
 * drafts and caret offsets mounted-state intact; the shell calls
 * `load()` on mount to merge browser-local saves.
 */
export class WorkspaceController {
	/** Last saved content per file (bundled, plus browser-local saves). */
	savedContents = $state<Record<string, string>>(bundledContents());
	/** Editable draft per file; survives switching files and themes. */
	drafts = $state<Record<string, string>>({ ...this.savedContents });
	carets = $state<Record<string, number>>({});
	activePath = $state(SAMPLE_FILES[0].path);
	caretOffset = $state(0);
	query = $state('');
	storageError = $state<string | null>(
		typeof localStorage === 'undefined' ? null : loadSavedFiles().error
	);
	/** Incremented on reset so the editor rebuilds with fresh undo history. */
	resetToken = $state(0);
	/** Live editor handle, bound by the Editor component in the shell. */
	editorHandle = $state<EditorHandle | null>(null);

	#activity?: ActivityController;

	constructor(options: WorkspaceControllerOptions = {}) {
		this.#activity = options.activity;
		// Merge browser-local saves for the first client render too, so
		// drafts start from the saved copies (onMount load() re-reads).
		if (typeof localStorage !== 'undefined') {
			for (const [path, content] of Object.entries(loadSavedFiles().saved)) {
				if (path in this.savedContents) {
					this.savedContents[path] = content;
					this.drafts[path] = content;
				}
			}
		}
	}

	/** Merge browser-local saves (called by the shell on mount). */
	load(): void {
		if (typeof localStorage === 'undefined') return;
		const loaded = loadSavedFiles();
		this.storageError = loaded.error;
		for (const [path, content] of Object.entries(loaded.saved)) {
			if (path in this.savedContents) {
				this.savedContents[path] = content;
				this.drafts[path] = content;
			}
		}
	}

	get activeContent(): string {
		return this.drafts[this.activePath] ?? '';
	}

	get caret(): { line: number; column: number } {
		return lineColumnAt(this.activeContent, this.caretOffset);
	}

	get dirtyPaths(): SvelteSet<string> {
		return new SvelteSet(
			SAMPLE_FILES.map((file) => file.path).filter(
				(path) => this.drafts[path] !== this.savedContents[path]
			)
		);
	}

	get fileEntries(): { path: string; dirty: boolean }[] {
		const dirty = this.dirtyPaths;
		return SAMPLE_FILES.map((file) => ({ path: file.path, dirty: dirty.has(file.path) }));
	}

	get hits(): SearchHit[] {
		return searchContents(
			SAMPLE_FILES.map((file) => ({ path: file.path, content: this.drafts[file.path] ?? '' })),
			this.query
		);
	}

	/** Number of files with unsaved drafts (count only, for diagnostics). */
	get unsavedCount(): number {
		return this.dirtyPaths.size;
	}

	/**
	 * Place the caret (and optional selection end) through the editor
	 * handle. Offsets are flat UTF-16 code units; the active engine
	 * clamps them, scrolls the target into view, and focuses. If the
	 * engine is still mounting or switching files, the jump is queued
	 * inside the editor and applied when the document lands.
	 */
	async placeCaret(offset: number, end = offset): Promise<void> {
		this.caretOffset = offset;
		this.carets[this.activePath] = offset;
		await tick();
		this.editorHandle?.jumpTo(offset, end);
	}

	async openFile(path: string): Promise<void> {
		this.activePath = path;
		this.#activity?.record('workspace.file_opened');
		await this.placeCaret(this.carets[path] ?? 0);
	}

	async jumpToHit(hit: SearchHit): Promise<void> {
		this.activePath = hit.path;
		this.#activity?.record('workspace.search_jump');
		await this.placeCaret(hit.offset, hit.offset + hit.matchLength);
	}

	handleContent(content: string, offset: number): void {
		this.drafts[this.activePath] = content;
		this.caretOffset = offset;
		this.carets[this.activePath] = offset;
	}

	handleCaret(offset: number): void {
		this.caretOffset = offset;
		this.carets[this.activePath] = offset;
	}

	saveActive(): void {
		if (!this.dirtyPaths.has(this.activePath)) return;
		const error = persistSavedFile(this.activePath, this.drafts[this.activePath]);
		if (error !== null) {
			this.storageError = error;
			// Outcome code only: the storage message names the file path
			// and must never enter the activity log.
			this.#activity?.record('workspace.save_failed', 'storage_error');
			return;
		}
		this.savedContents[this.activePath] = this.drafts[this.activePath];
		this.storageError = null;
		this.#activity?.record('workspace.saved', 'ok');
	}

	async resetActive(): Promise<void> {
		this.drafts[this.activePath] = this.savedContents[this.activePath];
		// A fresh reset token makes the editor rebuild this document
		// with empty undo history, so discarded edits stay discarded.
		this.resetToken += 1;
		await tick();
		await this.editorHandle?.flush();
		await this.placeCaret(0);
		this.#activity?.record('workspace.reset', 'ok');
	}
}
