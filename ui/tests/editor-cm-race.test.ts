import { afterEach, describe, expect, it, vi } from 'vitest';

const hoisted = vi.hoisted(() => ({
	disposes: [] as (() => void)[],
	creates: 0
}));

vi.mock('../src/lib/editor/ts-intelligence.js', () => ({
	createTsIntelligenceProvider: () => {
		hoisted.creates += 1;
		const dispose = vi.fn();
		hoisted.disposes.push(dispose);
		return {
			completions: async () => [],
			hover: async () => null,
			diagnostics: async () => [],
			dispose
		};
	}
}));

const { CodemirrorEngine } = await import('#lib/editor/codemirror-engine.js');

function makeEngine(path = 'src/main.ts', content = 'const main = 1;\n') {
	const host = document.createElement('div');
	document.body.append(host);
	const engine = new CodemirrorEngine({
		host,
		path,
		content,
		caretOffset: 0,
		finePointer: false,
		callbacks: {
			onContent: () => undefined,
			onCaret: () => undefined,
			getWorkspaceFiles: () => ({ 'src/main.ts': 'const main = 1;\n' })
		}
	});
	return { host, engine };
}

afterEach(() => {
	document.body.replaceChildren();
	hoisted.disposes.length = 0;
	hoisted.creates = 0;
	vi.clearAllMocks();
});

describe('CodeMirror engine lifecycle races', () => {
	it('mounts initialization, then applies switches queued before ready', async () => {
		// JSON init awaits the real schema-service import, so the
		// switches below are genuinely queued before `ready`.
		const { host, engine } = makeEngine('config/workspace.json', '{"notebook":"x"}\n');
		const switching = engine.setDocument('src/main.ts', 'const switched = 1;\n');
		const resetting = engine.resetDocument('src/lib/search.ts', 'export const reset = 3;\n');
		await engine.ready;
		await Promise.all([switching, resetting]);
		await engine.flush();
		expect(host.querySelector('.cm-content')?.textContent).toContain('reset');
		engine.destroy();
	});

	it('destroy before ready leaves no mounted view and queued work resolves', async () => {
		const { host, engine } = makeEngine('config/workspace.json', '{"notebook":"x"}\n');
		const switching = engine.setDocument('src/main.ts', 'const x = 1;\n');
		engine.destroy();
		await expect(switching).resolves.toBeUndefined();
		await engine.ready;
		expect(host.childNodes).toHaveLength(0);
	});

	it('disposes a TS provider created by a late import after destroy', async () => {
		const { host, engine } = makeEngine();
		// Destroy before the lazy ts-intelligence import resolves.
		engine.destroy();
		await engine.ready;
		await vi.waitFor(() => {
			expect(hoisted.creates).toBeGreaterThan(0);
			expect(
				hoisted.disposes.some(
					(dispose) => (dispose as ReturnType<typeof vi.fn>).mock.calls.length > 0
				)
			).toBe(true);
		});
		expect(host.childNodes).toHaveLength(0);
	});

	it('ignores switches and resets that race with destroy', async () => {
		const { host, engine } = makeEngine();
		await engine.ready;
		const switching = engine.setDocument('src/lib/search.ts', 'export {};\n');
		engine.destroy();
		await expect(switching).resolves.toBeUndefined();
		expect(host.childNodes).toHaveLength(0);

		const second = makeEngine();
		await second.engine.ready;
		const resetting = second.engine.resetDocument('src/main.ts', 'const reset = 2;\n');
		second.engine.destroy();
		await expect(resetting).resolves.toBeUndefined();
		expect(second.host.childNodes).toHaveLength(0);
	});

	it('lands on the latest rapid switch, not a stale one', async () => {
		const { host, engine } = makeEngine();
		await engine.ready;
		const first = engine.setDocument('src/lib/search.ts', 'export const stale = 1;\n');
		const second = engine.setDocument('src/lib/storage.ts', 'export const fresh = 2;\n');
		await Promise.all([first, second]);
		await engine.flush();
		expect(host.querySelector('.cm-content')?.textContent).toContain('fresh');
		expect(host.querySelector('.cm-content')?.textContent).not.toContain('stale');
		engine.destroy();
	});
});
