import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
import { afterEach, describe, expect, it, vi } from 'vitest';
import ChatRoute from '#lib/components/chat/ChatRoute.svelte';
import { ChatController } from '#lib/chat/controller.svelte.js';

const CONVERSATION = 'chat_0123456789abcdef0123456789abcdef';

function sse(chunks: string[]): Response {
	const stream = new ReadableStream<Uint8Array>({
		start(controller) {
			for (const chunk of chunks) controller.enqueue(new TextEncoder().encode(chunk));
			controller.close();
		}
	});
	return {
		ok: true,
		status: 200,
		headers: new Headers({ 'x-chat-conversation': CONVERSATION }),
		body: stream
	} as unknown as Response;
}

function event(kind: string, seq: number, extra: object = {}): string {
	return `event: ${kind}\ndata: ${JSON.stringify({ conversation: CONVERSATION, turn_id: 'x', seq, kind, ...extra })}\n\n`;
}

async function openChat(): Promise<HTMLTextAreaElement> {
	const composer = screen.getByLabelText('Chat message') as HTMLTextAreaElement;
	await vi.waitFor(() => expect(document.activeElement).toBe(composer));
	return composer;
}

function renderChat(onClose: () => void = () => undefined): ChatController {
	const chat = new ChatController();
	render(ChatRoute, { props: { chat, mode: 'server', onClose } });
	return chat;
}

afterEach(() => {
	cleanup();
	localStorage.clear();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

describe('chat pane', () => {
	it('opens, focuses the composer, and shows the empty state', async () => {
		renderChat();
		const composer = await openChat();
		expect(composer).toBeTruthy();
		expect(screen.getByText('No messages yet.')).toBeTruthy();
		expect(screen.getByText(/files are not shared automatically/)).toBeTruthy();
	});

	it('sends on Enter, streams the reply, and renders fenced code as code', async () => {
		const inits: (RequestInit | undefined)[] = [];
		const fetchFn = vi.fn(async (_url: unknown, init?: RequestInit) => {
			inits.push(init);
			return sse([
				event('delta', 1, { text: 'Here is code:\n```ts\nconst x = 1;\n```\ndone.' }),
				event('done', 2)
			]);
		});
		vi.stubGlobal('fetch', fetchFn);
		renderChat();
		const composer = await openChat();

		await fireEvent.input(composer, { target: { value: 'show code' } });
		await fireEvent.keyDown(composer, { key: 'Enter' });

		await vi.waitFor(() => {
			// The prompt also titles the sidebar entry, so it appears twice.
			expect(screen.getAllByText('show code').length).toBeGreaterThan(0);
		});
		await vi.waitFor(() => {
			expect(screen.getByText('const x = 1;')).toBeTruthy();
		});
		expect(screen.getByText('const x = 1;').tagName).toBe('PRE');
		expect(screen.getByText('You')).toBeTruthy();
		expect(screen.getByText('Assistant')).toBeTruthy();
		expect(fetchFn).toHaveBeenCalledTimes(1);
		const body = JSON.parse(String(inits[0]?.body)) as Record<string, string>;
		expect(body.text).toBe('show code');
		expect(body.turn_id).toMatch(/^[0-9a-f-]{36}$/);
	});

	it('Shift+Enter inserts a newline instead of sending', async () => {
		const fetchFn = vi.fn(async () => sse([event('done', 1)]));
		vi.stubGlobal('fetch', fetchFn);
		renderChat();
		const composer = await openChat();
		await fireEvent.input(composer, { target: { value: 'line one' } });
		await fireEvent.keyDown(composer, { key: 'Enter', shiftKey: true });
		expect(fetchFn).not.toHaveBeenCalled();
	});

	it('close navigates back to the workspace instead of toggling a pane', async () => {
		// Editor-draft preservation across chat navigation is a shell
		// behaviour now; it is asserted in page.test.ts (the shell keeps
		// the editor mounted while the chat route is shown).
		const onClose = vi.fn();
		renderChat(onClose);
		await openChat();
		await fireEvent.click(screen.getByRole('button', { name: 'Close chat' }));
		expect(onClose).toHaveBeenCalledTimes(1);
	});

	it('shows Stop while busy and marks the reply stopped', async () => {
		const fetchFn = vi.fn((_url: unknown, init?: RequestInit) => {
			return new Promise<Response>((_resolve, reject) => {
				init?.signal?.addEventListener('abort', () =>
					reject(new DOMException('aborted', 'AbortError'))
				);
			});
		});
		vi.stubGlobal('fetch', fetchFn);
		renderChat();
		const composer = await openChat();
		await fireEvent.input(composer, { target: { value: 'slow' } });
		await fireEvent.keyDown(composer, { key: 'Enter' });

		const stop = await screen.findByRole('button', { name: 'Stop' });
		await fireEvent.click(stop);
		await vi.waitFor(() => expect(screen.getByText('Stopped')).toBeTruthy());
		expect(fetchFn).toHaveBeenCalledTimes(1);
	});
});
