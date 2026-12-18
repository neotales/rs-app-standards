import { LogsApiError, mintLogSession } from '#lib/logs/client.js';
import {
	DiagnosticsApiError,
	fetchErrors,
	fetchTraceDetail,
	fetchTraces,
	type ErrorsPayload,
	type TraceDetail,
	type TracesPayload
} from './client.js';

export type DiagnosticsStatus = 'idle' | 'loading' | 'ready' | 'disabled' | 'error';

interface DiagnosticsControllerOptions {
	fetchFn?: typeof fetch;
}

/**
 * Traces/errors view state: the newest-trace list, the selected trace's
 * detail, and the newest-error list, each with its own load lifecycle.
 * The session is minted lazily (and re-minted once after an expiry
 * refusal, mirroring the metrics controller). Both `obs_disabled` and
 * `metrics_disabled` land in the one `disabled` state with the server's
 * own message — traces and errors ride the same opt-in store as metrics.
 * Closing the view keeps the last reads; reopening shows them until the
 * next refresh.
 */
export class DiagnosticsController {
	tracesStatus = $state<DiagnosticsStatus>('idle');
	traces = $state<TracesPayload | null>(null);
	tracesError = $state<string | null>(null);
	errorsStatus = $state<DiagnosticsStatus>('idle');
	errors = $state<ErrorsPayload | null>(null);
	errorsError = $state<string | null>(null);
	detailStatus = $state<DiagnosticsStatus>('idle');
	detail = $state<TraceDetail | null>(null);
	detailError = $state<string | null>(null);
	selectedTraceId = $state<string | null>(null);

	#fetchFn?: typeof fetch;
	#sessionReady = false;
	#tracesInFlight: Promise<void> | null = null;
	#errorsInFlight: Promise<void> | null = null;

	constructor(options: DiagnosticsControllerOptions = {}) {
		this.#fetchFn = options.fetchFn;
	}

	#fetch(): typeof fetch {
		return this.#fetchFn ?? fetch;
	}

	#errorCode(error: unknown): string | null {
		return error instanceof DiagnosticsApiError || error instanceof LogsApiError
			? error.code
			: null;
	}

	#errorText(error: unknown, fallback: string): string {
		return error instanceof DiagnosticsApiError || error instanceof LogsApiError
			? error.message
			: fallback;
	}

	/**
	 * Runs one diagnostics read under the shared session, re-minting once
	 * after an `observability_forbidden` refusal (session expired
	 * server-side). Disabled codes propagate to the caller to map onto its
	 * section state.
	 */
	async #load<T>(run: () => Promise<T>): Promise<T> {
		let retried = false;
		for (;;) {
			try {
				if (!this.#sessionReady) {
					await mintLogSession(this.#fetch());
					this.#sessionReady = true;
				}
				return await run();
			} catch (error) {
				if (this.#errorCode(error) === 'observability_forbidden' && !retried) {
					this.#sessionReady = false;
					retried = true;
					continue;
				}
				throw error;
			}
		}
	}

	#isDisabled(error: unknown): boolean {
		const code = this.#errorCode(error);
		return code === 'obs_disabled' || code === 'metrics_disabled';
	}

	/** Loads (or reloads) the newest traces. Overlapping calls share one request. */
	refreshTraces(): Promise<void> {
		if (this.#tracesInFlight !== null) return this.#tracesInFlight;
		this.#tracesInFlight = this.#refreshTraces().finally(() => {
			this.#tracesInFlight = null;
		});
		return this.#tracesInFlight;
	}

	async #refreshTraces(): Promise<void> {
		if (this.traces === null) this.tracesStatus = 'loading';
		try {
			this.traces = await this.#load(() => fetchTraces(50, this.#fetch()));
			this.tracesStatus = 'ready';
			this.tracesError = null;
		} catch (error) {
			if (this.#isDisabled(error)) {
				this.tracesStatus = 'disabled';
				this.tracesError =
					this.#errorText(error, 'Traces are not enabled on this server.') ??
					'Traces are not enabled on this server.';
				return;
			}
			this.tracesStatus = this.traces === null ? 'error' : 'ready';
			this.tracesError = this.#errorText(error, 'Could not load traces. Please try again.');
		}
	}

	/** Loads (or reloads) the newest recorded errors. */
	refreshErrors(): Promise<void> {
		if (this.#errorsInFlight !== null) return this.#errorsInFlight;
		this.#errorsInFlight = this.#refreshErrors().finally(() => {
			this.#errorsInFlight = null;
		});
		return this.#errorsInFlight;
	}

	async #refreshErrors(): Promise<void> {
		if (this.errors === null) this.errorsStatus = 'loading';
		try {
			this.errors = await this.#load(() => fetchErrors(50, this.#fetch()));
			this.errorsStatus = 'ready';
			this.errorsError = null;
		} catch (error) {
			if (this.#isDisabled(error)) {
				this.errorsStatus = 'disabled';
				this.errorsError =
					this.#errorText(error, 'Errors are not enabled on this server.') ??
					'Errors are not enabled on this server.';
				return;
			}
			this.errorsStatus = this.errors === null ? 'error' : 'ready';
			this.errorsError = this.#errorText(error, 'Could not load errors. Please try again.');
		}
	}

	/**
	 * Selects a trace and loads its detail (spans, baggage, linked errors).
	 * Overlapping opens are resolved last-selection-wins: a stale read
	 * discards its result when a newer selection has superseded it.
	 */
	openTrace(traceId: string): Promise<void> {
		this.selectedTraceId = traceId;
		return this.#loadDetail(traceId);
	}

	async #loadDetail(traceId: string): Promise<void> {
		this.detailStatus = 'loading';
		this.detail = null;
		this.detailError = null;
		try {
			const detail = await this.#load(() => fetchTraceDetail(traceId, this.#fetch()));
			// A newer selection may have superseded this read in flight.
			if (this.selectedTraceId !== traceId) return;
			this.detail = detail;
			this.detailStatus = 'ready';
		} catch (error) {
			if (this.selectedTraceId !== traceId) return;
			if (this.#isDisabled(error)) {
				this.detailStatus = 'disabled';
				this.detailError =
					this.#errorText(error, 'Traces are not enabled on this server.') ??
					'Traces are not enabled on this server.';
				return;
			}
			this.detailStatus = 'error';
			this.detailError = this.#errorText(error, 'Could not load this trace. Please try again.');
		}
	}
}
