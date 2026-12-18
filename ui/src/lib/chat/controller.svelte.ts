import { SvelteMap } from 'svelte/reactivity';
import type { BackendMode } from '#lib/capability.js';
import {
	buildLocalAnswer,
	MAX_PROMPT_CHARS,
	type LocalAnswer
} from '#lib/components/ai-elements/engine.js';
import { ChatApiError, isAbortError, newTurnId, streamChatTurn } from './client.js';
import {
	CHAT_HISTORY_LIMITS,
	clearHistory,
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
	/** Epoch milliseconds when the message was appended. */
	createdAt: number;
}

/** Which conversation list this controller is showing. */
export type ChatConversationMode = ChatHistoryMode;

/** In-memory conversation: stored shape, but messages may still stream. */
export type ChatConversation = Omit<StoredConversation, 'messages'> & { messages: ChatMessage[] };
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

interface RetryState {
	userText: string;
	/** Assistant placeholder to reuse, or null after a pre-stream rejection. */
	assistantId: string | null;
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

/**
 * Chat state for `/chat`: conversations, drafts, one in-flight turn, and
 * (only after the user's per-mode choice) bounded browser-local history.
 *
 * Lives in the persistent shell (not the pane) so closing and reopening
 * the view keeps conversations and per-conversation drafts. One turn at a
 * time; `stop()` aborts the server fetch or the local reveal timer.
 * Failures never retry on their own: {@link ChatController.retryLast} runs
 * only from an explicit user action, always with a fresh turn id.
 *
 * Engines: `server` sends one non-retried SSE turn to the same-origin
 * loopback backend (existing behaviour, unchanged). `local` answers from
 * the bundled deterministic sample engine with no network at all. The
 * route sets both via {@link ChatController.configure}; a server failure
 * is never silently answered by the local engine.
 *
 * History: separate per mode, loaded on `configure`. The server
 * conversation id and turn ids live in memory only and are never stored,
 * so a saved server transcript is not proof the provider session still
 * exists — after reload it is a restored transcript, and sending in it
 * starts a new server conversation in a new local conversation (see
 * `isRestoredTranscript`). Within one page session, switching away from
 * a conversation detaches its live server session; sending again in it
 * starts a new server session under the same local transcript.
 * Cross-tab: another tab's saved changes are picked up via
 * {@link ChatController.syncFromStorage} when idle; otherwise the last
 * writer wins on its next save.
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
	/** Pre-stream failure (rejected before any reply began), shown as a banner. */
	errorMessage = $state<string | null>(null);
	/** Per-mode persistence choice; null means the user has not chosen yet. */
	historyChoice = $state<ChatHistoryChoice | null>(null);
	/** History read/write problem to show, or null when clean. */
	storageError = $state<string | null>(null);
	/** Composer draft for the active conversation. */
	draft = $state('');

	#serverConversationId: string | null = null;
	#liveConversationId: string | null = null;
	#abortController: AbortController | null = null;
	#generation = 0;
	#configuredMode: BackendMode | null = null;
	#drafts = new SvelteMap<string, string>();
	#retry: RetryState | null = null;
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

	/** True when a failed/stopped turn can be retried by user action. */
	get canRetry(): boolean {
		return !this.busy && this.#retry !== null;
	}

	/**
	 * Point the controller at a build mode: `static` selects the local
	 * demo engine and the `local` history namespace, `server` the SSE
	 * engine and the `server` namespace. Idempotent per mode; switching
	 * mode abandons any in-flight turn and loads that mode's history
	 * (when the user chose to save it). Called by the chat route.
	 */
	configure(buildMode: BackendMode): void {
		const historyMode: ChatConversationMode = buildMode === 'static' ? 'local' : 'server';
		if (this.#configuredMode === buildMode) {
			this.mode = historyMode;
			this.engine = historyMode === 'local' ? 'local' : 'server';
			return;
		}
		this.#configuredMode = buildMode;
		this.#generation += 1;
		this.#abortController?.abort();
		this.#abortController = null;
		this.#clearLocalTimer();
		this.busy = false;
		this.mode = historyMode;
		this.engine = historyMode === 'local' ? 'local' : 'server';
		this.errorMessage = null;
		this.#retry = null;
		this.#serverConversationId = null;
		this.#liveConversationId = null;
		this.#drafts.clear();
		this.draft = '';
		this.historyChoice = loadHistoryChoice(historyMode, this.#storage);
		if (this.historyChoice === 'save') {
			const loaded = loadHistory(historyMode, this.#storage);
			this.conversations = loaded.conversations.map((conversation) => ({
				...conversation,
				restored: true
			}));
			this.storageError = loaded.error;
		} else {
			this.conversations = [];
			this.storageError = null;
		}
		const first = this.conversations[0];
		if (first) {
			this.activeId = first.id;
		} else {
			const fresh = this.#freshConversation();
			this.conversations = [fresh];
			this.activeId = fresh.id;
		}
		this.#seedRetryFromActive();
	}

	/**
	 * After loading saved history, a trailing interrupted assistant reply
	 * gets a retry state (its preceding user text) so the transcript can
	 * offer Try again — still only ever run by explicit user action.
	 */
	#seedRetryFromActive(): void {
		const messages = this.activeConversation?.messages ?? [];
		const lastAssistant = [...messages].reverse().find((m) => m.role === 'assistant');
		if (!lastAssistant || lastAssistant.status !== 'interrupted') return;
		const index = messages.findIndex((m) => m.id === lastAssistant.id);
		const prompt = [...messages.slice(0, index)].reverse().find((m) => m.role === 'user');
		if (prompt) this.#retry = { userText: prompt.text, assistantId: lastAssistant.id };
	}

	/** Update the active conversation's draft (preserved across views). */
	setDraft(text: string): void {
		this.draft = text;
		if (this.activeId !== null) this.#drafts.set(this.activeId, text);
	}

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
		this.errorMessage = null;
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
		this.#persistNow();
		return true;
	}

	/** Delete one conversation (and its draft). Refused while busy. */
	deleteConversation(id: string): boolean {
		if (this.busy) return false;
		const exists = this.conversations.some((conversation) => conversation.id === id);
		if (!exists) return false;
		this.conversations = this.conversations.filter((conversation) => conversation.id !== id);
		this.#drafts.delete(id);
		if (this.#liveConversationId === id) {
			this.#serverConversationId = null;
			this.#liveConversationId = null;
		}
		if (this.activeId === id) {
			this.#retry = null;
			this.errorMessage = null;
			const next = this.#mostRecent();
			if (next) {
				this.activeId = next.id;
				this.draft = this.#drafts.get(next.id) ?? '';
			} else {
				const fresh = this.#freshConversation();
				this.conversations = [fresh];
				this.activeId = fresh.id;
				this.draft = '';
			}
		}
		this.#persistNow();
		return true;
	}

	/**
	 * Clear every conversation in the current mode (stored history too).
	 * The other mode's history is untouched. Refused while busy.
	 */
	clearConversations(): boolean {
		if (this.busy) return false;
		this.#generation += 1;
		this.#serverConversationId = null;
		this.#liveConversationId = null;
		this.#retry = null;
		this.errorMessage = null;
		this.#drafts.clear();
		const fresh = this.#freshConversation();
		this.conversations = [fresh];
		this.activeId = fresh.id;
		this.draft = '';
		if (this.historyChoice === 'save') {
			this.storageError = clearHistory(this.mode, this.#storage);
		} else {
			this.storageError = null;
		}
		return true;
	}

	/**
	 * Record the user's before-saving choice for this mode. `save`
	 * persists the current conversations immediately; `ephemeral` stops
	 * all future writes (previously saved history stays until deleted).
	 * Returns false when the choice itself could not be stored; the
	 * in-memory choice still applies for this page session.
	 */
	setHistoryChoice(choice: ChatHistoryChoice): boolean {
		this.historyChoice = choice;
		const error = saveHistoryChoice(this.mode, choice, this.#storage);
		if (error !== null) {
			this.storageError = error;
			return false;
		}
		if (choice === 'save') {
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

	/**
	 * Re-read this mode's stored history (another tab saved changes).
	 * No-op while busy or when history is not being saved.
	 */
	syncFromStorage(): boolean {
		if (this.busy || this.historyChoice !== 'save') return false;
		const loaded = loadHistory(this.mode, this.#storage);
		if (loaded.error !== null) {
			this.storageError = loaded.error;
			return false;
		}
		const liveId = this.#liveConversationId;
		this.conversations = loaded.conversations.map((conversation) => ({
			...conversation,
			restored: conversation.id !== liveId
		}));
		if (!this.conversations.some((conversation) => conversation.id === this.activeId)) {
			const next = this.#mostRecent();
			if (next) {
				this.activeId = next.id;
				this.draft = this.#drafts.get(next.id) ?? '';
			} else {
				const fresh = this.#freshConversation();
				this.conversations = [fresh];
				this.activeId = fresh.id;
				this.draft = '';
			}
		}
		return true;
	}

	/**
	 * Send one user message and stream the assistant reply into the
	 * active conversation. Resolves when the turn settles (done, error,
	 * or stopped). Returns false without sending when busy or the text
	 * is empty. In server mode, sending in a restored transcript starts
	 * a new local conversation first (see the class doc); the saved
	 * transcript is left untouched.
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
		if (
			this.engine === 'server' &&
			conversation.messages.length > 0 &&
			conversation.id !== this.#liveConversationId &&
			conversation.restored === true
		) {
			this.#activateFresh();
			conversation = this.activeConversation;
			if (!conversation) return false;
		}

		const generation = this.#generation;
		const now = this.#nowFn();
		const firstMessage = conversation.messages.length === 0;
		const userId = `m-${this.#turnIdFn()}`;
		const assistantId = `m-${this.#turnIdFn()}`;
		conversation.messages = [
			...conversation.messages,
			{ id: userId, role: 'user', text, status: 'done', createdAt: now },
			{ id: assistantId, role: 'assistant', text: '', status: 'streaming', createdAt: now }
		];
		conversation.messages = trimMessages(conversation.messages);
		if (firstMessage && conversation.titleCustom !== true) {
			conversation.title = deriveConversationTitle(text);
		}
		conversation.updatedAt = now;
		conversation.attachedLive = true;
		conversation.restored = false;
		this.#liveConversationId = conversation.id;
		this.#retry = null;
		this.#streamingUserText = text;
		this.errorMessage = null;
		this.setDraft('');
		this.busy = true;
		this.#persistNow();

		const outcome =
			this.engine === 'local'
				? await this.#runLocalTurn(text, assistantId, generation)
				: await this.#runServerTurn(text, assistantId, generation);
		if (generation === this.#generation) {
			this.busy = false;
			if (outcome !== 'ok') this.#onTurnFinished?.(outcome);
		}
		return true;
	}

	/**
	 * Re-run the last failed or stopped turn, by explicit user action
	 * only. A pre-stream rejection reuses its user message; an in-stream
	 * failure or stop reuses its assistant placeholder. In server mode a
	 * restored transcript instead starts a new local conversation (the
	 * saved copy is never replayed into a new server session). Always a
	 * single attempt with a fresh turn id — never an automatic retry.
	 */
	retryLast(): boolean {
		if (this.busy || this.#retry === null) return false;
		const { userText, assistantId } = this.#retry;
		const conversation = this.activeConversation;
		if (!conversation) return false;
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
			if (!message || message.role !== 'assistant') return false;
		}
		this.errorMessage = null;
		this.#retry = null;
		this.#streamingUserText = userText;
		if (assistantId !== null) {
			const message = conversation.messages.find((item) => item.id === assistantId);
			if (!message) return false;
			message.text = '';
			message.status = 'streaming';
			delete message.errorText;
		} else {
			conversation.messages = [
				...conversation.messages,
				{
					id: `m-${this.#turnIdFn()}`,
					role: 'assistant',
					text: '',
					status: 'streaming',
					createdAt: this.#nowFn()
				}
			];
			conversation.updatedAt = this.#nowFn();
		}
		const reusedId =
			assistantId ?? conversation.messages[conversation.messages.length - 1]?.id ?? '';
		this.busy = true;
		this.#persistNow();
		const generation = this.#generation;
		void (async () => {
			const outcome =
				this.engine === 'local'
					? await this.#runLocalTurn(userText, reusedId, generation)
					: await this.#runServerTurn(userText, reusedId, generation);
			if (generation === this.#generation) {
				this.busy = false;
				if (outcome !== 'ok') this.#onTurnFinished?.(outcome);
			}
		})();
		return true;
	}

	/**
	 * Abort the in-flight turn, if any. The partial reply stays, marked
	 * stopped (server: `cancelled`; local reveal: `cancelled` too).
	 */
	stop(): void {
		this.#abortController?.abort();
		if (this.#localTimer !== null) {
			this.#clearLocalTimer();
			const conversation = this.activeConversation;
			const streaming = conversation?.messages.find(
				(message) => message.status === 'streaming' && message.role === 'assistant'
			);
			if (streaming) streaming.status = 'cancelled';
			this.#retry = {
				userText: this.#streamingUserText,
				assistantId: streaming?.id ?? null
			};
			this.#persistNow();
			const finish = this.#localFinish;
			this.#localFinish = null;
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
		this.errorMessage = null;
		this.#activateFresh();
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
			restored: false
		};
	}

	#activateFresh(): void {
		const fresh = this.#freshConversation();
		this.conversations = [fresh, ...this.conversations];
		this.activeId = fresh.id;
		this.#serverConversationId = null;
		this.#liveConversationId = null;
		this.#retry = null;
		this.errorMessage = null;
		this.draft = '';
		this.#drafts.set(fresh.id, '');
	}

	#mostRecent(): ChatConversation | undefined {
		return [...this.conversations].sort((a, b) => b.updatedAt - a.updatedAt)[0];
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

	#findMessage(id: string): ChatMessage | undefined {
		return this.activeConversation?.messages.find((message) => message.id === id);
	}

	/** Persist now when the user chose to save; silent otherwise. */
	#persistNow(): void {
		if (this.historyChoice !== 'save') return;
		this.#lastPersistAt = this.#nowFn();
		const stored: StoredConversation[] = this.conversations.map((conversation) => ({
			id: conversation.id,
			title: conversation.title,
			...(conversation.titleCustom === true ? { titleCustom: true } : {}),
			mode: this.mode,
			createdAt: conversation.createdAt,
			updatedAt: conversation.updatedAt,
			messages: conversation.messages.map((message): StoredChatMessage => ({
				id: message.id,
				role: message.role,
				text: message.text,
				status: message.status === 'streaming' ? 'interrupted' : message.status,
				...(message.status === 'error' && message.errorText
					? { errorText: message.errorText }
					: {}),
				createdAt: message.createdAt
			}))
		}));
		this.storageError = saveHistory(this.mode, stored, this.#storage);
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
					const current = this.#findMessage(assistantId);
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
				this.#retry = null;
				this.#persistNow();
			}
			return 'ok';
		} catch (error) {
			if (!live()) return 'cancelled';
			if (isAbortError(error)) {
				this.#updateMessage(conversationIdAtStart, assistantId, { status: 'cancelled' });
				this.#retry = { userText: text, assistantId };
				this.#persistNow();
				return 'cancelled';
			}
			if (error instanceof ChatApiError && error.inStream) {
				this.#updateMessage(conversationIdAtStart, assistantId, {
					status: 'error',
					errorText: error.message
				});
				this.#retry = { userText: text, assistantId };
				this.#persistNow();
				return 'error';
			}
			if (error instanceof ChatApiError) {
				// Rejected before streaming: drop the placeholder reply and
				// show the server's message as a pane-level banner. The
				// user message stays; retry reuses it (no duplicate).
				const conversation = this.conversations.find((item) => item.id === conversationIdAtStart);
				if (conversation) {
					conversation.messages = conversation.messages.filter(
						(message) => message.id !== assistantId
					);
				}
				this.errorMessage = error.message;
				this.#retry = { userText: text, assistantId: null };
				this.#persistNow();
				return 'error';
			}
			this.#updateMessage(conversationIdAtStart, assistantId, {
				status: 'error',
				errorText: 'Something went wrong. Please try again.'
			});
			this.#retry = { userText: text, assistantId };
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
				this.#retry = { userText: text, assistantId };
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
				this.#retry = null;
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
				const current = this.#findMessage(assistantId);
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
				if (index >= chunks.length) {
					this.#clearLocalTimer();
					this.#localFinish = null;
					this.#updateMessage(conversationIdAtStart, assistantId, {
						text: localAnswerText(answer),
						status: 'done'
					});
					this.#retry = null;
					this.#persistNow();
					resolve('ok');
				}
			}, this.#localIntervalMs);
		});
	}
}
