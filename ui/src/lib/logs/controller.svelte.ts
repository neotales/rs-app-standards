import {
	LogsApiError,
	fetchLogStatus,
	mintLogSession,
	setLogCaptureLevel,
	streamLogEvents,
	type CaptureLevel,
	type LogRecord,
	type LogStreamEvent
} from './client.js';

/** One rendered line in the dock: a log record or an explicit gap. */
export type LogViewEntry =
	| { type: 'log'; id: string; record: LogRecord }
	| { type: 'gap'; id: string; from: number; to: number; reason: string };

export type LogsStatus = 'idle' | 'connecting' | 'live' | 'paused' | 'disabled' | 'error';

interface LogsControllerOptions {
	fetchFn?: typeof fetch;
	/** Injectable reconnect wait (tests resolve immediately). */
	sleepFn?: (ms: number) => Promise<void>;
}

/** Client-side history cap, mirroring the server ring size. */
export const MAX_VIEW_ENTRIES = 512;

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Log dock state: session, stream connection with reconnect/backoff,
 * capped view entries, and the server capture level.
 *
 * The capture level lives here only as a mirror of server truth (from
 * status/hello/apply responses); the viewer filter is component-local
 * display state and never reaches this controller.
 *
 * Stream ownership is shared: consumers (the `/logs` page, the global
 * diagnostics dock) call {@link acquire} when they appear and
 * {@link release} when they go away. Exactly one connection runs while
 * at least one consumer remains, whichever mounted first; entries and
 * the resume cursor survive every release. The user's own pause/resume
 * is separate lifecycle state ({@link pause}/{@link resume}): acquiring
 * never overrides a user pause, and releasing the last consumer stops
 * the connection without clearing it.
 */
export class LogsController {
	entries = $state<LogViewEntry[]>([]);
	status = $state<LogsStatus>('idle');
	errorMessage = $state<string | null>(null);
	captureLevel = $state<CaptureLevel>('info');
	bootId = $state<string | null>(null);

	#fetchFn?: typeof fetch;
	#sleepFn: (ms: number) => Promise<void>;
	#lastSeq = 0;
	#generation = 0;
	#abortController: AbortController | null = null;
	#sessionReady = false;
	#bootReset = false;
	#running = false;
	#consumers = 0;
	#userPaused = false;

	constructor(options: LogsControllerOptions = {}) {
		this.#fetchFn = options.fetchFn;
		this.#sleepFn = options.sleepFn ?? defaultSleep;
	}

	/** Last log sequence seen (the resume point); 0 before any record. */
	get lastSeq(): number {
		return this.#lastSeq;
	}

	/** Live stream consumers (route page and/or dock) holding the connection open. */
	get consumerCount(): number {
		return this.#consumers;
	}

	/** Whether the user paused the stream (independent of consumer lifecycle). */
	get userPaused(): boolean {
		return this.#userPaused;
	}

	/**
	 * Registers one consumer and starts the shared connection unless the
	 * user has paused it. Consumers must pair every acquire with exactly
	 * one {@link release}.
	 */
	acquire(): void {
		this.#consumers += 1;
		if (!this.#userPaused) void this.open();
	}

	/**
	 * Drops one consumer. The connection stops only when the last
	 * consumer leaves; a user pause survives for the next consumer.
	 */
	release(): void {
		if (this.#consumers > 0) this.#consumers -= 1;
		if (this.#consumers === 0) this.#stopForLifecycle();
	}

	/** Stops the connection loop without touching ownership or user pause. */
	#stopConnection(): void {
		this.#generation += 1;
		this.#abortController?.abort();
		this.#abortController = null;
		this.#running = false;
	}

	/** Lifecycle stop at zero consumers: idle, or paused when the user paused. */
	#stopForLifecycle(): void {
		this.#stopConnection();
		if (this.status !== 'disabled' && this.status !== 'error') {
			this.status = this.#userPaused ? 'paused' : 'idle';
		}
	}

	#fetch(): typeof fetch {
		return this.#fetchFn ?? fetch;
	}

	#push(entry: LogViewEntry): void {
		this.entries = [...this.entries, entry];
		if (this.entries.length > MAX_VIEW_ENTRIES) {
			this.entries = this.entries.slice(this.entries.length - MAX_VIEW_ENTRIES);
		}
	}

	#handleEvent(event: LogStreamEvent): void {
		if (event.kind === 'hello') {
			if (this.bootId !== null && event.bootId !== '' && event.bootId !== this.bootId) {
				// Server restarted: sequence numbers reset. Drop the view and
				// reconnect from the new boot's beginning.
				this.entries = [];
				this.#lastSeq = 0;
				this.#bootReset = true;
				this.#abortController?.abort();
			}
			this.bootId = event.bootId === '' ? this.bootId : event.bootId;
			this.captureLevel = event.captureLevel;
			this.status = 'live';
			this.errorMessage = null;
			return;
		}
		if (event.kind === 'gap') {
			this.#push({
				type: 'gap',
				id: `gap-${event.from}-${event.to}-${this.entries.length}`,
				from: event.from,
				to: event.to,
				reason: event.reason
			});
			return;
		}
		const { record } = event;
		if (record.seq <= this.#lastSeq) return;
		this.#lastSeq = record.seq;
		this.#push({ type: 'log', id: `log-${record.seq}`, record });
	}

	/**
	 * Opens (or resumes) the connection: mints a session if needed, reads
	 * status, then streams with reconnect/backoff until paused/closed or
	 * the server reports observability disabled. Safe to call repeatedly;
	 * overlapping calls share one loop. A user pause always wins: while
	 * paused this resolves immediately and starts nothing.
	 */
	async open(): Promise<void> {
		if (this.#running || this.status === 'disabled' || this.#userPaused) return;
		const generation = ++this.#generation;
		this.#running = true;
		this.status = 'connecting';
		const live = () => generation === this.#generation;

		let attempt = 0;
		let sessionRetried = false;
		try {
			while (live()) {
				try {
					if (!this.#sessionReady) {
						await mintLogSession(this.#fetch());
						if (!live()) return;
						this.#sessionReady = true;
						await this.refreshStatus();
						if (!live()) return;
					}
					this.status = this.status === 'live' ? 'live' : 'connecting';
					let sawEvent = false;
					const controller = new AbortController();
					this.#abortController = controller;
					await streamLogEvents({
						after: this.#lastSeq,
						signal: controller.signal,
						fetchFn: this.#fetch(),
						onEvent: (event) => {
							if (!live()) return;
							sawEvent = true;
							attempt = 0;
							sessionRetried = false;
							this.#handleEvent(event);
						}
					});
					if (!live()) return;
					if (this.#bootReset) {
						this.#bootReset = false;
						continue;
					}
					// Server closed the stream (e.g. restart): reconnect below.
					void sawEvent;
				} catch (error) {
					if (!live()) return;
					if (this.#bootReset) {
						this.#bootReset = false;
						continue;
					}
					if (error instanceof LogsApiError && error.code === 'obs_disabled') {
						this.status = 'disabled';
						this.errorMessage = error.message;
						return;
					}
					if (
						error instanceof LogsApiError &&
						error.code === 'observability_forbidden' &&
						!sessionRetried
					) {
						// Session expired server-side: mint a fresh one and retry.
						this.#sessionReady = false;
						sessionRetried = true;
						continue;
					}
					if (error instanceof LogsApiError) {
						if (error.status === 404) {
							// No backend at this origin (JSON envelope or not):
							// terminal. Retrying a missing server forever is
							// the exact "no logging" loop this guards against.
							this.status = 'error';
							this.errorMessage = error.message;
							return;
						}
						this.errorMessage = error.message;
						const wait = error.retryAfterMs ?? backoffDelay(attempt);
						attempt += 1;
						await this.#sleepFn(wait);
						continue;
					}
					// AbortError from pause()/close() (generation moved) is
					// handled by live() above; anything else is transient.
					if (controllerAborted(this.#abortController)) return;
					this.status = 'connecting';
					await this.#sleepFn(backoffDelay(attempt));
					attempt += 1;
					continue;
				}
				// Clean stream end while still open: brief wait, then reconnect.
				await this.#sleepFn(backoffDelay(attempt));
				attempt += 1;
			}
		} finally {
			if (live()) {
				this.#running = false;
				this.#abortController = null;
			}
		}
	}

	/**
	 * User pause: stops streaming until {@link resume}, across consumer
	 * changes and tab switches (entries and the resume point are kept).
	 */
	pause(): void {
		this.#userPaused = true;
		this.#stopConnection();
		if (this.status !== 'disabled') this.status = 'paused';
	}

	/**
	 * User resume: clears the pause and restarts streaming, replaying
	 * anything missed via `after`. Only mounted log views call this, and
	 * they always hold a consumer (or the legacy direct-open hold).
	 */
	resume(): void {
		this.#userPaused = false;
		if (this.status === 'disabled') return;
		this.status = 'connecting';
		void this.open();
	}

	/**
	 * Legacy full stop: drops every consumer and the user pause, then
	 * stops the connection. Prefer acquire/release pairs in new code.
	 */
	close(): void {
		this.#consumers = 0;
		this.#userPaused = false;
		this.#stopConnection();
		if (this.status === 'paused') this.status = 'idle';
	}

	/** Clears the view only — server history and the resume point stay. */
	clearView(): void {
		this.entries = [];
	}

	/**
	 * Applies a new server capture level. Returns true on success; on
	 * failure the message is surfaced and the previous level stands.
	 */
	async applyCaptureLevel(level: CaptureLevel): Promise<boolean> {
		try {
			if (!this.#sessionReady) {
				await mintLogSession(this.#fetch());
				this.#sessionReady = true;
			}
			this.captureLevel = await setLogCaptureLevel(level, this.#fetch());
			this.errorMessage = null;
			return true;
		} catch (error) {
			if (error instanceof LogsApiError) {
				this.errorMessage = error.message;
				if (error.code === 'obs_disabled') this.status = 'disabled';
			} else {
				this.errorMessage = 'Could not change the capture level. Please try again.';
			}
			return false;
		}
	}

	/** Refreshes capture level/boot id from status (session required). */
	async refreshStatus(): Promise<void> {
		try {
			if (!this.#sessionReady) {
				await mintLogSession(this.#fetch());
				this.#sessionReady = true;
			}
			const status = await fetchLogStatus(this.#fetch());
			if (status.bootId !== '') this.bootId = status.bootId;
			this.captureLevel = status.captureLevel;
		} catch (error) {
			if (error instanceof LogsApiError && error.code === 'obs_disabled') {
				this.status = 'disabled';
				this.errorMessage = error.message;
			}
		}
	}
}

function controllerAborted(controller: AbortController | null): boolean {
	return controller?.signal.aborted ?? false;
}

function backoffDelay(attempt: number): number {
	const exponential = Math.min(500 * 2 ** attempt, 5_000);
	return exponential + Math.floor(Math.random() * 250);
}
