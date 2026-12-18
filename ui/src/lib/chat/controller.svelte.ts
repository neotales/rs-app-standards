import { ChatApiError, isAbortError, newTurnId, streamChatTurn } from './client.js';

/** One message in the transcript. */
export interface ChatMessage {
	id: string;
	role: 'user' | 'assistant';
	text: string;
	status: 'streaming' | 'done' | 'error' | 'cancelled';
	/** Generic server message shown under a failed assistant turn. */
	errorText?: string;
}

/** Stable turn outcome codes reported to the optional finish hook. */
export type ChatTurnOutcome = 'ok' | 'error' | 'cancelled';

interface ChatControllerOptions {
	fetchFn?: typeof fetch;
	turnIdFn?: () => string;
	/**
	 * Optional hook called once per settled turn with the stable
	 * outcome code only (never the prompt, reply, or turn id) so the
	 * shell can record closed-vocabulary local activity.
	 */
	onTurnFinished?: (outcome: ChatTurnOutcome) => void;
}

/**
 * Chat pane state: transcript, busy flag, and pane-level error.
 *
 * Lives in the page (not the pane component) so closing and reopening the
 * pane keeps the conversation, and closing it never disturbs the editor.
 * One turn at a time; `stop()` aborts through AbortController and the
 * cancelled attempt is left as-is — sending again uses a fresh turn id.
 * There are no retries anywhere in here.
 */
export class ChatController {
	messages = $state<ChatMessage[]>([]);
	busy = $state(false);
	/** Pre-stream failure (rejected before any reply began), shown as a banner. */
	errorMessage = $state<string | null>(null);

	#conversationId: string | null = null;
	#abortController: AbortController | null = null;
	#generation = 0;
	#fetchFn?: typeof fetch;
	#turnIdFn: () => string;
	#onTurnFinished?: (outcome: ChatTurnOutcome) => void;

	constructor(options: ChatControllerOptions = {}) {
		this.#fetchFn = options.fetchFn;
		this.#turnIdFn = options.turnIdFn ?? newTurnId;
		this.#onTurnFinished = options.onTurnFinished;
	}

	/** True once a conversation exists (any message sent). */
	get hasConversation(): boolean {
		return this.messages.length > 0;
	}

	#update(id: string, patch: Partial<ChatMessage>): void {
		const index = this.messages.findIndex((message) => message.id === id);
		if (index === -1) return;
		this.messages[index] = { ...this.messages[index], ...patch };
	}

	/**
	 * Send one user message and stream the assistant reply into the
	 * transcript. Resolves when the turn settles (done, error, or stopped).
	 * Returns false without sending when busy or the text is empty.
	 */
	async send(rawText: string): Promise<boolean> {
		const text = rawText.trim();
		if (text === '' || this.busy) return false;

		const generation = this.#generation;
		const turnId = this.#turnIdFn();
		const assistantId = `assistant-${turnId}`;
		this.errorMessage = null;
		this.messages = [
			...this.messages,
			{ id: `user-${turnId}`, role: 'user', text, status: 'done' },
			{ id: assistantId, role: 'assistant', text: '', status: 'streaming' }
		];
		this.busy = true;

		const controller = new AbortController();
		this.#abortController = controller;
		const live = () => generation === this.#generation;

		let outcome: ChatTurnOutcome = 'ok';
		try {
			await streamChatTurn({
				text,
				conversationId: this.#conversationId,
				turnId,
				signal: controller.signal,
				fetchFn: this.#fetchFn,
				onConversation: (id) => {
					if (live()) this.#conversationId = id;
				},
				onDelta: (delta) => {
					if (!live()) return;
					const current = this.messages.find((message) => message.id === assistantId);
					if (current) this.#update(assistantId, { text: current.text + delta });
				}
			});
			if (live()) this.#update(assistantId, { status: 'done' });
		} catch (error) {
			if (live()) {
				if (isAbortError(error)) {
					outcome = 'cancelled';
					this.#update(assistantId, { status: 'cancelled' });
				} else if (error instanceof ChatApiError && error.inStream) {
					outcome = 'error';
					this.#update(assistantId, { status: 'error', errorText: error.message });
				} else if (error instanceof ChatApiError) {
					outcome = 'error';
					// Rejected before streaming: drop the placeholder reply and
					// show the server's message as a pane-level banner.
					this.messages = this.messages.filter((message) => message.id !== assistantId);
					this.errorMessage = error.message;
				} else {
					outcome = 'error';
					this.#update(assistantId, {
						status: 'error',
						errorText: 'Something went wrong. Please try again.'
					});
				}
				this.#onTurnFinished?.(outcome);
			}
		} finally {
			if (live()) {
				this.busy = false;
				if (this.#abortController === controller) this.#abortController = null;
			}
		}
		return true;
	}

	/** Abort the in-flight turn, if any. The partial reply stays, marked stopped. */
	stop(): void {
		this.#abortController?.abort();
	}

	/** Start over: abort any in-flight turn and forget the conversation. */
	newChat(): void {
		this.#generation += 1;
		this.stop();
		this.#abortController = null;
		this.#conversationId = null;
		this.messages = [];
		this.errorMessage = null;
		this.busy = false;
	}
}
