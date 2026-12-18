import { SvelteMap, SvelteSet } from 'svelte/reactivity';
import type { BackendMode } from '#lib/capability.js';
import {
	buildLocalAnswer,
	MAX_PROMPT_CHARS,
	type LocalAnswer
} from '#lib/components/ai-elements/engine.js';
import { ChatApiError, isAbortError, newTurnId, streamChatTurn } from './client.js';
import {
	CHAT_HISTORY_CHOICE_KEY,
	CHAT_HISTORY_LIMITS,
	CHAT_HISTORY_STORAGE_KEY_PREFIX,
	deriveConversationTitle,
	loadHistory,
	loadHistoryChoice,
	saveHistory,
	saveHistoryChoice,
	trimMessages,
	type ChatHistoryChoice,
	type ChatHistoryMode,
	type ChatHistoryStorage,
	type StoredChatMessage,
	type StoredConversation
} from './history.js';

/** Lifecycle of one message in the transcript. */
export type ChatMessageStatus = 'streaming' | 'done' | 'error' | 'cancelled' | 'interrupted';

/** One message in the transcript. Rendered as text only, never HTML. */
export interface ChatMessage {
	id: string;
	role: 'user' | 'assistant';
	text: string;
	status: ChatMessageStatus;
	/** Generic server/local message shown under a failed assistant turn. */
	errorText?: string;
	/** True when the saved copy was cut at the per-message cap (see history). */
	truncated?: boolean;
	/** Epoch milliseconds when the message was appended. */
	createdAt: number;
}

/** Which conversation list this controller is showing. */
export type ChatConversationMode = ChatHistoryMode;

/** Retry state scoped to one conversation/turn (never shared across them). */
export interface ChatRetryState {
	userText: string;
	/** Assistant placeholder to reuse, or null after a pre-stream rejection. */
	assistantId: string | null;
}

/**
 * In-memory conversation: stored shape, but messages may still stream.
 * Runtime-only fields (`origin`, `bannerError`, `retry`, `restored`,
 * `attachedLive`) are never persisted.
 */
export type ChatConversation = Omit<StoredConversation, 'messages'> & {
	messages: ChatMessage[];
	/**
	 * `saved`: this record is (or will be) in browser storage.
	 * `private`: session-only — never written, even if saving is later
	 * re-enabled, until the user explicitly saves this conversation.
	 */
	origin?: 'saved' | 'private';
	/** Pre-stream failure banner belonging to this conversation only. */
	bannerError?: string;
	/** This conversation's user-action retry state, if any. */
	retry?: ChatRetryState | null;
};
/** Which answer engine a send uses. Server is the only network path. */
export type ChatEngine = 'server' | 'local';

/** Stable turn outcome codes reported to the optional finish hook. */
export type ChatTurnOutcome = 'ok' | 'error' | 'cancelled';

interface ChatControllerOptions {
	fetchFn?: typeof fetch;
	turnIdFn?: () => string;
	/**
	 * Answer engine override (tests, and the static route via
	 * {@link ChatController.configure}). Defaults to `server`.
	 */
	engine?: ChatEngine;
	/** History namespace override; defaults to the engine's mode. */
	mode?: ChatConversationMode;
	/** Storage override for tests; defaults to `localStorage`. */
	storage?: ChatHistoryStorage | null;
	/** Local-demo answer builder override (tests inject failures). */
	buildLocalAnswerFn?: (prompt: string) => LocalAnswer;
	/** Milliseconds between revealed local-answer chunks. */
	localIntervalMs?: number;
	/** Words revealed per local-answer tick. */
	localWordsPerTick?: number;
	/** Clock override (tests). */
	nowFn?: () => number;
	/**
	 * Optional hook called when a turn settles as error or cancelled with
	 * the stable outcome code only (never the prompt, reply, or turn id,
	 * and never for a successful turn) so the shell can record
	 * closed-vocabulary local activity.
	 */
	onTurnFinished?: (outcome: ChatTurnOutcome) => void;
}

/** Fixed local-demo reveal pacing (same feel as the AI elements sample). */
const DEFAULT_LOCAL_INTERVAL_MS = 55;
const DEFAULT_LOCAL_WORDS_PER_TICK = 4;
/** Minimum gap between during-stream history writes. */
const PERSIST_THROTTLE_MS = 250;

/** Split answer text into whitespace-preserving chunks of whole words. */
function chunkWords(text: string, wordsPerTick: number): string[] {
	const tokens = text.split(/(\s+)/).filter((token) => token !== '');
	const chunks: string[] = [];
	let current = '';
	let words = 0;
	for (const token of tokens) {
		current += token;
		if (token.trim() !== '') words += 1;
		if (words >= wordsPerTick) {
			chunks.push(current);
			current = '';
			words = 0;
		}
	}
	if (current !== '') chunks.push(current);
	return chunks;
}

/** Fence token for a local answer's code excerpt label. */
function fenceLang(answer: LocalAnswer): string {
	const label = answer.code?.language.toLowerCase() ?? 'text';
	return /^[a-z][a-z0-9]*$/.test(label) ? label : 'text';
}

/**
 * Full local-demo reply text: the answer body, then any exact code excerpt
 * as a fenced block, then cited source lines as plain text. This is the
 * stored/rendered form, so a saved local conversation reads the same after
 * reload as it did live.
 */
function localAnswerText(answer: LocalAnswer): string {
	const parts: string[] = [answer.body];
	if (answer.code) {
		parts.push(`\`\`\`${fenceLang(answer)}\n${answer.code.code}\n\`\`\``);
	}
	if (answer.sources.length > 0) {
		const lines = answer.sources.map(
			(source) => `${source.path}:${source.line} — “${source.excerpt}”`
		);
		parts.push(`Sources:\n${lines.join('\n')}`);
	}
	return parts.join('\n\n');
}

/** Controllers listening for cross-tab storage changes (shell-lifetime). */
const liveControllers = new SvelteSet<ChatController>();
let storageListenerAttached = false;

/**
 * Attach the single shared `storage` listener (once). It lives on the
 * controller, not the pane, so reconciliation keeps working after the
 * user navigates away from `/chat` — the shell owns the controller.
 */
function ensureStorageListener(): void {
	if (storageListenerAttached || typeof globalThis.window === 'undefined') return;
	storageListenerAttached = true;
	globalThis.window.addEventListener('storage', (event) => {
		for (const controller of [...liveControllers]) controller.onStorageEvent(event);
	});
}

/**
 * Chat state for `/chat`: conversations, drafts, one in-flight turn, and
 * (only after the user's per-mode choice) bounded browser-local history.
 *
 * Lives in the persistent shell (not the pane) so closing and reopening
 * the view keeps conversations and per-conversation drafts. One turn at a
 * time; `stop()` aborts the server fetch or the local reveal timer.
 * Failures never retry on their own: {@link ChatController.retryLast} runs
 * only from an explicit user action, always with a fresh turn id, and
 * retry/banner state is scoped to the conversation that failed.
 *
 * Engines: `server` sends one non-retried SSE turn to the same-origin
 * loopback backend (existing behaviour, unchanged). `local` answers from
 * the bundled deterministic sample engine with no network at all. The
 * route sets both via {@link ChatController.configure}; a server failure
 * is never silently answered by the local engine.
 *
 * History and provenance: separate per mode, loaded on `configure`. The
 * server conversation id and turn ids live in memory only and are never
 * stored, so a saved server transcript is not proof the provider session
 * still exists — after reload it is a restored transcript, and sending
 * in it starts a new server conversation in a new local conversation
 * (see `isRestoredTranscript`). Turning saving off does not delete
 * previously saved records (copied explicitly in the UI, deletable via
 * “Delete saved history”); conversations created while private stay
 * private even after saving is re-enabled, until explicitly saved.
 * Every write first merges with current storage and honours deletion
 * tombstones, so a stale tab cannot resurrect another tab's clear/delete
 * or silently overwrite records it never loaded; if the active
 * conversation is deleted elsewhere mid-stream it is stopped, removed,
 * and a visible conflict is shown. The save/private choice itself is
 * per-mode and synced across tabs (re-read before every write).
 */
export class ChatController {
	/** Conversations in the current mode, oldest first (sidebar sorts). */
	conversations = $state<ChatConversation[]>([]);
	/** Id of the conversation shown in the transcript. */
	activeId = $state<string | null>(null);
	/** History namespace currently loaded. */
	mode = $state<ChatConversationMode>('server');
	/** Answer engine sends use. */
	engine = $state<ChatEngine>('server');
	/** True while a turn is streaming. */
	busy = $state(false);
	/** Per-mode persistence choice; null means the user has not chosen yet. */
	historyChoice = $state<ChatHistoryChoice | null>(null);
	/** History read/write problem to show, or null when clean. */
	storageError = $state<string | null>(null);
	/** Cross-tab conflict to show (e.g. active conversation deleted elsewhere). */
	storageConflict = $state<string | null>(null);
	/** Conversations currently on disk for this mode (incl. not loaded). */
	diskSavedCount = $state(0);
	/** Composer draft for the active conversation. */
	draft = $state('');

	#serverConversationId: string | null = null;
	#liveConversationId: string | null = null;
	#abortController: AbortController | null = null;
	#generation = 0;
	#configuredMode: BackendMode | null = null;
	#drafts = new SvelteMap<string, string>();
	#localDeletedIds = new SvelteSet<string>();
	#diskSavedIds: string[] = [];
	#pendingSync = false;
	#lastSyncFingerprint = '';
	#streamingUserText = '';
	#localTimer: ReturnType<typeof setInterval> | null = null;
	#localFinish: ((outcome: ChatTurnOutcome) => void) | null = null;
	#lastPersistAt = 0;

	#fetchFn?: typeof fetch;
	#turnIdFn: () => string;
	#storage: ChatHistoryStorage | null | undefined;
	#buildLocalAnswerFn: (prompt: string) => LocalAnswer;
	#localIntervalMs: number;
	#localWordsPerTick: number;
	#nowFn: () => number;
	#onTurnFinished?: (outcome: ChatTurnOutcome) => void;

	constructor(options: ChatControllerOptions = {}) {
		this.#fetchFn = options.fetchFn;
		this.#turnIdFn = options.turnIdFn ?? newTurnId;
		this.engine = options.engine ?? 'server';
		this.mode = options.mode ?? (this.engine === 'local' ? 'local' : 'server');
		this.#storage = options.storage;
		this.#buildLocalAnswerFn = options.buildLocalAnswerFn ?? ((prompt) => buildLocalAnswer(prompt));
		this.#localIntervalMs = Math.max(1, options.localIntervalMs ?? DEFAULT_LOCAL_INTERVAL_MS);
		this.#localWordsPerTick = Math.max(
			1,
			options.localWordsPerTick ?? DEFAULT_LOCAL_WORDS_PER_TICK
		);
		this.#nowFn = options.nowFn ?? (() => Date.now());
		this.#onTurnFinished = options.onTurnFinished;
		const fresh = this.#freshConversation();
		this.conversations = [fresh];
		this.activeId = fresh.id;
	}

	/** The conversation shown in the transcript, if any. */
	get activeConversation(): ChatConversation | undefined {
		return this.conversations.find((conversation) => conversation.id === this.activeId);
	}

	/** Messages of the active conversation, oldest first. */
	get messages(): ChatMessage[] {
		return this.activeConversation?.messages ?? [];
	}

	/** True once the active conversation has any message. */
	get hasConversation(): boolean {
		return this.messages.length > 0;
	}

	/** Pre-stream failure banner for the active conversation (scoped). */
	get errorMessage(): string | null {
		return this.activeConversation?.bannerError ?? null;
	}

	set errorMessage(value: string | null) {
		const active = this.activeConversation;
		if (active) active.bannerError = value ?? undefined;
	}

	/**
	 * True when the active server transcript has no live server session
	 * attached (restored from storage, or detached by switching away).
	 * Sending then starts a new server conversation — see the class doc.
	 */
	get isRestoredTranscript(): boolean {
		const active = this.activeConversation;
		return (
			this.engine === 'server' &&
			active !== undefined &&
			active.messages.length > 0 &&
			active.id !== this.#liveConversationId
		);
	}

	/** True when the active conversation has a retryable turn. */
	get canRetry(): boolean {
		return !this.busy && this.activeConversation?.retry != null;
	}

	/** Assistant message id the active conversation's retry would reuse. */
	get retryAssistantId(): string | null {
		return this.activeConversation?.retry?.assistantId ?? null;
	}

	/**
	 * Point the controller at a build mode: `static` selects the local
	 * demo engine and the `local` history namespace, `server` the SSE
	 * engine and the `server` namespace. Idempotent per mode (re-syncs
	 * from storage); switching mode abandons any in-flight turn and
	 * loads that mode's history (when the user chose to save it).
	 * Called by the chat route.
	 */
	configure(buildMode: BackendMode): void {
		liveControllers.add(this);
		ensureStorageListener();
		const historyMode: ChatConversationMode = buildMode === 'static' ? 'local' : 'server';
		if (this.#configuredMode === buildMode) {
			this.mode = historyMode;
			this.engine = historyMode === 'local' ? 'local' : 'server';
			this.syncFromStorage();
			return;
		}
		this.#configuredMode = buildMode;
		this.#generation += 1;
		this.#abortController?.abort();
		this.#abortController = null;
		this.#clearLocalTimer();
		const finish = this.#localFinish;
		this.#localFinish = null;
		finish?.('cancelled');
		this.busy = false;
		this.mode = historyMode;
		this.engine = historyMode === 'local' ? 'local' : 'server';
		this.#serverConversationId = null;
		this.#liveConversationId = null;
		this.#drafts.clear();
		this.#localDeletedIds.clear();
		this.#pendingSync = false;
		this.draft = '';
		this.historyChoice = loadHistoryChoice(historyMode, this.#storage);
		const loaded = loadHistory(historyMode, this.#storage);
		this.#lastSyncFingerprint = this.#fingerprint(loaded);
		this.#diskSavedIds = loaded.conversations.map((c) => c.id);
		this.diskSavedCount = loaded.conversations.length;
		this.storageError = loaded.error;
		if (this.historyChoice === 'save') {
			this.conversations = loaded.conversations.map((conversation) =>
				this.#asChatConversation(conversation)
			);
		} else {
			// Private/undecided: saved records stay on disk (counted
			// above, deletable explicitly) but are not loaded.
			this.conversations = [];
		}
		const first = this.conversations[0];
		if (first) {
			this.activeId = first.id;
		} else {
			const fresh = this.#freshConversation();
			this.conversations = [fresh];
			this.activeId = fresh.id;
		}
		this.#seedRetryFor(this.activeConversation);
	}

	/** Stop listening for cross-tab changes and abort any in-flight turn. */
	dispose(): void {
		liveControllers.delete(this);
		this.#generation += 1;
		this.#abortController?.abort();
		this.#abortController = null;
		this.#clearLocalTimer();
		const finish = this.#localFinish;
		this.#localFinish = null;
		finish?.('cancelled');
		this.busy = false;
	}

	/**
	 * Handle a `storage` event from another tab: adopt its choice,
	 * honour deletions of the active conversation even mid-stream, and
	 * reconcile the list (queued while busy, applied on settle).
	 */
	onStorageEvent(event: StorageEvent): void {
		if (this.#configuredMode === null) return;
		const key = event.key;
		const isChoiceKey = key === null || key === CHAT_HISTORY_CHOICE_KEY;
		const isHistoryKey =
			key === null ||
			(key.startsWith(CHAT_HISTORY_STORAGE_KEY_PREFIX) &&
				!isChoiceKey &&
				key.includes(`:${this.mode}:`));
		if (!isChoiceKey && !isHistoryKey) return;
		this.#adoptStoredChoice();
		const active = this.activeConversation;
		if (active && active.origin !== 'private' && isHistoryKey) {
			const loaded = loadHistory(this.mode, this.#storage);
			if (loaded.deletedIds.includes(active.id)) {
				this.#handleRemoteDeletion(active.id, this.busy);
				return;
			}
		}
		if (this.busy) {
			this.#pendingSync = true;
			return;
		}
		this.syncFromStorage();
	}

	// -- choice and drafts -------------------------------------------------

	/** Adopt another tab's stored choice, if it differs. Returns changed. */
	#adoptStoredChoice(): boolean {
		const stored = loadHistoryChoice(this.mode, this.#storage);
		if (stored === null || stored === this.historyChoice) return false;
		this.historyChoice = stored;
		return true;
	}

	/** Update the active conversation's draft (preserved across views). */
	setDraft(text: string): void {
		this.draft = text;
		if (this.activeId !== null) this.#drafts.set(this.activeId, text);
	}

	// -- conversation operations -------------------------------------------

	/** Start a fresh empty conversation and show it. Refused while busy. */
	newConversation(): boolean {
		if (this.busy) return false;
		this.#activateFresh();
		return true;
	}

	/** Show another conversation. Refused while busy or for unknown ids. */
	selectConversation(id: string): boolean {
		if (this.busy) return false;
		const target = this.conversations.find((conversation) => conversation.id === id);
		if (!target) return false;
		if (id === this.activeId) return true;
		this.activeId = id;
		if (id !== this.#liveConversationId) {
			// Switching away detaches the live server session; it is not
			// stored, so there is nothing to reattach later.
			this.#serverConversationId = null;
			this.#liveConversationId = null;
		}
		// Banner/retry are per-conversation: switching only reseeds the
		// target's own retry from its own last retryable turn.
		this.#seedRetryFor(target);
		this.draft = this.#drafts.get(id) ?? '';
		return true;
	}

	/** Rename a conversation (max title length). Returns false if refused. */
	renameConversation(id: string, rawTitle: string): boolean {
		if (this.busy) return false;
		const title = rawTitle.trim().slice(0, CHAT_HISTORY_LIMITS.maxTitleChars);
		if (title === '') return false;
		const conversation = this.conversations.find((item) => item.id === id);
		if (!conversation) return false;
		conversation.title = title;
		conversation.titleCustom = true;
		conversation.updatedAt = this.#nowFn();
		if (conversation.origin !== 'private') {
			if (this.historyChoice === 'save') {
				this.#persistNow();
			} else {
				// Title-only storage update: no message text is written
				// while private, but the already-saved record follows.
				this.#updateStorageRecord(id, {
					title,
					titleCustom: true,
					updatedAt: conversation.updatedAt
				});
			}
		}
		return true;
	}

	/** Delete one conversation (and its draft). Refused while busy. */
	deleteConversation(id: string): boolean {
		if (this.busy) return false;
		const conversation = this.conversations.find((item) => item.id === id);
		if (!conversation) return false;
		const wasSaved = conversation.origin !== 'private';
		if (wasSaved) this.#localDeletedIds.add(id);
		this.conversations = this.conversations.filter((item) => item.id !== id);
		this.#drafts.delete(id);
		if (this.#liveConversationId === id) {
			this.#serverConversationId = null;
			this.#liveConversationId = null;
		}
		if (this.activeId === id) {
			this.#activateMostRecent();
		}
		if (wasSaved) {
			// Deletion is explicit consent to remove the stored copy,
			// in either choice mode (never writes private text).
			if (this.historyChoice === 'save') this.#persistNow();
			else this.#applyStorageDeletions([id]);
		}
		return true;
	}

	/**
	 * Clear the visible conversations in the current mode. Saved records
	 * loaded here are deleted from storage too (tombstones); saved
	 * records not loaded while private stay until “Delete saved
	 * history”. The other mode is untouched. Refused while busy.
	 */
	clearConversations(): boolean {
		if (this.busy) return false;
		this.#generation += 1;
		this.#serverConversationId = null;
		this.#liveConversationId = null;
		this.#drafts.clear();
		const savedIds = this.conversations.filter((c) => c.origin !== 'private').map((c) => c.id);
		for (const id of savedIds) this.#localDeletedIds.add(id);
		const fresh = this.#freshConversation();
		this.conversations = [fresh];
		this.activeId = fresh.id;
		this.draft = '';
		if (this.historyChoice === 'save') {
			for (const id of this.#diskSavedIds) this.#localDeletedIds.add(id);
			this.#persistNow();
		} else {
			this.#applyStorageDeletions(savedIds);
		}
		return true;
	}

	/**
	 * Explicitly delete every saved record for this mode from storage,
	 * without turning saving on. Private conversations are untouched.
	 * Refused while busy.
	 */
	deleteSavedHistory(): boolean {
		if (this.busy) return false;
		const loaded = loadHistory(this.mode, this.#storage);
		for (const conversation of loaded.conversations) {
			this.#localDeletedIds.add(conversation.id);
		}
		const activeWasSaved = this.activeConversation?.origin !== 'private';
		this.conversations = this.conversations.filter((c) => c.origin === 'private');
		if (activeWasSaved || !this.activeConversation) this.#activateMostRecent();
		this.storageError = saveHistory(this.mode, [], this.#storage, [
			...loaded.deletedIds,
			...this.#localDeletedIds
		]);
		this.#refreshDiskProbe();
		return this.storageError === null;
	}

	/**
	 * Explicitly save one private conversation (per-record consent).
	 * Only in save mode; refused while busy.
	 */
	promoteConversation(id: string): boolean {
		if (this.busy || this.historyChoice !== 'save') return false;
		const conversation = this.conversations.find((item) => item.id === id);
		if (!conversation || conversation.origin !== 'private') return false;
		if (this.#localDeletedIds.has(id)) return false;
		conversation.origin = 'saved';
		this.#persistNow();
		return true;
	}

	/**
	 * Record the user's before-saving choice for this mode (synced to
	 * other tabs). First-ever `save` promotes this session's
	 * conversations; re-enabling after `ephemeral` never backfills
	 * private-origin conversations (merge preserves on-disk records).
	 * Returns false when the choice itself could not be stored; the
	 * in-memory choice still applies for this page session.
	 */
	setHistoryChoice(choice: ChatHistoryChoice): boolean {
		const previous = this.historyChoice;
		this.historyChoice = choice;
		const error = saveHistoryChoice(this.mode, choice, this.#storage);
		if (error !== null) {
			this.storageError = error;
			return false;
		}
		if (choice === 'save') {
			if (previous === null) {
				for (const conversation of this.conversations) conversation.origin = 'saved';
			}
			this.#persistNow();
		} else {
			this.storageError = null;
		}
		return true;
	}

	/** Dismiss the storage problem banner (the next save re-checks). */
	dismissStorageError(): void {
		this.storageError = null;
	}

	/** Dismiss the cross-tab conflict banner. */
	dismissStorageConflict(): void {
		this.storageConflict = null;
	}

	/**
	 * Re-read this mode's stored history and choice (another tab saved
	 * changes). While busy this queues a sync for settle time; the
	 * merge-before-write in `#persistNow` still honours tombstones and
	 * the stored choice before every write. Private conversations are
	 * preserved; saved ones not loaded while private stay hidden.
	 */
	syncFromStorage(): boolean {
		this.#adoptStoredChoice();
		if (this.busy) {
			this.#pendingSync = true;
			return false;
		}
		const loaded = loadHistory(this.mode, this.#storage);
		this.#diskSavedIds = loaded.conversations.map((c) => c.id);
		this.diskSavedCount = loaded.conversations.length;
		if (loaded.error !== null) {
			this.storageError = loaded.error;
			return false;
		}
		// Unchanged since our last load/write: no state writes at all
		// (configure() re-syncs from a route effect; writing here would loop).
		if (this.#fingerprint(loaded) === this.#lastSyncFingerprint) return true;
		this.#lastSyncFingerprint = this.#fingerprint(loaded);
		const liveId = this.#liveConversationId;
		const previousSavedIds = new SvelteSet(
			this.conversations.filter((c) => c.origin !== 'private').map((c) => c.id)
		);
		const privateConversations = this.conversations.filter((c) => c.origin === 'private');
		let savedConversations = loaded.conversations.map((conversation) => {
			const chat = this.#asChatConversation(conversation);
			chat.restored = conversation.id !== liveId;
			return chat;
		});
		if (this.historyChoice !== 'save') {
			// While private, only already-loaded saved records stay
			// visible (refreshed); new on-disk records stay hidden.
			savedConversations = savedConversations.filter((c) => previousSavedIds.has(c.id));
		}
		const active = this.activeConversation;
		const activeDeletedRemotely =
			active !== undefined && active.origin !== 'private' && loaded.deletedIds.includes(active.id);
		this.conversations = [...savedConversations, ...privateConversations];
		if (activeDeletedRemotely && active) {
			this.#drafts.delete(active.id);
			this.storageConflict =
				'This conversation was deleted in another tab and has been removed here. Nothing was restored.';
			if (this.#liveConversationId === active.id) {
				this.#serverConversationId = null;
				this.#liveConversationId = null;
			}
			this.#activateMostRecent();
		} else if (!this.activeConversation) {
			this.#activateMostRecent();
		}
		this.#seedRetryFor(this.activeConversation);
		return true;
	}

	// -- sending and retry ---------------------------------------------------

	/**
	 * Send one user message and stream the assistant reply into the
	 * active conversation. Resolves when the turn settles (done, error,
	 * stopped, or remotely deleted). Returns false without sending when
	 * busy or the text is empty. Sending while private in a previously
	 * saved conversation — or in a restored server transcript — starts
	 * a new conversation first; the saved copy is left untouched.
	 */
	async send(rawText: string): Promise<boolean> {
		const text =
			this.engine === 'local' ? rawText.trim().slice(0, MAX_PROMPT_CHARS) : rawText.trim();
		if (text === '' || this.busy) return false;

		let conversation = this.activeConversation;
		if (!conversation) {
			this.#activateFresh();
			conversation = this.activeConversation;
			if (!conversation) return false;
		}
		const forkToFresh =
			conversation.messages.length > 0 &&
			((this.historyChoice !== 'save' && conversation.origin !== 'private') ||
				(this.engine === 'server' &&
					conversation.restored === true &&
					conversation.id !== this.#liveConversationId));
		if (forkToFresh) {
			this.#activateFresh();
			conversation = this.activeConversation;
			if (!conversation) return false;
		} else if (
			conversation.origin === 'saved' &&
			conversation.messages.length === 0 &&
			this.historyChoice !== 'save'
		) {
			// Nothing of this record is on disk yet (empty records are
			// never persisted), so it can safely become private.
			conversation.origin = 'private';
		}

		const generation = this.#generation;
		const now = this.#nowFn();
		const firstMessage = conversation.messages.length === 0;
		conversation.messages = [
			...conversation.messages,
			{
				id: `m-${this.#turnIdFn()}`,
				role: 'user',
				text,
				status: 'done',
				createdAt: now
			},
			{
				id: `m-${this.#turnIdFn()}`,
				role: 'assistant',
				text: '',
				status: 'streaming',
				createdAt: now
			}
		];
		const assistantId = conversation.messages[conversation.messages.length - 1]?.id ?? '';
		conversation.messages = trimMessages(conversation.messages);
		if (firstMessage && conversation.titleCustom !== true) {
			conversation.title = deriveConversationTitle(text);
		}
		conversation.updatedAt = now;
		conversation.attachedLive = true;
		conversation.restored = false;
		this.#liveConversationId = conversation.id;
		conversation.retry = null;
		conversation.bannerError = undefined;
		this.#streamingUserText = text;
		this.setDraft('');
		this.busy = true;
		this.#persistNow();
		if (generation !== this.#generation) return true; // remotely deleted

		const outcome =
			this.engine === 'local'
				? await this.#runLocalTurn(text, assistantId, generation)
				: await this.#runServerTurn(text, assistantId, generation);
		this.#settleTurn(generation, outcome);
		return true;
	}

	/**
	 * Re-run the active conversation's last failed/stopped turn, by
	 * explicit user action only — scoped to that conversation's own
	 * prompt/placeholder. A pre-stream rejection reuses its user
	 * message; an in-stream failure or stop reuses its assistant
	 * placeholder. In server mode a restored transcript instead starts
	 * a new local conversation (the saved copy is never replayed into a
	 * new server session). Always a single attempt with a fresh turn
	 * id — never an automatic retry.
	 */
	retryLast(): boolean {
		if (this.busy) return false;
		const conversation = this.activeConversation;
		if (!conversation) return false;
		this.#seedRetryFor(conversation);
		const retry = conversation.retry;
		if (!retry) return false;
		const { userText, assistantId } = retry;
		if (
			this.engine === 'server' &&
			conversation.restored === true &&
			conversation.messages.length > 0
		) {
			void this.send(userText);
			return true;
		}
		if (assistantId !== null) {
			const message = conversation.messages.find((item) => item.id === assistantId);
			if (!message || message.role !== 'assistant') {
				conversation.retry = null;
				return false;
			}
		}
		conversation.bannerError = undefined;
		conversation.retry = null;
		this.#streamingUserText = userText;
		let reusedId = assistantId ?? '';
		if (assistantId !== null) {
			const message = conversation.messages.find((item) => item.id === assistantId);
			if (!message) return false;
			message.text = '';
			message.status = 'streaming';
			delete message.errorText;
			delete message.truncated;
		} else {
			reusedId = `m-${this.#turnIdFn()}`;
			conversation.messages = [
				...conversation.messages,
				{
					id: reusedId,
					role: 'assistant',
					text: '',
					status: 'streaming',
					createdAt: this.#nowFn()
				}
			];
			conversation.updatedAt = this.#nowFn();
		}
		const generation = this.#generation;
		this.busy = true;
		this.#persistNow();
		if (generation !== this.#generation) return true;
		void (async () => {
			const outcome =
				this.engine === 'local'
					? await this.#runLocalTurn(userText, reusedId, generation)
					: await this.#runServerTurn(userText, reusedId, generation);
			this.#settleTurn(generation, outcome);
		})();
		return true;
	}

	/**
	 * Abort the in-flight turn, if any. The partial reply stays, marked
	 * stopped (server: `cancelled`; local reveal: `cancelled` too), with
	 * retry state on its own conversation.
	 */
	stop(): void {
		this.#abortController?.abort();
		if (this.#localTimer !== null) {
			this.#clearLocalTimer();
			for (const conversation of this.conversations) {
				const streaming = conversation.messages.find(
					(message) => message.status === 'streaming' && message.role === 'assistant'
				);
				if (streaming) {
					streaming.status = 'cancelled';
					conversation.retry = {
						userText: this.#streamingUserText,
						assistantId: streaming.id
					};
				}
			}
			const finish = this.#localFinish;
			this.#localFinish = null;
			this.#persistNow();
			finish?.('cancelled');
		}
	}

	/**
	 * Start a new conversation (legacy name): abort any in-flight turn
	 * and show a fresh empty conversation. Saved history is kept.
	 */
	newChat(): void {
		this.#generation += 1;
		this.stop();
		this.#abortController = null;
		this.#clearLocalTimer();
		this.#serverConversationId = null;
		this.#liveConversationId = null;
		this.busy = false;
		this.#activateFresh();
	}

	/** Settle bookkeeping shared by send/retry paths. */
	#settleTurn(generation: number, outcome: ChatTurnOutcome): void {
		if (generation !== this.#generation) return;
		this.busy = false;
		if (outcome !== 'ok') this.#onTurnFinished?.(outcome);
		if (this.#pendingSync) {
			this.#pendingSync = false;
			this.syncFromStorage();
		}
	}

	// -- internals ---------------------------------------------------------

	#freshConversation(): ChatConversation {
		const now = this.#nowFn();
		return {
			id: `c-${this.#turnIdFn()}`,
			title: 'New chat',
			mode: this.mode,
			createdAt: now,
			updatedAt: now,
			messages: [],
			attachedLive: false,
			restored: false,
			origin: this.historyChoice === 'save' ? 'saved' : 'private',
			retry: null
		};
	}

	#asChatConversation(stored: StoredConversation): ChatConversation {
		return {
			...stored,
			messages: stored.messages.map((m) => ({ ...m })),
			attachedLive: false,
			restored: true,
			origin: 'saved'
		};
	}

	#activateFresh(): void {
		const fresh = this.#freshConversation();
		this.conversations = [fresh, ...this.conversations];
		this.activeId = fresh.id;
		this.#serverConversationId = null;
		this.#liveConversationId = null;
		this.draft = '';
		this.#drafts.set(fresh.id, '');
	}

	#activateMostRecent(): void {
		const next = this.#mostRecent();
		if (next) {
			this.activeId = next.id;
			this.#seedRetryFor(next);
			this.draft = this.#drafts.get(next.id) ?? '';
		} else {
			const fresh = this.#freshConversation();
			this.conversations = [...this.conversations, fresh];
			this.activeId = fresh.id;
			this.draft = '';
		}
	}

	#mostRecent(): ChatConversation | undefined {
		return [...this.conversations].sort((a, b) => b.updatedAt - a.updatedAt)[0];
	}

	/**
	 * Reconstruct a conversation's retry state from its own last
	 * retryable assistant turn (error/cancelled/interrupted), if it has
	 * none recorded. Never crosses conversations.
	 */
	#seedRetryFor(conversation: ChatConversation | undefined): void {
		if (!conversation || conversation.retry !== undefined) return;
		const messages = conversation.messages;
		const lastAssistant = [...messages].reverse().find((m) => m.role === 'assistant');
		if (
			!lastAssistant ||
			(lastAssistant.status !== 'error' &&
				lastAssistant.status !== 'cancelled' &&
				lastAssistant.status !== 'interrupted')
		) {
			conversation.retry = null;
			return;
		}
		const index = messages.findIndex((m) => m.id === lastAssistant.id);
		const prompt = [...messages.slice(0, index)].reverse().find((m) => m.role === 'user');
		conversation.retry = prompt ? { userText: prompt.text, assistantId: lastAssistant.id } : null;
	}

	#updateMessage(conversationId: string, id: string, patch: Partial<ChatMessage>): void {
		const conversation = this.conversations.find((item) => item.id === conversationId);
		if (!conversation) return;
		const index = conversation.messages.findIndex((message) => message.id === id);
		if (index === -1) return;
		conversation.messages[index] = {
			...conversation.messages[index],
			...patch
		};
		conversation.updatedAt = this.#nowFn();
	}

	#findMessageIn(conversationId: string, id: string): ChatMessage | undefined {
		return this.conversations
			.find((item) => item.id === conversationId)
			?.messages.find((message) => message.id === id);
	}

	#setRetry(conversationId: string, retry: ChatRetryState | null): void {
		const conversation = this.conversations.find((item) => item.id === conversationId);
		if (conversation) conversation.retry = retry;
	}

	#fingerprint(loaded: ReturnType<typeof loadHistory>): string {
		return JSON.stringify({ c: loaded.conversations, d: loaded.deletedIds });
	}

	#refreshDiskProbe(): void {
		const loaded = loadHistory(this.mode, this.#storage);
		this.#lastSyncFingerprint = this.#fingerprint(loaded);
		this.#diskSavedIds = loaded.conversations.map((c) => c.id);
		this.diskSavedCount = loaded.conversations.length;
	}

	/** Delete stored records by id without writing any in-memory text. */
	#applyStorageDeletions(ids: readonly string[]): void {
		if (ids.length === 0) {
			this.#refreshDiskProbe();
			return;
		}
		for (const id of ids) this.#localDeletedIds.add(id);
		const loaded = loadHistory(this.mode, this.#storage);
		const idSet = new SvelteSet(ids);
		const remaining = loaded.conversations.filter((c) => !idSet.has(c.id));
		this.storageError = saveHistory(this.mode, remaining, this.#storage, [
			...loaded.deletedIds,
			...this.#localDeletedIds
		]);
		this.#refreshDiskProbe();
	}

	/** Title-only update of one stored record (no message text written). */
	#updateStorageRecord(
		id: string,
		patch: Pick<StoredConversation, 'title' | 'titleCustom' | 'updatedAt'>
	): void {
		const loaded = loadHistory(this.mode, this.#storage);
		if (!loaded.conversations.some((c) => c.id === id)) return;
		const next = loaded.conversations.map((c) => (c.id === id ? { ...c, ...patch } : c));
		this.storageError = saveHistory(this.mode, next, this.#storage, [
			...loaded.deletedIds,
			...this.#localDeletedIds
		]);
		this.#refreshDiskProbe();
	}

	/**
	 * The active conversation was deleted in another tab: stop its
	 * stream, discard it locally, and show a visible conflict. Nothing
	 * is written back for it (tombstones already on disk win).
	 */
	#handleRemoteDeletion(conversationId: string, streaming: boolean): void {
		this.#generation += 1;
		this.#abortController?.abort();
		this.#abortController = null;
		this.#clearLocalTimer();
		this.conversations = this.conversations.filter((c) => c.id !== conversationId);
		this.#drafts.delete(conversationId);
		if (this.#liveConversationId === conversationId) {
			this.#serverConversationId = null;
			this.#liveConversationId = null;
		}
		this.busy = false;
		this.#pendingSync = false;
		this.storageConflict = streaming
			? 'This conversation was deleted in another tab. The in-progress reply was stopped and discarded — nothing was restored.'
			: 'This conversation was deleted in another tab and has been removed here. Nothing was restored.';
		if (!this.activeConversation) this.#activateMostRecent();
		this.#refreshDiskProbe();
		const finish = this.#localFinish;
		this.#localFinish = null;
		finish?.('cancelled');
	}

	#toStored(conversation: ChatConversation): StoredConversation {
		return {
			id: conversation.id,
			title: conversation.title,
			...(conversation.titleCustom === true ? { titleCustom: true } : {}),
			mode: this.mode,
			createdAt: conversation.createdAt,
			updatedAt: conversation.updatedAt,
			messages: conversation.messages.map((message): StoredChatMessage => {
				const truncated =
					message.truncated === true ||
					Array.from(message.text).length > CHAT_HISTORY_LIMITS.maxMessageChars;
				return {
					id: message.id,
					role: message.role,
					text: message.text,
					status: message.status === 'streaming' ? 'interrupted' : message.status,
					...(message.status === 'error' && message.errorText
						? { errorText: message.errorText }
						: {}),
					...(truncated ? { truncated: true } : {}),
					createdAt: message.createdAt
				};
			})
		};
	}

	/**
	 * Merge-before-write persist: re-reads the stored choice and
	 * envelope, honours tombstones (including a remote deletion of the
	 * active conversation mid-stream), preserves on-disk records this
	 * tab never loaded, and writes only saved-origin conversations.
	 * Private text is never written here. Silent unless choice is save.
	 */
	#persistNow(): void {
		this.#adoptStoredChoice();
		if (this.historyChoice !== 'save') return;
		const loaded = loadHistory(this.mode, this.#storage);
		const tombstoneSet = new SvelteSet([...loaded.deletedIds, ...this.#localDeletedIds]);
		const active = this.activeConversation;
		if (active && active.origin !== 'private' && loaded.deletedIds.includes(active.id)) {
			this.#handleRemoteDeletion(active.id, this.busy);
			return;
		}
		this.#lastPersistAt = this.#nowFn();
		const storedById = new SvelteMap(loaded.conversations.map((c) => [c.id, c] as const));
		const merged: StoredConversation[] = [];
		const mergedIds = new SvelteSet<string>();
		const nextConversations: ChatConversation[] = [];
		for (const conversation of this.conversations) {
			if (conversation.origin === 'private') {
				nextConversations.push(conversation);
				continue;
			}
			if (tombstoneSet.has(conversation.id)) continue; // deleted: drop
			const storedVersion = storedById.get(conversation.id);
			if (
				storedVersion &&
				storedVersion.updatedAt > conversation.updatedAt &&
				conversation.id !== this.activeId
			) {
				merged.push(storedVersion);
				mergedIds.add(storedVersion.id);
				nextConversations.push(this.#asChatConversation(storedVersion));
			} else {
				const memStored = this.#toStored(conversation);
				merged.push(
					storedVersion && storedVersion.updatedAt > conversation.updatedAt
						? storedVersion
						: memStored
				);
				mergedIds.add(conversation.id);
				nextConversations.push(conversation);
			}
		}
		for (const storedVersion of loaded.conversations) {
			if (tombstoneSet.has(storedVersion.id) || mergedIds.has(storedVersion.id)) continue;
			merged.push(storedVersion);
			nextConversations.push(this.#asChatConversation(storedVersion));
		}
		this.conversations = nextConversations;
		if (!this.activeConversation) this.#activateMostRecent();
		this.storageError = saveHistory(this.mode, merged, this.#storage, [...tombstoneSet]);
		this.#refreshDiskProbe();
	}

	/** During-stream persist, throttled so deltas do not rewrite storage constantly. */
	#persistSoon(): void {
		if (this.historyChoice !== 'save') return;
		const now = this.#nowFn();
		if (now - this.#lastPersistAt < PERSIST_THROTTLE_MS) return;
		this.#persistNow();
	}

	#clearLocalTimer(): void {
		if (this.#localTimer !== null) {
			clearInterval(this.#localTimer);
			this.#localTimer = null;
		}
	}

	async #runServerTurn(
		text: string,
		assistantId: string,
		generation: number
	): Promise<ChatTurnOutcome> {
		const conversationIdAtStart = this.activeId ?? '';
		const turnId = this.#turnIdFn();
		const controller = new AbortController();
		this.#abortController = controller;
		const live = () => generation === this.#generation;

		try {
			await streamChatTurn({
				text,
				conversationId: this.#serverConversationId,
				turnId,
				signal: controller.signal,
				fetchFn: this.#fetchFn,
				onConversation: (id) => {
					if (live()) this.#serverConversationId = id;
				},
				onDelta: (delta) => {
					if (!live()) return;
					const current = this.#findMessageIn(conversationIdAtStart, assistantId);
					if (current) {
						this.#updateMessage(conversationIdAtStart, assistantId, {
							text: current.text + delta
						});
						this.#persistSoon();
					}
				}
			});
			if (live()) {
				this.#updateMessage(conversationIdAtStart, assistantId, { status: 'done' });
				this.#setRetry(conversationIdAtStart, null);
				this.#persistNow();
			}
			return 'ok';
		} catch (error) {
			if (!live()) return 'cancelled';
			if (isAbortError(error)) {
				this.#updateMessage(conversationIdAtStart, assistantId, { status: 'cancelled' });
				this.#setRetry(conversationIdAtStart, { userText: text, assistantId });
				this.#persistNow();
				return 'cancelled';
			}
			if (error instanceof ChatApiError && error.inStream) {
				this.#updateMessage(conversationIdAtStart, assistantId, {
					status: 'error',
					errorText: error.message
				});
				this.#setRetry(conversationIdAtStart, { userText: text, assistantId });
				this.#persistNow();
				return 'error';
			}
			if (error instanceof ChatApiError) {
				// Rejected before streaming: drop the placeholder reply and
				// show the server's message as a banner on its own
				// conversation. The user message stays; retry reuses it.
				const conversation = this.conversations.find((item) => item.id === conversationIdAtStart);
				if (conversation) {
					conversation.messages = conversation.messages.filter(
						(message) => message.id !== assistantId
					);
					conversation.bannerError = error.message;
				}
				this.#setRetry(conversationIdAtStart, { userText: text, assistantId: null });
				this.#persistNow();
				return 'error';
			}
			this.#updateMessage(conversationIdAtStart, assistantId, {
				status: 'error',
				errorText: 'Something went wrong. Please try again.'
			});
			this.#setRetry(conversationIdAtStart, { userText: text, assistantId });
			this.#persistNow();
			return 'error';
		} finally {
			if (this.#abortController === controller) this.#abortController = null;
		}
	}

	#runLocalTurn(text: string, assistantId: string, generation: number): Promise<ChatTurnOutcome> {
		const conversationIdAtStart = this.activeId ?? '';
		let answer: LocalAnswer;
		try {
			answer = this.#buildLocalAnswerFn(text);
		} catch {
			// Never echo the prompt or the underlying failure.
			if (generation === this.#generation) {
				this.#updateMessage(conversationIdAtStart, assistantId, {
					status: 'error',
					errorText:
						'This answer could not be prepared locally. Nothing was sent anywhere — try again.'
				});
				this.#setRetry(conversationIdAtStart, { userText: text, assistantId });
				this.#persistNow();
			}
			return Promise.resolve('error');
		}
		const chunks = chunkWords(answer.body, this.#localWordsPerTick);
		if (chunks.length === 0) {
			if (generation === this.#generation) {
				this.#updateMessage(conversationIdAtStart, assistantId, {
					text: localAnswerText(answer),
					status: 'done'
				});
				this.#setRetry(conversationIdAtStart, null);
				this.#persistNow();
			}
			return Promise.resolve('ok');
		}
		return new Promise<ChatTurnOutcome>((resolve) => {
			this.#localFinish = resolve;
			let index = 0;
			this.#localTimer = setInterval(() => {
				if (generation !== this.#generation) {
					this.#clearLocalTimer();
					this.#localFinish = null;
					resolve('cancelled');
					return;
				}
				const current = this.#findMessageIn(conversationIdAtStart, assistantId);
				if (!current || current.status !== 'streaming') {
					this.#clearLocalTimer();
					this.#localFinish = null;
					resolve('cancelled');
					return;
				}
				this.#updateMessage(conversationIdAtStart, assistantId, {
					text: current.text + (chunks[index] ?? '')
				});
				index += 1;
				this.#persistSoon();
				if (generation !== this.#generation) return; // remotely deleted
				if (index >= chunks.length) {
					this.#clearLocalTimer();
					this.#localFinish = null;
					this.#updateMessage(conversationIdAtStart, assistantId, {
						text: localAnswerText(answer),
						status: 'done'
					});
					this.#setRetry(conversationIdAtStart, null);
					this.#persistNow();
					resolve('ok');
				}
			}, this.#localIntervalMs);
		});
	}
}
