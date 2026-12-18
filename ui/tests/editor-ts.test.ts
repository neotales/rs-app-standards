import { describe, expect, it } from 'vitest';
import { EditorState } from '@codemirror/state';
import { TsProject } from '#lib/editor/ts-project.js';
import {
	boundSnapshot,
	createTsIntelligenceProvider,
	MAX_TS_FILE_CHARS,
	type TsCompletion,
	type TsDiagnostic,
	type TsIntelligenceProvider
} from '#lib/editor/ts-intelligence.js';
import { lintTsEditorState, tsHoverTextAt } from '#lib/editor/codemirror-adapter.js';
import { modelsToEvict, siblingModelsToDispose } from '#lib/editor/ts-bounds.js';

const SEARCH = `export interface Note { path: string; text: string }
export function searchFiles(notes: Note[], query: string): string[] {
	return notes.map((note) => note.path + query);
}
`;

describe('shared TS project over workspace drafts', () => {
	it('completes cross-file exports through a .js specifier resolving to .ts', () => {
		const main = "import { searchFi } from './lib/search.js';\nsearchFi([], 'q');\n";
		const project = new TsProject({ 'src/lib/search.ts': SEARCH, 'src/main.ts': main });
		const insideImport = main.indexOf('searchFi') + 'searchFi'.length;
		const items = project.completions('src/main.ts', insideImport);
		expect(items.map((item) => item.label)).toContain('searchFiles');
	});

	it('completes members from sibling types', () => {
		const use = `import { searchFiles, type Note } from './lib/search.js';
const note: Note = { path: 'a', text: 'b' };
note.pa`;
		const project = new TsProject({ 'src/lib/search.ts': SEARCH, 'src/use.ts': use });
		const items = project.completions('src/use.ts', use.length);
		expect(items.map((item) => item.label)).toContain('path');
	});

	it('hovers the imported symbol signature from the sibling file', () => {
		const main = "import { searchFiles } from './lib/search.js';\nsearchFiles([], 'x');\n";
		const project = new TsProject({ 'src/lib/search.ts': SEARCH, 'src/main.ts': main });
		const at = main.indexOf('searchFiles', main.indexOf('\n')) + 3;
		const hover = project.hover('src/main.ts', at);
		expect(hover).toContain('searchFiles');
		expect(hover).toContain('Note[]');
	});

	it('reports semantic type errors in the active file', () => {
		const main = 'const count: number = "not a number";\n';
		const project = new TsProject({ 'src/main.ts': main });
		const diagnostics = project.diagnostics('src/main.ts');
		expect(diagnostics.length).toBeGreaterThan(0);
		expect(diagnostics[0].message).toContain('not assignable');
		expect(diagnostics[0].startOffset).toBe(main.indexOf('count'));
	});

	it('reports syntax errors and resolves explicit .ts imports cleanly', () => {
		const broken = new TsProject({ 'src/main.ts': 'const x = ;\n' });
		expect(broken.diagnostics('src/main.ts').length).toBeGreaterThan(0);

		const main = "import { searchFiles } from './lib/search.ts';\nsearchFiles([], 'q');\n";
		const clean = new TsProject({ 'src/lib/search.ts': SEARCH, 'src/main.ts': main });
		expect(clean.diagnostics('src/main.ts')).toEqual([]);
	});

	it('loads the bundled libs: DOM and ES2022 surfaces are known', () => {
		const main =
			"const label: string = ' x '.trim().toUpperCase();\nconsole.log(label, [1, 2].map(String));\n";
		const project = new TsProject({ 'src/main.ts': main });
		expect(project.diagnostics('src/main.ts')).toEqual([]);
	});

	it('reflects cross-file edits: a changed sibling signature re-diagnoses the importer', () => {
		const main = "import { searchFiles } from './lib/search.js';\nsearchFiles([], 'q');\n";
		const project = new TsProject({ 'src/lib/search.ts': SEARCH, 'src/main.ts': main });
		expect(project.diagnostics('src/main.ts')).toEqual([]);

		// The sibling draft now demands a number instead of a string.
		project.update({
			'src/lib/search.ts': SEARCH.replace('query: string', 'query: number'),
			'src/main.ts': main
		});
		const diagnostics = project.diagnostics('src/main.ts');
		expect(diagnostics.some((d) => d.message.includes('not assignable'))).toBe(true);
	});

	it('bounds snapshots by file size in the shared client helper', () => {
		const big = 'x'.repeat(MAX_TS_FILE_CHARS + 1);
		const bounded = boundSnapshot({ 'src/big.ts': big, 'src/small.ts': 'ok' });
		expect(Object.keys(bounded)).toEqual(['src/small.ts']);
	});

	it('reserves the active file before filtering and capping at 64', () => {
		const unrelated: Record<string, string> = {};
		for (let i = 0; i < 80; i += 1) unrelated[`docs/note${i}.md`] = `# ${i}`;
		for (let i = 0; i < 80; i += 1) unrelated[`data/file${i}.json`] = '{}';
		unrelated['src/main.ts'] = 'export const main = 1;';
		const bounded = boundSnapshot(unrelated, 'src/main.ts');
		expect(bounded['src/main.ts']).toBe('export const main = 1;');
		expect(Object.keys(bounded)).toEqual(['src/main.ts']);

		const siblings: Record<string, string> = {};
		for (let i = 0; i < 70; i += 1) siblings[`src/sibling${i}.ts`] = `export const s${i} = ${i};`;
		siblings['src/active.ts'] = 'import { s69 } from "./sibling69.js";';
		const capped = boundSnapshot(siblings, 'src/active.ts');
		expect(capped['src/active.ts']).toBeDefined();
		expect(Object.keys(capped)).toHaveLength(64);
		expect(capped['src/sibling69.ts']).toBeUndefined();
		expect(capped['src/sibling0.ts']).toBeDefined();
	});

	it('excludes an oversized active file from the intelligence snapshot', () => {
		const big = 'x'.repeat(MAX_TS_FILE_CHARS + 1);
		expect(boundSnapshot({ 'src/big.ts': big }, 'src/big.ts')).toEqual({});
	});

	it('reconciles sibling-only Monaco models without touching visited or active ones', () => {
		expect(
			siblingModelsToDispose(['a.ts', 'b.ts', 'c.ts'], ['a.ts'], new Set(['a.ts']), 'a.ts')
		).toEqual(['b.ts', 'c.ts']);
		// Visited (previously active) models keep their undo stacks.
		expect(siblingModelsToDispose(['a.ts', 'b.ts'], [], new Set(['b.ts']), 'a.ts')).toEqual([]);
		// The active path is protected even when oversized/excluded.
		expect(siblingModelsToDispose(['active.ts', 'sib.ts'], [], new Set(), 'active.ts')).toEqual([
			'sib.ts'
		]);
		// Bounded siblings are kept.
		expect(siblingModelsToDispose(['x.ts'], ['x.ts'], new Set(), 'a.ts')).toEqual([]);
	});

	it('evicts least-recently-used worker-visible models beyond budget, never the active one', () => {
		const candidates = Array.from({ length: 70 }, (_, i) => ({
			path: `src/f${i}.ts`,
			lastUsed: i + 1,
			workerVisible: true,
			inSnapshot: true
		}));
		// 70 visible, budget 64: evict the 6 least recently used
		// (f0..f5) when f69 is active.
		expect(modelsToEvict(candidates, 'src/f69.ts')).toEqual([
			'src/f0.ts',
			'src/f1.ts',
			'src/f2.ts',
			'src/f3.ts',
			'src/f4.ts',
			'src/f5.ts'
		]);
		// The active path is protected even when it is the oldest.
		const activeOldest = [
			{ path: 'src/active.ts', lastUsed: 1, workerVisible: true, inSnapshot: true },
			...Array.from({ length: 65 }, (_, i) => ({
				path: `src/g${i}.ts`,
				lastUsed: i + 2,
				workerVisible: true,
				inSnapshot: true
			}))
		];
		expect(modelsToEvict(activeOldest, 'src/active.ts')).toEqual(['src/g0.ts', 'src/g1.ts']);
		// Invisible (plain-text/oversized) models never count or evict.
		const withInvisible = [
			...candidates,
			{ path: 'src/plain.ts', lastUsed: 0, workerVisible: false, inSnapshot: false }
		];
		expect(modelsToEvict(withInvisible, 'src/f69.ts')).not.toContain('src/plain.ts');
		// Under budget: nothing to evict.
		expect(modelsToEvict(candidates.slice(0, 64), 'src/f63.ts')).toEqual([]);
		// Out-of-snapshot models evict before in-snapshot ones, even
		// when the in-snapshot models are older creations.
		const tiered = [
			{ path: 'src/old-snapshot.ts', lastUsed: 1, workerVisible: true, inSnapshot: true },
			{ path: 'src/new-stale.ts', lastUsed: 99, workerVisible: true, inSnapshot: false },
			...Array.from({ length: 63 }, (_, i) => ({
				path: `src/t${i}.ts`,
				lastUsed: i + 2,
				workerVisible: true,
				inSnapshot: true
			}))
		];
		expect(modelsToEvict(tiered, 'src/old-snapshot.ts')).toEqual(['src/new-stale.ts']);
	});

	it('keeps the active file in a >64-file project when reserved', () => {
		const files: Record<string, string> = {};
		for (let i = 0; i < 70; i += 1) files[`src/sibling${i}.ts`] = `export const s${i} = ${i};`;
		files['src/active.ts'] = 'const bad: number = "nope";\n';
		const project = new TsProject(files, 'src/active.ts');
		expect(project.diagnostics('src/active.ts').length).toBeGreaterThan(0);
	});

	it('never serves stale state after an equal-length hash-colliding edit', () => {
		// These two equal-length contents collide under the old djb2
		// content hash (same length, same hash), so hash-versioned
		// snapshots served the first text forever. Monotonic versions
		// on exact content change must surface the second.
		const first = 'const value1rx = 1;\nvalue1rx;\n';
		const second = 'const value30x = 1;\nvalue30x;\n';
		expect(first).toHaveLength(second.length);
		const project = new TsProject({ 'src/main.ts': first });
		const at = first.indexOf('\nvalue') + 2;
		expect(project.hover('src/main.ts', at)).toContain('value1rx');

		project.update({ 'src/main.ts': second });
		const afterCollision = project.hover('src/main.ts', at);
		expect(afterCollision).toContain('value30x');
		expect(afterCollision).not.toContain('value1rx');

		// Removal then re-add of the colliding other text is also new.
		project.update({});
		expect(project.hover('src/main.ts', at)).toBeNull();
		project.update({ 'src/main.ts': first });
		expect(project.hover('src/main.ts', at)).toContain('value1rx');
	});
});

class FakeWorker {
	onmessage: ((event: MessageEvent) => void) | null = null;
	onerror: ((event: ErrorEvent) => void) | null = null;
	terminated = false;
	messages: { id: number; kind: string }[] = [];

	postMessage(data: { id: number; kind: string }): void {
		this.messages.push(data);
		queueMicrotask(() => {
			this.onmessage?.({
				data: {
					id: data.id,
					kind: data.kind,
					completions: [{ label: 'searchFiles', kind: 'function' }] satisfies TsCompletion[],
					hover: 'function searchFiles(notes: Note[]): string[]',
					diagnostics: []
				}
			} as MessageEvent);
		});
	}

	terminate(): void {
		this.terminated = true;
	}
}

describe('TS intelligence client cancellation', () => {
	it('supersedes a stale completion request and resolves it empty', async () => {
		const worker = new FakeWorker();
		const provider = createTsIntelligenceProvider(() => worker as unknown as Worker);
		const files = { 'src/main.ts': 'searchFi' };
		const stale = provider.completions(files, 'src/main.ts', 3);
		const fresh = provider.completions(files, 'src/main.ts', 8);
		expect(await stale).toEqual([]);
		expect((await fresh).map((item) => item.label)).toEqual(['searchFiles']);
		expect(worker.messages).toHaveLength(2);
	});

	it('resolves empty after dispose and terminates the worker', async () => {
		const worker = new FakeWorker();
		const provider = createTsIntelligenceProvider(() => worker as unknown as Worker);
		const pending = provider.hover({ 'src/main.ts': 'x' }, 'src/main.ts', 0);
		provider.dispose();
		expect(await pending).toBeNull();
		expect(worker.terminated).toBe(true);
		expect(await provider.completions({ 'src/main.ts': 'x' }, 'src/main.ts', 0)).toEqual([]);
	});

	it('serves empty results when the active file is outside the bounded snapshot', async () => {
		const provider = createTsIntelligenceProvider(() => new FakeWorker() as unknown as Worker);
		expect(await provider.diagnostics({ 'src/other.ts': 'x' }, 'src/main.ts')).toEqual([]);
		provider.dispose();
	});
});

describe('CodeMirror TS adapter over a provider', () => {
	const provider: TsIntelligenceProvider = {
		async completions() {
			return [];
		},
		async hover(files, activePath) {
			return `hover:${activePath}:${files[activePath]}`;
		},
		async diagnostics(): Promise<TsDiagnostic[]> {
			return [{ message: 'boom', severity: 'error', startOffset: 1, endOffset: 1 }];
		},
		dispose() {}
	};

	it('maps diagnostics and overlays the live editor text on the snapshot', async () => {
		const state = EditorState.create({ doc: 'live text' });
		const source = () => ({ 'src/main.ts': 'stale draft', 'src/lib/search.ts': 'export {}' });
		const linted = await lintTsEditorState(state, provider, source, 'src/main.ts');
		expect(linted).toEqual([
			expect.objectContaining({ from: 1, to: 1, severity: 'error', message: 'boom' })
		]);
		const hover = await tsHoverTextAt(state, 2, provider, source, 'src/main.ts');
		expect(hover).toBe('hover:src/main.ts:live text');
	});
});
