import { afterEach, describe, expect, it, vi } from 'vitest';
import {
	ChatApiError,
	SseParser,
	newTurnId,
	splitFencedCode,
	streamChatTurn
} from '#lib/chat/client.js';
import { ChatController } from '#lib/chat/controller.svelte.js';

const CONVERSATION = 'chat_0123456789abcdef0123456789abcdef';

function sseEvent(kind: 'delta' | 'done' | 'error', seq: number, extra: object = {}): string {
	const payload = { conversation: CONVERSATION, turn_id: 't1', seq, kind, ...extra };
	return `event: ${kind}\ndata: ${JSON.stringify(payload)}\n\n`;
}

/** Build a minimal fetch Response whose body streams `chunks` (split as given). */
function fakeResponse(chunks: string[], options: { splitBytes?: boolean } = {}): Response {
	const bytes = new TextEncoder().encode(chunks.join(''));
	const parts: Uint8Array[] = [];
	if (options.splitBytes && bytes.length > 4) {
		// Split inside the first multi-byte sequence area and mid-line.
		parts.push(bytes.slice(0, 3), bytes.slice(3, 17), bytes.slice(17));
	} else {
		for (const chunk of chunks) parts.push(new TextEncoder().encode(chunk));
	}
	const stream = new ReadableStream<Uint8Array>({
		start(controller) {
			for (const part of parts) controller.enqueue(part);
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

function errorResponse(status: number, code: string, message: string): Response {
	return {
		ok: false,
		status,
		headers: new Headers(),
		body: null,
		json: async () => ({ error: { code, message } })
	} as unknown as Response;
}

afterEach(() => vi.restoreAllMocks());

describe('streamChatTurn', () => {
	it('streams deltas, captures the conversation header, split UTF-8 intact', async () => {
		const body =
			sseEvent('delta', 1, { text: 'héllo → ' }) +
			sseEvent('delta', 2, { text: 'wörld' }) +
			sseEvent('done', 3);
		const bytes = new TextEncoder().encode(body);
		const inits: (RequestInit | undefined)[] = [];
		const fetchFn = async (_url: unknown, init?: RequestInit): Promise<Response> => {
			inits.push(init);
			const stream = new ReadableStream<Uint8Array>({
				start(controller) {
					// Chunks split mid-line and inside multi-byte characters.
					controller.enqueue(bytes.slice(0, 40));
					controller.enqueue(bytes.slice(40, 41));
					controller.enqueue(bytes.slice(41));
					controller.close();
				}
			});
			return {
				ok: true,
				status: 200,
				headers: new Headers({ 'x-chat-conversation': CONVERSATION }),
				body: stream
			} as unknown as Response;
		};

		const deltas: string[] = [];
		const seen: string[] = [];
		const id = await streamChatTurn({
			text: 'hi',
			conversationId: null,
			turnId: 't1',
			signal: new AbortController().signal,
			fetchFn: fetchFn as unknown as typeof fetch,
			onDelta: (text) => deltas.push(text),
			onConversation: (cid) => seen.push(cid)
		});
		expect(deltas.join('')).toBe('héllo → wörld');
		expect(id).toBe(CONVERSATION);
		expect(seen).toContain(CONVERSATION);

		expect(inits[0]?.method).toBe('POST');
		expect(inits[0]?.credentials).toBe('same-origin');
		// Only the approved typed baggage member travels as context.
		expect((inits[0]?.headers as Record<string, string>)?.baggage).toBe('ui.area=chat');
		const sent = JSON.parse(inits[0]?.body as string) as Record<string, unknown>;
		expect(sent).toEqual({ turn_id: 't1', text: 'hi' }); // no conversation on first turn
	});

	it('sends the conversation back on later turns', async () => {
		const inits: (RequestInit | undefined)[] = [];
		const fetchFn = async (_url: unknown, init?: RequestInit): Promise<Response> => {
			inits.push(init);
			return fakeResponse([sseEvent('delta', 1, { text: 'ok' }), sseEvent('done', 2)]);
		};
		await streamChatTurn({
			text: 'next',
			conversationId: CONVERSATION,
			turnId: 't2',
			signal: new AbortController().signal,
			fetchFn: fetchFn as unknown as typeof fetch,
			onDelta: () => undefined,
			onConversation: () => undefined
		});
		const sent = JSON.parse(inits[0]?.body as string) as Record<string, unknown>;
		expect(sent.conversation).toBe(CONVERSATION);
	});

	it('maps an in-stream error event to a ChatApiError', async () => {
		const fetchFn = async () =>
			fakeResponse([
				sseEvent('delta', 1, { text: 'partial' }),
				sseEvent('error', 2, { code: 'provider_error', message: 'The reply failed.' })
			]);
		const error = await streamChatTurn({
			text: 'hi',
			conversationId: null,
			turnId: 't1',
			signal: new AbortController().signal,
			fetchFn: fetchFn as unknown as typeof fetch,
			onDelta: () => undefined,
			onConversation: () => undefined
		}).catch((e: unknown) => e);
		expect(error).toBeInstanceOf(ChatApiError);
		expect(error).toMatchObject({ code: 'provider_error', inStream: true });
	});

	it('maps pre-stream JSON errors without marking them in-stream', async () => {
		const fetchFn = async () =>
			errorResponse(409, 'conversation_busy', 'A reply is already in progress.');
		const error = await streamChatTurn({
			text: 'hi',
			conversationId: CONVERSATION,
			turnId: 't1',
			signal: new AbortController().signal,
			fetchFn: fetchFn as unknown as typeof fetch,
			onDelta: () => undefined,
			onConversation: () => undefined
		}).catch((e: unknown) => e);
		expect(error).toMatchObject({ code: 'conversation_busy', inStream: false });
		expect((error as Error).message).toBe('A reply is already in progress.');
	});

	it('fails when the stream ends without a terminal event', async () => {
		const fetchFn = async () => fakeResponse([sseEvent('delta', 1, { text: 'partial' })]);
		await expect(
			streamChatTurn({
				text: 'hi',
				conversationId: null,
				turnId: 't1',
				signal: new AbortController().signal,
				fetchFn: fetchFn as unknown as typeof fetch,
				onDelta: () => undefined,
				onConversation: () => undefined
			})
		).rejects.toMatchObject({ code: 'malformed_stream', inStream: true });
	});
});

describe('SseParser', () => {
	it('handles CRLF, comments, and multi-line data', () => {
		const parser = new SseParser();
		const events = parser.feed(
			': comment\r\nevent: delta\r\ndata: {"conversation":"c","turn_id":"t","seq":1,\r\ndata: "kind":"delta","text":"x"}\r\n\r\n'
		);
		expect(events).toEqual([expect.objectContaining({ kind: 'delta', text: 'x' })]);
	});
});

describe('newTurnId', () => {
	it('produces unique uuid-shaped ids', () => {
		const ids = new Set(Array.from({ length: 100 }, () => newTurnId()));
		expect(ids.size).toBe(100);
		for (const id of ids) expect(id).toMatch(/^[0-9a-f-]{36}$/);
	});
});

describe('splitFencedCode', () => {
	it('splits prose and fenced code', () => {
		expect(splitFencedCode('before\n```ts\ncode\n```\nafter')).toEqual([
			{ type: 'text', text: 'before\n' },
			{ type: 'code', text: 'code' },
			{ type: 'text', text: '\nafter' }
		]);
	});

	it('treats an unterminated fence as code (streaming)', () => {
		expect(splitFencedCode('hi\n```\npartial')).toEqual([
			{ type: 'text', text: 'hi\n' },
			{ type: 'code', text: 'partial' }
		]);
	});
});

describe('ChatController', () => {
	it('records a completed exchange', async () => {
		const fetchFn = async () =>
			fakeResponse([sseEvent('delta', 1, { text: 'hello' }), sseEvent('done', 2)]);
		const chat = new ChatController({ fetchFn: fetchFn as unknown as typeof fetch });
		expect(await chat.send('  hi there  ')).toBe(true);
		expect(chat.messages.map((m) => [m.role, m.text, m.status])).toEqual([
			['user', 'hi there', 'done'],
			['assistant', 'hello', 'done']
		]);
		expect(chat.busy).toBe(false);
		expect(chat.errorMessage).toBeNull();
	});

	it('keeps the user message and banners a pre-stream rejection', async () => {
		const fetchFn = async () =>
			errorResponse(403, 'conversation_forbidden', 'This conversation is not yours.');
		const chat = new ChatController({ fetchFn: fetchFn as unknown as typeof fetch });
		await chat.send('hi');
		expect(chat.messages.map((m) => m.role)).toEqual(['user']);
		expect(chat.errorMessage).toBe('This conversation is not yours.');
	});

	it('marks an in-stream failure on the assistant message', async () => {
		const fetchFn = async () =>
			fakeResponse([sseEvent('error', 1, { code: 'timeout', message: 'The request timed out.' })]);
		const chat = new ChatController({ fetchFn: fetchFn as unknown as typeof fetch });
		await chat.send('hi');
		expect(chat.messages[1]).toMatchObject({
			status: 'error',
			errorText: 'The request timed out.'
		});
		expect(chat.errorMessage).toBeNull();
	});

	it('stop() aborts and marks the reply cancelled, with no retry', async () => {
		const fetchFn = vi.fn((_url: unknown, init?: RequestInit) => {
			return new Promise<Response>((_resolve, reject) => {
				init?.signal?.addEventListener('abort', () => {
					reject(new DOMException('aborted', 'AbortError'));
				});
			});
		});
		const chat = new ChatController({ fetchFn: fetchFn as unknown as typeof fetch });
		const sending = chat.send('slow question');
		await vi.waitFor(() => expect(chat.busy).toBe(true));
		chat.stop();
		await sending;
		expect(chat.messages[1]).toMatchObject({ status: 'cancelled' });
		expect(fetchFn).toHaveBeenCalledTimes(1);
	});

	it('refuses a second send while busy and empty text', async () => {
		const fetchFn = vi.fn(() => new Promise<Response>(() => undefined));
		const chat = new ChatController({ fetchFn: fetchFn as unknown as typeof fetch });
		void chat.send('first');
		await vi.waitFor(() => expect(chat.busy).toBe(true));
		expect(await chat.send('second')).toBe(false);
		expect(await chat.send('   ')).toBe(false);
		expect(fetchFn).toHaveBeenCalledTimes(1);
		chat.newChat();
	});

	it('newChat forgets the conversation', async () => {
		const bodies: string[] = [];
		const fetchFn = vi.fn(async (_url: unknown, init?: RequestInit) => {
			bodies.push(String(init?.body ?? ''));
			return fakeResponse([sseEvent('delta', 1, { text: 'ok' }), sseEvent('done', 2)]);
		});
		const chat = new ChatController({ fetchFn: fetchFn as unknown as typeof fetch });
		await chat.send('one');
		await chat.send('two');
		expect(JSON.parse(bodies[1]).conversation).toBe(CONVERSATION);
		chat.newChat();
		expect(chat.messages).toEqual([]);
		await chat.send('three');
		expect(JSON.parse(bodies[2]).conversation).toBeUndefined();
	});
});
