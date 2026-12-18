import { LogsApiError, mintLogSession } from '#lib/logs/client.js';
import { MetricsApiError, fetchMetrics, type MetricsPayload, type MetricsRange } from './client.js';

export type MetricsStatus = 'idle' | 'loading' | 'ready' | 'disabled' | 'error';

interface MetricsControllerOptions {
	fetchFn?: typeof fetch;
}

/**
 * Metrics view state: the selected range, the last successful payload, and
 * the refresh lifecycle. The session is minted lazily (and re-minted once
 * after an expiry refusal, mirroring the log dock); closing the view keeps
 * the payload so reopening shows the last read until the next refresh.
 * Both `obs_disabled` (observability off) and `metrics_disabled`
 * (observability on, metrics off) land in the one `disabled` state with
 * the server's own message.
 */
export class MetricsController {
	status = $state<MetricsStatus>('idle');
	payload = $state<MetricsPayload | null>(null);
	range = $state<MetricsRange>('24h');
	errorMessage = $state<string | null>(null);
	refreshing = $state(false);

	#fetchFn?: typeof fetch;
	#sessionReady = false;
	#inFlight: Promise<void> | null = null;

	constructor(options: MetricsControllerOptions = {}) {
		this.#fetchFn = options.fetchFn;
	}

	#fetch(): typeof fetch {
		return this.#fetchFn ?? fetch;
	}

	/**
	 * Loads (or reloads) the metrics window. Overlapping calls share one
	 * request. Failures keep the previous payload (when any) and surface
	 * the server's message; disabled servers stop here.
	 */
	refresh(): Promise<void> {
		if (this.#inFlight !== null) return this.#inFlight;
		this.#inFlight = this.#refresh().finally(() => {
			this.#inFlight = null;
			this.refreshing = false;
		});
		return this.#inFlight;
	}

	async #refresh(): Promise<void> {
		this.refreshing = true;
		if (this.payload === null) this.status = 'loading';
		let sessionRetried = false;
		for (;;) {
			try {
				if (!this.#sessionReady) {
					await mintLogSession(this.#fetch());
					this.#sessionReady = true;
				}
				const payload = await fetchMetrics(this.range, this.#fetch());
				this.payload = payload;
				this.status = 'ready';
				this.errorMessage = null;
				return;
			} catch (error) {
				// Session minting raises the logs client's error type; metrics
				// reads raise this module's. Both carry the stable server code.
				const code =
					error instanceof MetricsApiError || error instanceof LogsApiError ? error.code : null;
				const message =
					error instanceof MetricsApiError || error instanceof LogsApiError ? error.message : null;
				if (code === 'observability_forbidden' && !sessionRetried) {
					// Session expired server-side: mint a fresh one and retry once.
					this.#sessionReady = false;
					sessionRetried = true;
					continue;
				}
				if (code === 'obs_disabled' || code === 'metrics_disabled') {
					this.status = 'disabled';
					this.errorMessage = message ?? 'Metrics are not enabled on this server.';
					return;
				}
				this.status = this.payload === null ? 'error' : 'ready';
				this.errorMessage =
					error instanceof MetricsApiError || error instanceof LogsApiError
						? error.message
						: 'Could not load metrics. Please try again.';
				return;
			}
		}
	}

	/** Changes the range and reloads. */
	async setRange(range: MetricsRange): Promise<void> {
		if (range === this.range && this.payload !== null) return;
		this.range = range;
		await this.refresh();
	}
}
