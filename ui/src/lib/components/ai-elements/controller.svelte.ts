/**
 * Streaming state for the AI elements sample page.
 *
 * Answers are prepared locally by {@link buildLocalAnswer} and then
 * revealed incrementally, a few words per timer tick, so Stop, editing,
 * and regeneration behave like a real chat surface. One answer streams
 * at a time: a second send while one is in flight is refused, never
 * queued. History is bounded (oldest turns drop off the front), timers
 * are always cleared on stop/finish/clear/dispose, and no prompt or
 * answer is persisted anywhere.
 */
import {
	buildLocalAnswer,
	MAX_PROMPT_CHARS,
	type CodeExcerpt,
	type LocalAnswer,
	type SourceRef
} from '#lib/components/ai-elements/engine.js';

/** Lifecycle of one assistant message. */
export type AiMessageStatus = 'streaming' | 'done' | 'stopped' | 'error';

/** One transcript entry. Assistant entries carry their answer parts once done. */
export interface AiMessage {
	id: string;
	role: 'user' | 'assistant';
	/** User text, or the (possibly partial) assistant answer text. */
	text: string;
	status: AiMessageStatus;
	/** The prompt this assistant answer belongs to (regenerate/retry). */
	prompt?: string;
	/** Cited bundled lines; set when the answer completes. */
	sources?: SourceRef[];
	/** Exact code excerpt; set when the answer completes. */
	code?: CodeExcerpt | null;
	/** Suggested next questions; set when the answer completes. */
	followUps?: string[];
	/** True when the local search found nothing (shown without sources). */
	noResults?: boolean;
	/** Safe, generic failure text for `error` messages; never echoes the prompt. */
	errorText?: string;
}

/** Tunables for the local streamer (tests inject fast values and builders). */
export interface AiElementsControllerOptions {
	/** Answer builder; defaults to the bundled-file engine. */
	buildAnswer?: (prompt: string) => LocalAnswer;
	/** Milliseconds between revealed chunks. */
	intervalMs?: number;
	/** Words revealed per tick. */
	wordsPerTick?: number;
	/** Maximum transcript entries kept; oldest pairs drop off the front. */
	maxMessages?: number;
}

/** Default ticks: a readable reveal that finishes a short answer in ~2s. */
const DEFAULT_INTERVAL_MS = 55;
const DEFAULT_WORDS_PER_TICK = 4;
/** 20 turns fit comfortably; older pairs are dropped from the front. */
const DEFAULT_MAX_MESSAGES = 40;

let nextId = 0;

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

/** Conversation state for the AI elements page. */
export class AiElementsController {
	/** Transcript entries, oldest first. */
	messages = $state<AiMessage[]>([]);
	/** True while an assistant answer is streaming. */
	busy = $derived(
		this.messages.some((message) => message.role === 'assistant' && message.status === 'streaming')
	);

	#buildAnswer: (prompt: string) => LocalAnswer;
	#intervalMs: number;
	#wordsPerTick: number;
	#maxMessages: number;
	#timer: ReturnType<typeof setInterval> | null = null;
	#streamingId: string | null = null;

	constructor(options: AiElementsControllerOptions = {}) {
		this.#buildAnswer = options.buildAnswer ?? ((prompt) => buildLocalAnswer(prompt));
		this.#intervalMs = options.intervalMs ?? DEFAULT_INTERVAL_MS;
		this.#wordsPerTick = Math.max(1, options.wordsPerTick ?? DEFAULT_WORDS_PER_TICK);
		this.#maxMessages = Math.max(2, options.maxMessages ?? DEFAULT_MAX_MESSAGES);
	}

	/**
	 * Ask a question. Returns false (and sends nothing) while another
	 * answer is streaming, or when the prompt is blank. The user turn
	 * and an empty assistant turn are appended, then the local answer
	 * streams into the assistant turn.
	 */
	send(prompt: string): boolean {
		const text = prompt.trim().slice(0, MAX_PROMPT_CHARS);
		if (text === '' || this.busy) return false;
		this.messages.push({ id: `ai-${(nextId += 1)}`, role: 'user', text, status: 'done' });
		const assistant: AiMessage = {
			id: `ai-${(nextId += 1)}`,
			role: 'assistant',
			text: '',
			status: 'streaming',
			prompt: text
		};
		this.messages.push(assistant);
		this.#trimHistory();
		this.#streamInto(assistant.id, text);
		return true;
	}

	/**
	 * Stop the in-flight answer, keeping whatever text was revealed.
	 * The stopped message can be regenerated from its original prompt.
	 */
	stop(): void {
		this.#clearTimer();
		if (this.#streamingId === null) return;
		const message = this.messages.find((entry) => entry.id === this.#streamingId);
		this.#streamingId = null;
		if (message) message.status = 'stopped';
	}

	/**
	 * Re-run the prompt behind a finished assistant message, streaming
	 * the new answer into the same message. Refused while streaming.
	 */
	regenerate(messageId: string): boolean {
		if (this.busy) return false;
		const message = this.messages.find((entry) => entry.id === messageId);
		if (!message || message.role !== 'assistant' || message.prompt === undefined) return false;
		message.text = '';
		message.status = 'streaming';
		message.sources = undefined;
		message.code = undefined;
		message.followUps = undefined;
		message.noResults = undefined;
		message.errorText = undefined;
		this.#streamInto(message.id, message.prompt);
		return true;
	}

	/** Remove the whole transcript and cancel any in-flight answer. */
	clear(): void {
		this.stop();
		this.messages = [];
	}

	/** Release the streaming timer. Call when the page unmounts. */
	dispose(): void {
		this.#clearTimer();
		this.#streamingId = null;
	}

	#trimHistory(): void {
		while (this.messages.length > this.#maxMessages) {
			// Drop the oldest user+assistant pair from the front; the
			// streaming turn at the end is never touched.
			this.messages.splice(0, 2);
		}
	}

	#clearTimer(): void {
		if (this.#timer !== null) {
			clearInterval(this.#timer);
			this.#timer = null;
		}
	}

	#streamInto(messageId: string, prompt: string): void {
		let answer: LocalAnswer;
		try {
			answer = this.#buildAnswer(prompt);
		} catch {
			// Never echo the prompt or the underlying failure: the local
			// builder's errors are internal, and the transcript only
			// needs a safe, retryable explanation.
			const message = this.messages.find((entry) => entry.id === messageId);
			if (message) {
				message.status = 'error';
				message.errorText =
					'This answer could not be prepared locally. Nothing was sent anywhere — try again.';
			}
			return;
		}
		const chunks = chunkWords(answer.body, this.#wordsPerTick);
		this.#streamingId = messageId;
		if (chunks.length === 0) {
			this.#finish(messageId, answer);
			return;
		}
		let index = 0;
		this.#timer = setInterval(() => {
			const message = this.messages.find((entry) => entry.id === messageId);
			if (!message || message.status !== 'streaming') {
				this.#clearTimer();
				this.#streamingId = null;
				return;
			}
			message.text += chunks[index] ?? '';
			index += 1;
			if (index >= chunks.length) {
				this.#clearTimer();
				this.#finish(messageId, answer);
			}
		}, this.#intervalMs);
	}

	#finish(messageId: string, answer: LocalAnswer): void {
		this.#streamingId = null;
		const message = this.messages.find((entry) => entry.id === messageId);
		if (!message) return;
		message.text = answer.body;
		message.sources = answer.sources;
		message.code = answer.code;
		message.followUps = answer.followUps;
		message.noResults = answer.kind === 'no-results';
		message.status = 'done';
	}
}
