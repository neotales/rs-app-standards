/**
 * Shared offline TypeScript/JavaScript intelligence contract and the
 * lazy worker client used by CodeMirror.
 *
 * One project model serves every JS/TS-family workspace file: the
 * current unsaved drafts, keyed by canonical workspace path. A
 * dedicated same-origin Web Worker (`ts-worker.ts`) runs the real
 * TypeScript language service over an in-memory snapshot of those
 * drafts — no disk access, no network, no `eval`, and no server
 * bridge in either build. Monaco does not use this client: it keeps
 * its own bundled TypeScript worker, fed with sibling models from
 * the same snapshot (see `monaco-engine.ts`), so both engines answer
 * completions, hover, and syntax + semantic diagnostics from the
 * same files.
 *
 * Bounds and cancellation: snapshots are capped (file count and
 * per-file size, mirroring the schema services' 256 KB rule); a
 * request superseded by a newer one of the same kind resolves empty
 * immediately, and late worker replies for superseded requests are
 * discarded. Worker creation failure degrades to plain editing —
 * every method resolves empty instead of throwing. `dispose()`
 * terminates the worker; callers dispose on engine teardown.
 *
 * This module is loaded lazily (dynamic import from the CodeMirror
 * engine, only for JS/TS-family files), so the worker chunk and the
 * TypeScript compiler stay out of the initial bundle and are never
 * fetched for JSON, YAML, or plain-text files.
 */
import TsWorker from './ts-worker.ts?worker';

/** One completion suggestion from the TypeScript language service. */
export interface TsCompletion {
	label: string;
	/** Language-service entry kind (`function`, `property`, …), for icon mapping. */
	kind: string;
	/** Text to insert instead of the label, when the service provides it. */
	insertText?: string;
	/** Short signature/kind detail shown beside the label, when known. */
	detail?: string;
	documentation?: string;
}

/** One syntax or semantic finding, with UTF-16 offsets into the file. */
export interface TsDiagnostic {
	message: string;
	severity: 'error' | 'warning';
	startOffset: number;
	endOffset: number;
}

/** Engine-agnostic JS/TS intelligence over a workspace snapshot. */
export interface TsIntelligenceProvider {
	completions(
		files: Readonly<Record<string, string>>,
		activePath: string,
		offset: number
	): Promise<TsCompletion[]>;
	hover(
		files: Readonly<Record<string, string>>,
		activePath: string,
		offset: number
	): Promise<string | null>;
	diagnostics(files: Readonly<Record<string, string>>, activePath: string): Promise<TsDiagnostic[]>;
	dispose(): void;
}

/** Files larger than this are excluded from the intelligence snapshot. */
export const MAX_TS_FILE_CHARS = 256 * 1024;
/** At most this many workspace files enter one intelligence snapshot. */
export const MAX_TS_FILES = 64;

interface WorkerResponse {
	id: number;
	kind: 'completions' | 'hover' | 'diagnostics';
	completions?: TsCompletion[];
	hover?: string | null;
	diagnostics?: TsDiagnostic[];
}

/**
 * Bound a snapshot for the worker: oversized files drop out (editing
 * them keeps working, without intelligence) and the file count is
 * capped, so a hostile or accidental giant workspace can never make
 * the worker chew unbounded input.
 */
export function boundSnapshot(files: Readonly<Record<string, string>>): Record<string, string> {
	const bounded: Record<string, string> = {};
	for (const [path, content] of Object.entries(files)) {
		if (Object.keys(bounded).length >= MAX_TS_FILES) break;
		if (typeof content !== 'string' || content.length > MAX_TS_FILE_CHARS) continue;
		bounded[path] = content;
	}
	return bounded;
}

type WorkerFactory = () => Worker;

function defaultWorkerFactory(): Worker {
	return new TsWorker();
}

/**
 * Create the lazy worker-backed provider. The worker is created on
 * first use, not at construction, and at most once per provider.
 */
export function createTsIntelligenceProvider(
	workerFactory: WorkerFactory = defaultWorkerFactory
): TsIntelligenceProvider {
	let worker: Worker | null = null;
	let unavailable = false;
	let disposed = false;
	let nextId = 0;
	// Latest request id per (kind, active path); older replies are stale.
	const latestByKey = new Map<string, number>();
	const pending = new Map<
		number,
		{
			key: string;
			resolve: (value: never) => void;
		}
	>();

	function ensureWorker(): Worker | null {
		if (worker !== null || unavailable || disposed) return worker;
		try {
			worker = workerFactory();
		} catch {
			unavailable = true;
			return null;
		}
		worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
			const response = event.data;
			if (typeof response?.id !== 'number') return;
			const entry = pending.get(response.id);
			if (!entry) return;
			pending.delete(response.id);
			if (latestByKey.get(entry.key) !== response.id) return; // stale: already resolved empty
			entry.resolve(response as never);
		};
		worker.onerror = () => {
			unavailable = true;
			for (const entry of pending.values()) entry.resolve(null as never);
			pending.clear();
			worker?.terminate();
			worker = null;
		};
		return worker;
	}

	function request<T>(
		kind: WorkerResponse['kind'],
		files: Readonly<Record<string, string>>,
		activePath: string,
		offset: number | undefined,
		empty: T
	): Promise<T> {
		if (disposed || unavailable) return Promise.resolve(empty);
		const bounded = boundSnapshot(files);
		if (!(activePath in bounded)) return Promise.resolve(empty);
		const instance = ensureWorker();
		if (instance === null) return Promise.resolve(empty);
		const key = `${kind}:${activePath}`;
		const previous = latestByKey.get(key);
		if (previous !== undefined) {
			const stale = pending.get(previous);
			if (stale) {
				pending.delete(previous);
				stale.resolve(null as never);
			}
		}
		const id = ++nextId;
		latestByKey.set(key, id);
		return new Promise<T>((resolve) => {
			pending.set(id, {
				key,
				resolve: ((value: WorkerResponse | null) => {
					if (value === null || value.id !== id) {
						resolve(empty);
						return;
					}
					if (kind === 'completions') resolve((value.completions ?? []) as T);
					else if (kind === 'hover') resolve((value.hover ?? null) as T);
					else resolve((value.diagnostics ?? []) as T);
				}) as never
			});
			try {
				instance.postMessage({ id, kind, files: bounded, activePath, offset });
			} catch {
				pending.delete(id);
				resolve(empty);
			}
		});
	}

	return {
		completions: (files, activePath, offset) =>
			request('completions', files, activePath, offset, [] as TsCompletion[]),
		hover: (files, activePath, offset) =>
			request<string | null>('hover', files, activePath, offset, null),
		diagnostics: (files, activePath) =>
			request('diagnostics', files, activePath, undefined, [] as TsDiagnostic[]),
		dispose() {
			disposed = true;
			for (const entry of pending.values()) entry.resolve(null as never);
			pending.clear();
			latestByKey.clear();
			worker?.terminate();
			worker = null;
		}
	};
}
