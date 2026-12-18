/**
 * Lazy same-origin TypeScript intelligence worker.
 *
 * One `TsProject` over the latest workspace snapshot answers
 * completion, hover, and diagnostics requests sequentially. A
 * request whose snapshot is unchanged reuses the language service
 * (per-file versions make edits incremental). Replies carry the
 * request id so the client can discard stale responses; the worker
 * itself never touches disk, network, or `eval`.
 */
import { TsProject } from './ts-project.js';

interface TsWorkerRequest {
	id: number;
	kind: 'completions' | 'hover' | 'diagnostics';
	files: Record<string, string>;
	activePath: string;
	offset?: number;
}

let project: TsProject | null = null;

self.onmessage = (event: MessageEvent<TsWorkerRequest>) => {
	const { id, kind, files, activePath, offset } = event.data;
	try {
		if (project === null) project = new TsProject(files, activePath);
		else project.update(files, activePath);
		if (kind === 'completions') {
			const completions = project.completions(activePath, offset ?? 0);
			self.postMessage({ id, kind, completions });
		} else if (kind === 'hover') {
			const hover = project.hover(activePath, offset ?? 0);
			self.postMessage({ id, kind, hover });
		} else {
			const diagnostics = project.diagnostics(activePath);
			self.postMessage({ id, kind, diagnostics });
		}
	} catch {
		// A failed request degrades to empty intelligence; editing is
		// never blocked by this worker.
		self.postMessage({
			id,
			kind,
			completions: [],
			hover: null,
			diagnostics: []
		});
	}
};
