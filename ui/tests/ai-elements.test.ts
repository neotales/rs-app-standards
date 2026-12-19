import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import AiElementsRoute from '#lib/components/ai-elements/AiElementsRoute.svelte';
import { AiElementsController } from '#lib/components/ai-elements/controller.svelte.js';
import {
	buildLocalAnswer,
	EXAMPLE_PROMPTS,
	extractTerms,
	type LocalAnswer
} from '#lib/components/ai-elements/engine.js';
import { SAMPLE_FILES } from '#lib/workspace/files.js';

/** The `path:line` of the first bundled line containing `needle`. */
function bundledRef(path: string, needle: string): string {
	const file = SAMPLE_FILES.find((entry) => entry.path === path);
	const index = file?.content
		.split('\n')
		.findIndex((line) => line.toLowerCase().includes(needle.toLowerCase()));
	if (!file || index === undefined || index < 0) throw new Error(`no ${needle} in ${path}`);
	return `${path}:${index + 1}`;
}

/** The trimmed text of a bundled line, for source-accuracy assertions. */
function bundledLine(path: string, line: number): string {
	const file = SAMPLE_FILES.find((entry) => entry.path === path);
	if (!file) throw new Error(`unknown sample file ${path}`);
	return (file.content.split('\n')[line - 1] ?? '').trim();
}

function expectSourcesAccurate(answer: LocalAnswer): void {
	for (const source of answer.sources) {
		expect(source.excerpt, `${source.path}:${source.line}`).toBe(
			bundledLine(source.path, source.line)
		);
		expect(source.excerpt.trim()).not.toBe('');
	}
	if (answer.code) {
		const file = SAMPLE_FILES.find((entry) => entry.path === answer.code?.path);
		const expected = (
			file?.content.split('\n').slice(answer.code.startLine - 1, answer.code.endLine) ?? []
		).join('\n');
		expect(answer.code.code).toBe(expected);
	}
}

interface RenderOptions {
	intervalMs?: number;
	wordsPerTick?: number;
	buildAnswer?: (prompt: string) => LocalAnswer;
	maxMessages?: number;
}

/** Render the page with a counting builder and fast streaming by default. */
function renderAi(options: RenderOptions = {}): {
	controller: AiElementsController;
	buildAnswer: (prompt: string) => LocalAnswer;
	container: HTMLElement;
	unmount: () => void;
} {
	const buildAnswer =
		options.buildAnswer ?? vi.fn((prompt: string): LocalAnswer => buildLocalAnswer(prompt));
	const controller = new AiElementsController({
		buildAnswer,
		intervalMs: options.intervalMs ?? 1,
		wordsPerTick: options.wordsPerTick ?? 1000,
		maxMessages: options.maxMessages
	});
	const { container, unmount } = render(AiElementsRoute, { props: { controller } });
	activeController = controller;
	return { controller, buildAnswer, container, unmount };
}

function stubClipboard(writeText: (text: string) => Promise<void>): void {
	Object.defineProperty(navigator, 'clipboard', {
		value: { writeText },
		configurable: true
	});
}

async function ask(text: string): Promise<HTMLTextAreaElement> {
	const composer = screen.getByLabelText(
		'Question for the notebook assistant'
	) as HTMLTextAreaElement;
	await fireEvent.input(composer, { target: { value: text } });
	await fireEvent.keyDown(composer, { key: 'Enter' });
	return composer;
}

let activeController: AiElementsController | null = null;

async function askAndSettle(text: string): Promise<void> {
	await ask(text);
	await vi.waitFor(() => {
		expect(activeController?.messages.at(-1)?.status).toBe('done');
	});
}

afterEach(() => {
	activeController = null;
	cleanup();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

describe('local answer engine', () => {
	it('answers every example prompt with accurate sources', () => {
		for (const prompt of EXAMPLE_PROMPTS) {
			const answer = buildLocalAnswer(prompt);
			expect(answer.kind, prompt).not.toBe('no-results');
			expect(answer.body.trim(), prompt).not.toBe('');
			expectSourcesAccurate(answer);
		}
	});

	it('explains literal search from the README and search source lines', () => {
		const answer = buildLocalAnswer('How does literal search work in this notebook?');
		expect(answer.kind).toBe('search');
		expect(answer.body).toContain('character for character');
		expect(answer.sources.map((s) => s.path)).toContain('README.md');
		expect(answer.sources.map((s) => s.path)).toContain('src/lib/search.ts');
		expectSourcesAccurate(answer);
	});

	it('answers where notes are saved from the storage lines', () => {
		const answer = buildLocalAnswer('Where are notes saved, and what happens if storage is full?');
		expect(answer.body).toContain('fieldnotes:note:');
		expect(answer.body).toContain('full or unavailable');
		expect(answer.sources.every((s) => s.path === 'src/lib/storage.ts')).toBe(true);
		expectSourcesAccurate(answer);
	});

	it('copies the exact code for a named function', () => {
		const answer = buildLocalAnswer('Show me the searchFiles code.');
		expect(answer.kind).toBe('code');
		expect(answer.code?.path).toBe('src/lib/search.ts');
		expect(answer.code?.code).toContain('export function searchFiles');
		const defLine =
			SAMPLE_FILES.find((file) => file.path === 'src/lib/search.ts')
				?.content.split('\n')
				.findIndex((line) => line.startsWith('export function searchFiles')) ?? -1;
		expect(answer.code?.startLine).toBe(defLine + 1);
		expectSourcesAccurate(answer);
	});

	it('summarizes files from their own headings, exports, and keys', () => {
		const readme = buildLocalAnswer('Summarize README.md');
		expect(readme.kind).toBe('summary');
		expect(readme.body).toContain('Searching notes');
		expect(readme.body).toContain('Editing');
		expectSourcesAccurate(readme);

		const yaml = buildLocalAnswer('What does config/workspace.yaml set?');
		expect(yaml.kind).toBe('summary');
		expect(yaml.body).toContain('notebook');
		expect(yaml.body).toContain('tabSize: 2');
		expectSourcesAccurate(yaml);

		const main = buildLocalAnswer('What commands does main.ts support?');
		expect(main.body).toContain('list');
		expect(main.body).toContain('search');
		expect(main.body).toContain('save');
		expectSourcesAccurate(main);
	});

	it('summarizes the Go sample file honestly', () => {
		const go = buildLocalAnswer('Summarize src/lib/notes.go');
		expect(go.kind).toBe('summary');
		expect(go.body).toContain('src/lib/notes.go');
		expect(go.body).toContain('lines');
		expectSourcesAccurate(go);
	});

	it('searches quoted phrases literally and reports no matches honestly', () => {
		const phrase = buildLocalAnswer('Find "tabSize" in the files');
		expect(phrase.kind).toBe('search');
		expect(phrase.sources.length).toBeGreaterThan(0);
		expect(phrase.sources.every((s) => s.excerpt.toLowerCase().includes('tabsize'))).toBe(true);
		expectSourcesAccurate(phrase);

		const none = buildLocalAnswer('zqxwvkj flumph underwater basket');
		expect(none.kind).toBe('no-results');
		expect(none.sources).toEqual([]);
		expect(none.body).toContain('No lines in the');
		expect(none.body).toContain(`${SAMPLE_FILES.length} bundled sample files`);
	});

	it('describes the theme preference from its source lines', () => {
		const answer = buildLocalAnswer('How is the theme preference applied?');
		expect(answer.body).toContain('system');
		expect(answer.body).toContain('data-vael-theme');
		expect(answer.sources.every((s) => s.path === 'src/lib/theme.ts')).toBe(true);
		expectSourcesAccurate(answer);
	});

	it('extracts topical terms without question words', () => {
		expect(extractTerms('How does literal search work in this notebook?')).toEqual([
			'literal',
			'search',
			'notebook'
		]);
	});
});

describe('ai elements page', () => {
	it('shows the honest disclosure, examples, and the bundled file list', () => {
		renderAi();
		expect(screen.getByText('Local demo · no model connected')).toBeTruthy();
		for (const prompt of EXAMPLE_PROMPTS) {
			expect(screen.getByRole('button', { name: prompt })).toBeTruthy();
		}
		// The bundled files are a real folder tree over the sample paths.
		expect(screen.getByRole('button', { name: 'src folder' })).toBeTruthy();
		expect(screen.getByRole('button', { name: 'src/lib/search.ts' })).toBeTruthy();
	});

	it('file tree previews a bundled file, inserts its path locally, and toggles folders', async () => {
		const fetchFn = vi.fn(async () => new Response(''));
		vi.stubGlobal('fetch', fetchFn);
		const { buildAnswer, controller } = renderAi();

		await fireEvent.click(screen.getByRole('button', { name: 'src/lib/search.ts' }));
		const preview = screen.getByText('src/lib/search.ts', { selector: 'h3' });
		expect(preview).toBeTruthy();
		expect(screen.getByText(/Literal search: the query is plain text/)).toBeTruthy();
		expect(screen.getByRole('button', { name: 'Summarize src/lib/search.ts' })).toBeTruthy();

		// Insert path only edits the local draft; nothing is sent.
		await fireEvent.click(
			screen.getByRole('button', { name: 'Insert src/lib/search.ts into question' })
		);
		const composer = screen.getByLabelText(
			'Question for the notebook assistant'
		) as HTMLTextAreaElement;
		expect(composer.value).toContain('src/lib/search.ts');
		expect(buildAnswer).not.toHaveBeenCalled();
		expect(controller.messages).toHaveLength(0);
		expect(fetchFn).not.toHaveBeenCalled();

		// Folder rows toggle their contents.
		const srcFolder = screen.getByRole('button', { name: 'src folder' });
		expect(srcFolder.getAttribute('aria-expanded')).toBe('true');
		await fireEvent.click(srcFolder);
		expect(screen.queryByRole('button', { name: 'src/lib/search.ts' })).toBeNull();
		await fireEvent.click(srcFolder);
		expect(screen.getByRole('button', { name: 'src/lib/search.ts' })).toBeTruthy();
	});

	it('narrow-screen sheet carries the full file tree, preview, and insert', async () => {
		const fetchFn = vi.fn(async () => new Response(''));
		vi.stubGlobal('fetch', fetchFn);
		const { buildAnswer, controller } = renderAi();

		await fireEvent.click(screen.getByRole('button', { name: 'Open bundled sample files' }));
		const dialog = await screen.findByRole('dialog');
		await fireEvent.click(within(dialog).getByRole('button', { name: 'src/lib/search.ts' }));
		expect(await within(dialog).findByText(/Literal search: the query is plain text/)).toBeTruthy();

		await fireEvent.click(
			within(dialog).getByRole('button', { name: 'Insert src/lib/search.ts into question' })
		);
		const composer = screen.getByLabelText(
			'Question for the notebook assistant'
		) as HTMLTextAreaElement;
		expect(composer.value).toContain('src/lib/search.ts');
		expect(buildAnswer).not.toHaveBeenCalled();
		expect(controller.messages).toHaveLength(0);
		expect(fetchFn).not.toHaveBeenCalled();
		await vi.waitFor(() => {
			expect(screen.queryByRole('dialog')).toBeNull();
		});
	});

	it('sends on Enter, streams an answer with sources, and never calls the network', async () => {
		const fetchFn = vi.fn(async () => new Response(''));
		vi.stubGlobal('fetch', fetchFn);
		renderAi();
		await askAndSettle('How does literal search work in this notebook?');

		expect(screen.getByText('You')).toBeTruthy();
		expect(screen.getByText('Notebook assistant')).toBeTruthy();
		expect(screen.getAllByText(/character for character/).length).toBeGreaterThan(0);
		expect(screen.getByText('Sources')).toBeTruthy();
		expect(screen.getByText(bundledRef('README.md', 'Search is literal'))).toBeTruthy();
		expect(screen.getByText(bundledRef('src/lib/search.ts', 'A note matches a line'))).toBeTruthy();
		expect(fetchFn).not.toHaveBeenCalled();
	});

	it('sends an example prompt by button', async () => {
		renderAi();
		await fireEvent.click(screen.getByRole('button', { name: 'Show me the searchFiles code.' }));
		await waitFor(() => {
			expect(screen.getAllByText(/export function searchFiles/).length).toBeGreaterThan(0);
		});
		expect(
			screen.getByRole('button', { name: /Copy code from src\/lib\/search\.ts/ })
		).toBeTruthy();
	});

	it('does not send on Shift+Enter or during IME composition', async () => {
		const { buildAnswer } = renderAi();
		const composer = screen.getByLabelText(
			'Question for the notebook assistant'
		) as HTMLTextAreaElement;
		await fireEvent.input(composer, { target: { value: 'literal search' } });
		await fireEvent.keyDown(composer, { key: 'Enter', shiftKey: true });
		const imeEnter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true });
		Object.defineProperty(imeEnter, 'isComposing', { value: true });
		composer.dispatchEvent(imeEnter);
		await Promise.resolve();
		expect(buildAnswer).not.toHaveBeenCalled();
		expect(screen.queryByText('You')).toBeNull();
	});

	it('refuses a second send while streaming, and Stop keeps the partial answer', async () => {
		const { controller, buildAnswer } = renderAi({ intervalMs: 20, wordsPerTick: 1 });
		const composer = await ask('How does literal search work in this notebook?');
		const stop = await screen.findByRole('button', { name: 'Stop' });
		await vi.waitFor(() => {
			expect(controller.messages.at(-1)?.text.length ?? 0).toBeGreaterThan(3);
		});
		await fireEvent.keyDown(composer, { key: 'Enter' });
		// The composer still holds the first draft? No: it was cleared on
		// send, so type again and try to send over the in-flight answer.
		await fireEvent.input(composer, { target: { value: 'another question' } });
		await fireEvent.keyDown(composer, { key: 'Enter' });
		expect(buildAnswer).toHaveBeenCalledTimes(1);
		expect(controller.messages.filter((m) => m.role === 'user')).toHaveLength(1);

		await fireEvent.click(stop);
		await waitFor(() => {
			expect(screen.getByText(/Stopped — the partial answer above is kept/)).toBeTruthy();
		});
		const assistant = controller.messages.find((m) => m.role === 'assistant');
		expect(assistant?.status).toBe('stopped');
		expect(assistant?.text.length).toBeGreaterThan(0);
		expect(screen.getByRole('button', { name: 'Regenerate answer' })).toBeTruthy();
	});

	it('regenerates into the same message without duplicating the question', async () => {
		const { controller, buildAnswer } = renderAi();
		await askAndSettle('How does literal search work in this notebook?');
		await fireEvent.click(screen.getByRole('button', { name: 'Regenerate answer' }));
		await vi.waitFor(() => {
			expect(controller.messages.at(-1)?.status).toBe('done');
			expect(screen.getByText('Sources')).toBeTruthy();
		});
		expect(buildAnswer).toHaveBeenCalledTimes(2);
		expect(controller.messages.filter((m) => m.role === 'user')).toHaveLength(1);
		expect(controller.messages.filter((m) => m.role === 'assistant')).toHaveLength(1);
	});

	it('edits an earlier question and resubmits it as a new turn', async () => {
		const { controller } = renderAi();
		await askAndSettle('How does literal search work in this notebook?');
		await fireEvent.click(screen.getByRole('button', { name: /Edit your earlier question/ }));
		const composer = screen.getByLabelText(
			'Question for the notebook assistant'
		) as HTMLTextAreaElement;
		expect(composer.value).toBe('How does literal search work in this notebook?');
		expect(screen.getByText(/sending adds a new turn/)).toBeTruthy();
		await fireEvent.input(composer, { target: { value: 'Where are notes saved?' } });
		await fireEvent.keyDown(composer, { key: 'Enter' });
		await vi.waitFor(() => {
			expect(controller.messages.filter((m) => m.role === 'user')).toHaveLength(2);
			expect(controller.messages.at(-1)?.status).toBe('done');
			expect(screen.getAllByText(/fieldnotes:note:/).length).toBeGreaterThan(0);
		});
	});

	it('follows up with a suggested question', async () => {
		const { controller } = renderAi();
		await askAndSettle('How does literal search work in this notebook?');
		await fireEvent.click(screen.getByRole('button', { name: 'Show me the searchFiles code.' }));
		await waitFor(() => {
			expect(screen.getAllByText(/export function searchFiles/).length).toBeGreaterThan(0);
		});
		expect(controller.messages.filter((m) => m.role === 'user')).toHaveLength(2);
	});

	it('copies the answer with its sources, and the code block exactly', async () => {
		const writeText = vi.fn(async (_text: string) => undefined);
		stubClipboard(writeText);
		renderAi();
		await askAndSettle('Show me the searchFiles code.');
		await fireEvent.click(screen.getByRole('button', { name: 'Copy answer' }));
		await waitFor(() => {
			expect(screen.getByRole('button', { name: 'Copy answer' }).textContent).toContain('Copied');
		});
		const copiedAnswer = String(writeText.mock.calls[0]?.[0] ?? '');
		expect(copiedAnswer).toContain('export function searchFiles');
		expect(copiedAnswer).toContain('Sources:');

		await fireEvent.click(
			screen.getByRole('button', { name: /Copy code from src\/lib\/search\.ts/ })
		);
		await waitFor(() => {
			expect(writeText).toHaveBeenCalledTimes(2);
		});
		const copiedCode = String(writeText.mock.calls[1]?.[0] ?? '');
		const expected = buildLocalAnswer('Show me the searchFiles code.').code?.code ?? '';
		expect(copiedCode).toBe(expected);
	});

	it('surfaces a copy failure inline instead of failing silently', async () => {
		stubClipboard(async () => {
			throw new Error('denied');
		});
		renderAi();
		await askAndSettle('How does literal search work in this notebook?');
		await fireEvent.click(screen.getByRole('button', { name: 'Copy answer' }));
		await waitFor(() => {
			expect(screen.getByText(/could not be copied/)).toBeTruthy();
		});
		expect(screen.getByRole('button', { name: 'Copy answer' }).textContent).toContain('Retry copy');
	});

	it('shows no-results honestly, with an accessible retry through follow-ups', async () => {
		renderAi();
		await askAndSettle('zqxwvkj flumph underwater basket');
		expect(screen.getAllByText(/No lines in the/).length).toBeGreaterThan(0);
		expect(screen.queryByText('Sources')).toBeNull();
		await fireEvent.click(
			screen.getByRole('button', { name: 'How does literal search work in this notebook?' })
		);
		await waitFor(() => {
			expect(screen.getAllByText(/character for character/).length).toBeGreaterThan(0);
		});
	});

	it('surfaces a local failure generically and retries the same prompt', async () => {
		let attempts = 0;
		const buildAnswer = vi.fn((prompt: string): LocalAnswer => {
			attempts += 1;
			if (attempts === 1) throw new Error(`boom for ${prompt}`);
			return buildLocalAnswer(prompt);
		});
		renderAi({ buildAnswer });
		await ask('How does literal search work in this notebook?');
		const alert = await screen.findByRole('alert');
		expect(alert.textContent).toContain('could not be prepared locally');
		expect(alert.textContent).not.toContain('boom for');
		expect(alert.textContent).not.toContain('literal search work');
		await fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
		await waitFor(() => {
			expect(screen.getAllByText(/character for character/).length).toBeGreaterThan(0);
		});
	});

	it('renders hostile prompt text as text, never as markup', async () => {
		const { container } = renderAi();
		const hostile = '<script>alert("x")</script> <b>bold</b>';
		await askAndSettle(hostile);
		expect(container.querySelector('script')).toBeNull();
		expect(container.querySelector('b')).toBeNull();
		expect(container.textContent).toContain('<script>alert("x")</script>');
		// The quoted “x” is searched literally; the reply is text too.
		expect(container.textContent).toContain('bundled files contain');
	});

	it('clears only after confirmation, and keeps the conversation on cancel', async () => {
		const { controller } = renderAi();
		await askAndSettle('How does literal search work in this notebook?');
		await fireEvent.click(screen.getByRole('button', { name: 'Clear conversation' }));
		const dialog = await screen.findByRole('alertdialog');
		await fireEvent.click(within(dialog).getByRole('button', { name: 'Keep conversation' }));
		await waitFor(() => {
			expect(screen.queryByRole('alertdialog')).toBeNull();
		});
		expect(controller.messages.length).toBeGreaterThan(0);

		await fireEvent.click(screen.getByRole('button', { name: 'Clear conversation' }));
		const dialog2 = await screen.findByRole('alertdialog');
		await fireEvent.click(within(dialog2).getByRole('button', { name: 'Clear conversation' }));
		await waitFor(() => {
			expect(controller.messages).toHaveLength(0);
		});
		expect(screen.getByRole('button', { name: EXAMPLE_PROMPTS[0] })).toBeTruthy();
	});

	it('stops streaming and cleans up its timer on unmount', async () => {
		const { controller, unmount } = renderAi({ intervalMs: 15, wordsPerTick: 1 });
		await ask('How does literal search work in this notebook?');
		await screen.findByRole('button', { name: 'Stop' });
		unmount();
		const frozen = controller.messages.find((m) => m.role === 'assistant');
		const frozenText = frozen?.text ?? '';
		await new Promise((resolve) => setTimeout(resolve, 120));
		expect(controller.messages.find((m) => m.role === 'assistant')?.text).toBe(frozenText);
	});

	it('bounds the transcript history', async () => {
		const controller = new AiElementsController({
			intervalMs: 1,
			wordsPerTick: 1000,
			maxMessages: 4
		});
		for (const prompt of ['literal search', 'storage', 'theme']) {
			expect(controller.send(prompt)).toBe(true);
			await vi.waitFor(() => {
				expect(controller.messages.at(-1)?.status).toBe('done');
			});
		}
		expect(controller.messages.length).toBeLessThanOrEqual(4);
		expect(controller.messages.map((m) => m.text)).not.toContain('literal search');
	});

	it('has no axe violations, empty or answered', async () => {
		const { container } = renderAi();
		expect((await axe(container)).violations).toEqual([]);
		await askAndSettle('Show me the searchFiles code.');
		expect((await axe(container)).violations).toEqual([]);
	});
});
