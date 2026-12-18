import { cleanup, fireEvent, render, screen, within } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ChatRoute from '#lib/components/chat/ChatRoute.svelte';
import { ChatController } from '#lib/chat/controller.svelte.js';
import {
	CHAT_HISTORY_LIMITS,
	deriveConversationTitle,
	loadHistory,
	loadHistoryChoice,
	saveHistory,
	saveHistoryChoice,
	trimMessages,
	type StoredConversation
} from '#lib/chat/history.js';
import { splitMessageSegments } from '#lib/chat/render.js';

const CONVERSATION = 'chat_0123456789abcdef0123456789abcdef';
const SERVER_KEY = 'app-standards:sample-workspace:chat-history:server:v1';
const LOCAL_KEY = 'app-standards:sample-workspace:chat-history:local:v1';

function sseEvent(kind: 'delta' | 'done' | 'error', seq: number, extra: object = {}): string {
	return `event: ${kind}\ndata: ${JSON.stringify({ conversation: CONVERSATION, turn_id: 't1', seq, kind, ...extra })}\n\n`;
}

function fakeResponse(chunks: string[]): Response {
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

function errorResponse(status: number, code: string, message: string): Response {
	return {
		ok: false,
		status,
		headers: new Headers(),
		body: null,
		json: async () => ({ error: { code, message } })
	} as unknown as Response;
}

function conversation(
	id: string,
	updatedAt: number,
	messageCount = 2,
	text = 'hello'
): StoredConversation {
	return {
		id,
		title: `Chat ${id}`,
		mode: 'server',
		createdAt: updatedAt - 10,
		updatedAt,
		messages: Array.from({ length: messageCount }, (_, index) => ({
			id: `${id}-m${index}`,
			role: index % 2 === 0 ? 'user' : 'assistant',
			text: index % 2 === 0 ? text : 'reply',
			status: 'done' as const,
			createdAt: updatedAt - 10 + index
		}))
	};
}

beforeEach(() => {
	localStorage.clear();
});

afterEach(() => {
	cleanup();
	localStorage.clear();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

describe('chat history store', () => {
	it('round-trips per mode under separate keys and never stores provider ids', () => {
		const serverChat = conversation('c-server', 2000);
		const localChat = { ...conversation('c-local', 3000), mode: 'local' as const };
		expect(saveHistory('server', [serverChat])).toBeNull();
		expect(saveHistory('local', [localChat])).toBeNull();

		expect(loadHistory('server').conversations.map((c) => c.id)).toEqual(['c-server']);
		expect(loadHistory('local').conversations.map((c) => c.id)).toEqual(['c-local']);
		const raw = localStorage.getItem(SERVER_KEY) ?? '';
		expect(JSON.parse(raw).version).toBe(1);
		expect(raw).not.toContain(CONVERSATION);
		expect(raw).not.toContain('turn_id');
	});

	it('records the per-mode choice before anything is saved', () => {
		expect(loadHistoryChoice('server')).toBeNull();
		expect(saveHistoryChoice('server', 'ephemeral')).toBeNull();
		expect(loadHistoryChoice('server')).toBe('ephemeral');
		expect(loadHistoryChoice('local')).toBeNull();
	});

	it('surfaces corrupt and unknown-version storage instead of throwing', () => {
		localStorage.setItem(SERVER_KEY, '{not json');
		const corrupt = loadHistory('server');
		expect(corrupt.conversations).toEqual([]);
		expect(corrupt.error).toBeTruthy();

		localStorage.setItem(
			SERVER_KEY,
			JSON.stringify({ version: 99, mode: 'server', conversations: [] })
		);
		expect(loadHistory('server').error).toBeTruthy();
	});

	it('sanitizes on load: streaming becomes interrupted, junk is dropped, text is capped', () => {
		localStorage.setItem(
			SERVER_KEY,
			JSON.stringify({
				version: 1,
				mode: 'server',
				conversations: [
					{
						id: 'c1',
						title: 'Kept',
						createdAt: 10,
						updatedAt: 20,
						messages: [
							{ id: 'm1', role: 'user', text: 'x'.repeat(9000), status: 'done', createdAt: 10 },
							{ id: 'm2', role: 'assistant', text: 'partial', status: 'streaming', createdAt: 11 },
							{ id: 'm3', role: 'system', text: 'junk', status: 'done', createdAt: 12 },
							{ id: 'm4', role: 'assistant', text: 42, status: 'done', createdAt: 13 },
							{
								id: 'm5',
								role: 'assistant',
								text: 'boom',
								status: 'error',
								errorText: 'no',
								createdAt: 14
							},
							'not a message'
						]
					},
					{ id: 'c2', title: 'Empty after sanitize', createdAt: 1, updatedAt: 2, messages: [] },
					'not a conversation'
				]
			})
		);
		const loaded = loadHistory('server');
		expect(loaded.error).toBeNull();
		expect(loaded.conversations).toHaveLength(1);
		const messages = loaded.conversations[0]?.messages ?? [];
		expect(messages.map((m) => m.id)).toEqual(['m1', 'm2', 'm5']);
		expect(messages[0]?.text).toHaveLength(CHAT_HISTORY_LIMITS.maxMessageChars);
		expect(messages[1]?.status).toBe('interrupted');
		expect(messages[2]?.errorText).toBe('no');
		// A stored mode field cannot smuggle a conversation across modes.
		expect(loaded.conversations[0]?.mode).toBe('server');
	});

	it('enforces conversation, message, and byte bounds on save', () => {
		const many = Array.from({ length: 25 }, (_, i) => conversation(`c${i}`, 1000 + i));
		expect(saveHistory('server', many)).toBeNull();
		const loaded = loadHistory('server');
		expect(loaded.conversations).toHaveLength(CHAT_HISTORY_LIMITS.maxConversations);
		expect(loaded.conversations[0]?.id).toBe('c24'); // newest kept

		const long = Array.from({ length: 60 }, (_, i) =>
			conversation(`big${i}`, 5000 + i, 2, 'y'.repeat(8000))
		);
		expect(saveHistory('server', long)).toBeNull();
		const raw = localStorage.getItem(SERVER_KEY) ?? '';
		expect(new TextEncoder().encode(raw).length).toBeLessThanOrEqual(
			CHAT_HISTORY_LIMITS.maxStoredBytes
		);
		expect(loadHistory('server').conversations.length).toBeGreaterThan(0);
	});

	it('returns a safe error when storage denies writes, and keeps working in memory', () => {
		const denied = {
			getItem: () => null,
			setItem: () => {
				throw new Error('quota');
			},
			removeItem: () => undefined
		};
		expect(saveHistory('server', [conversation('c1', 100)], denied)).toBeTruthy();
		expect(saveHistoryChoice('server', 'save', denied)).toBeTruthy();
		expect(loadHistory('server', denied).conversations).toEqual([]);
	});

	it('trims oldest pairs first and derives titles', () => {
		const messages = Array.from({ length: 6 }, (_, i) => ({
			id: `m${i}`,
			role: i % 2 === 0 ? 'user' : 'assistant',
			text: 't',
			status: 'done' as const,
			createdAt: i
		}));
		expect(trimMessages(messages, 4).map((m) => m.id)).toEqual(['m2', 'm3', 'm4', 'm5']);
		expect(deriveConversationTitle('  hello\n  there  ')).toBe('hello there');
		expect(deriveConversationTitle('')).toBe('New chat');
		expect(deriveConversationTitle('a'.repeat(80))).toHaveLength(60);
	});

	it('splits fenced code with its language and keeps everything else literal', () => {
		expect(splitMessageSegments('before\n```ts\nconst x = 1;\n```\nafter')).toEqual([
			{ type: 'text', text: 'before\n' },
			{ type: 'code', text: 'const x = 1;', lang: 'ts' },
			{ type: 'text', text: '\nafter' }
		]);
		const hostile = '<img src=x onerror=alert(1)>\n```<script>\ncode\n```';
		const segments = splitMessageSegments(hostile);
		expect(segments[0]).toEqual({ type: 'text', text: '<img src=x onerror=alert(1)>\n' });
		expect(segments[1]).toMatchObject({ type: 'code', lang: 'text' });
	});
});

describe('ChatController local demo engine', () => {
	it('answers from the bundled files with no fetch at all', async () => {
		const fetchFn = vi.fn(async () => {
			throw new Error('must not fetch');
		});
		const chat = new ChatController({
			engine: 'local',
			fetchFn: fetchFn as unknown as typeof fetch,
			localIntervalMs: 1,
			localWordsPerTick: 50
		});
		expect(await chat.send('How does literal search work in this notebook?')).toBe(true);
		expect(chat.messages.map((m) => [m.role, m.status])).toEqual([
			['user', 'done'],
			['assistant', 'done']
		]);
		expect(chat.messages[1]?.text).toContain('Search is literal');
		expect(chat.messages[1]?.text).toContain('README.md:');
		expect(fetchFn).not.toHaveBeenCalled();
	});

	it('stop keeps the partial local answer and retry finishes it by user action', async () => {
		const chat = new ChatController({
			engine: 'local',
			localIntervalMs: 20,
			localWordsPerTick: 1
		});
		const sending = chat.send('How does literal search work in this notebook?');
		await vi.waitFor(() => expect(chat.busy).toBe(true));
		await vi.waitFor(() => expect(chat.messages[1]?.text.length ?? 0).toBeGreaterThan(0));
		chat.stop();
		await sending;
		expect(chat.messages[1]).toMatchObject({ status: 'cancelled' });
		expect(chat.messages[1]?.text.length).toBeGreaterThan(0);
		expect(chat.canRetry).toBe(true);

		expect(chat.retryLast()).toBe(true);
		await vi.waitFor(() => expect(chat.busy).toBe(false));
		expect(chat.messages.filter((m) => m.role === 'user')).toHaveLength(1);
		expect(chat.messages[1]).toMatchObject({ status: 'done' });
		expect(chat.messages[1]?.text).toContain('Search is literal');
	});

	it('surfaces a local builder failure generically and retries to success', async () => {
		let attempts = 0;
		const chat = new ChatController({
			engine: 'local',
			localIntervalMs: 1,
			localWordsPerTick: 50,
			buildLocalAnswerFn: (prompt) => {
				attempts += 1;
				if (attempts === 1) throw new Error(`internal detail about ${prompt}`);
				return {
					body: 'Recovered answer.',
					sources: [],
					code: null,
					followUps: [],
					kind: 'help' as const
				};
			}
		});
		await chat.send('secret prompt words');
		expect(chat.messages[1]).toMatchObject({ status: 'error' });
		expect(chat.messages[1]?.errorText).not.toContain('secret prompt words');
		expect(chat.retryLast()).toBe(true);
		await vi.waitFor(() => expect(chat.busy).toBe(false));
		expect(chat.messages[1]).toMatchObject({ status: 'done', text: 'Recovered answer.' });
		expect(attempts).toBe(2);
	});
});

describe('ChatController server retry (user action only)', () => {
	it('retries a pre-stream rejection without duplicating the user message or replaying ids', async () => {
		const bodies: Record<string, string>[] = [];
		let calls = 0;
		const fetchFn = vi.fn(async (_url: unknown, init?: RequestInit) => {
			calls += 1;
			bodies.push(JSON.parse(String(init?.body)) as Record<string, string>);
			if (calls === 1) return errorResponse(409, 'busy', 'A reply is already in progress.');
			return fakeResponse([sseEvent('delta', 1, { text: 'recovered' }), sseEvent('done', 2)]);
		});
		const chat = new ChatController({ fetchFn: fetchFn as unknown as typeof fetch });
		await chat.send('retry me');
		expect(chat.messages.map((m) => m.role)).toEqual(['user']);
		expect(chat.errorMessage).toBe('A reply is already in progress.');
		expect(chat.canRetry).toBe(true);
		expect(fetchFn).toHaveBeenCalledTimes(1); // no automatic retry

		expect(chat.retryLast()).toBe(true);
		await vi.waitFor(() => expect(chat.busy).toBe(false));
		expect(fetchFn).toHaveBeenCalledTimes(2);
		expect(chat.messages.map((m) => [m.role, m.text])).toEqual([
			['user', 'retry me'],
			['assistant', 'recovered']
		]);
		expect(bodies[0]?.conversation).toBeUndefined();
		expect(bodies[1]?.conversation).toBeUndefined();
		expect(bodies[1]?.turn_id).not.toBe(bodies[0]?.turn_id);
	});

	it('retries an in-stream failure into the same assistant placeholder', async () => {
		let calls = 0;
		const fetchFn = vi.fn(async () => {
			calls += 1;
			if (calls === 1) {
				return fakeResponse([
					sseEvent('delta', 1, { text: 'partial' }),
					sseEvent('error', 2, { code: 'timeout', message: 'The request timed out.' })
				]);
			}
			return fakeResponse([sseEvent('delta', 1, { text: 'full reply' }), sseEvent('done', 2)]);
		});
		const chat = new ChatController({ fetchFn: fetchFn as unknown as typeof fetch });
		await chat.send('question');
		expect(chat.messages[1]).toMatchObject({ status: 'error', text: 'partial' });
		expect(chat.retryLast()).toBe(true);
		await vi.waitFor(() => expect(chat.busy).toBe(false));
		expect(calls).toBe(2);
		expect(chat.messages.map((m) => m.role)).toEqual(['user', 'assistant']);
		expect(chat.messages[1]).toMatchObject({ status: 'done', text: 'full reply' });
	});
});

describe('ChatController persistence', () => {
	it('writes nothing before the choice, then saves without provider or turn ids', async () => {
		const bodies: Record<string, string>[] = [];
		const fetchFn = async (_url: unknown, init?: RequestInit) => {
			bodies.push(JSON.parse(String(init?.body)) as Record<string, string>);
			return fakeResponse([sseEvent('delta', 1, { text: 'hello there' }), sseEvent('done', 2)]);
		};
		const chat = new ChatController({ fetchFn: fetchFn as unknown as typeof fetch });
		chat.configure('server');
		expect(chat.historyChoice).toBeNull();
		await chat.send('first question');
		expect(localStorage.getItem(SERVER_KEY)).toBeNull();

		expect(chat.setHistoryChoice('save')).toBe(true);
		const raw = localStorage.getItem(SERVER_KEY) ?? '';
		expect(raw).toContain('first question');
		expect(raw).toContain('hello there');
		expect(raw).not.toContain(CONVERSATION);
		expect(raw).not.toContain(bodies[0]?.turn_id ?? 'missing-turn-id');
	});

	it('ephemeral choice keeps everything in memory across sends', async () => {
		const chat = new ChatController({ engine: 'local', localIntervalMs: 1, localWordsPerTick: 50 });
		chat.configure('static');
		chat.setHistoryChoice('ephemeral');
		await chat.send('hello');
		expect(chat.messages).toHaveLength(2);
		expect(localStorage.getItem(LOCAL_KEY)).toBeNull();
		const reloaded = new ChatController({ engine: 'local' });
		reloaded.configure('static');
		expect(reloaded.historyChoice).toBe('ephemeral');
		expect(reloaded.messages).toEqual([]);
	});

	it('loads a saved server transcript as restored and starts new on send', async () => {
		const bodies: Record<string, string>[] = [];
		const fetchFn = vi.fn(async (_url: unknown, init?: RequestInit) => {
			bodies.push(JSON.parse(String(init?.body)) as Record<string, string>);
			return fakeResponse([sseEvent('delta', 1, { text: 'reply' }), sseEvent('done', 2)]);
		});
		const first = new ChatController({ fetchFn: fetchFn as unknown as typeof fetch });
		first.configure('server');
		first.setHistoryChoice('save');
		await first.send('original question');
		const originalId = first.activeId;

		const reloaded = new ChatController({ fetchFn: fetchFn as unknown as typeof fetch });
		reloaded.configure('server');
		expect(reloaded.activeId).toBe(originalId);
		expect(reloaded.isRestoredTranscript).toBe(true);
		expect(reloaded.messages.map((m) => m.text)).toEqual(['original question', 'reply']);

		await reloaded.send('follow up text');
		// A new local conversation; the saved transcript is untouched, and
		// the new server turn carries no stored conversation id.
		expect(reloaded.activeId).not.toBe(originalId);
		expect(reloaded.conversations).toHaveLength(2);
		expect(bodies[1]?.conversation).toBeUndefined();
		expect(bodies[1]?.text).toBe('follow up text');
		const kept = reloaded.conversations.find((c) => c.id === originalId);
		expect(kept?.messages.map((m) => m.text)).toEqual(['original question', 'reply']);
	});

	it('marks a mid-stream reload as interrupted and retries in place (local)', async () => {
		const chat = new ChatController({
			engine: 'local',
			localIntervalMs: 30,
			localWordsPerTick: 1
		});
		chat.configure('static');
		chat.setHistoryChoice('save');
		const sending = chat.send('How does literal search work in this notebook?');
		await vi.waitFor(() => expect(chat.busy).toBe(true));
		// Let the throttled during-stream write land, then "reload".
		await new Promise((resolve) => setTimeout(resolve, 350));
		const raw = localStorage.getItem(LOCAL_KEY) ?? '';
		expect(raw).toContain('interrupted');

		const reloaded = new ChatController({
			engine: 'local',
			localIntervalMs: 1,
			localWordsPerTick: 50
		});
		reloaded.configure('static');
		expect(reloaded.messages[1]?.status).toBe('interrupted');
		expect(reloaded.messages[1]?.text.length ?? 0).toBeGreaterThan(0);

		chat.stop();
		await sending;

		// The reloaded interrupted reply offers a user-action retry that
		// completes the same conversation.
		expect(reloaded.canRetry).toBe(true);
		expect(reloaded.retryLast()).toBe(true);
		await vi.waitFor(() => expect(reloaded.busy).toBe(false));
		expect(reloaded.messages[1]).toMatchObject({ status: 'done' });
		expect(reloaded.messages[1]?.text).toContain('Search is literal');
		expect(reloaded.messages.filter((m) => m.role === 'user')).toHaveLength(1);
	});

	it('keeps conversations separate per mode and clears only the current mode', async () => {
		const local = new ChatController({
			engine: 'local',
			localIntervalMs: 1,
			localWordsPerTick: 50
		});
		local.configure('static');
		local.setHistoryChoice('save');
		await local.send('local question');

		const server = new ChatController({ engine: 'server' });
		server.configure('server');
		server.setHistoryChoice('save');
		server.conversations[0]!.messages.push({
			id: 'm-seed',
			role: 'user',
			text: 'seed',
			status: 'done',
			createdAt: 1
		});
		server.setHistoryChoice('save'); // persists the seeded in-memory list

		expect(loadHistory('local').conversations).toHaveLength(1);
		expect(loadHistory('server').conversations).toHaveLength(1);

		expect(server.clearConversations()).toBe(true);
		expect(loadHistory('server').conversations).toEqual([]);
		expect(loadHistory('local').conversations).toHaveLength(1);
		expect(server.messages).toEqual([]);
	});

	it('renames, deletes, and preserves per-conversation drafts', async () => {
		const chat = new ChatController({ engine: 'local', localIntervalMs: 1, localWordsPerTick: 50 });
		chat.configure('static');
		chat.setHistoryChoice('save');
		await chat.send('first topic');
		const firstId = chat.activeId ?? '';
		chat.setDraft('draft for first');

		expect(chat.renameConversation(firstId, '  Renamed chat  ')).toBe(true);
		expect(chat.activeConversation?.title).toBe('Renamed chat');
		expect(chat.renameConversation(firstId, '   ')).toBe(false);

		expect(chat.newConversation()).toBe(true);
		expect(chat.draft).toBe('');
		chat.setDraft('draft for second');
		expect(chat.selectConversation(firstId)).toBe(true);
		expect(chat.draft).toBe('draft for first');

		expect(chat.deleteConversation(firstId)).toBe(true);
		expect(chat.conversations.some((c) => c.id === firstId)).toBe(false);
		expect(chat.selectConversation(firstId)).toBe(false);
		expect(loadHistory('local').conversations.some((c) => c.title === 'Renamed chat')).toBe(false);
	});

	it('surfaces a denied-storage save without losing the conversation', async () => {
		const denied = {
			getItem: () => null,
			setItem: () => {
				throw new Error('denied');
			},
			removeItem: () => undefined
		};
		const chat = new ChatController({
			engine: 'local',
			storage: denied,
			localIntervalMs: 1,
			localWordsPerTick: 50
		});
		chat.configure('static');
		expect(chat.setHistoryChoice('save')).toBe(false);
		expect(chat.storageError).toBeTruthy();
		await chat.send('kept in memory');
		expect(chat.messages.map((m) => m.text)).toContain('kept in memory');
		expect(chat.storageError).toBeTruthy();
	});
});

describe('chat pane history flows', () => {
	function renderStatic(chat: ChatController) {
		return render(ChatRoute, { props: { chat, mode: 'static' as const } });
	}

	it('shows the save notice before storage, then persists after the choice', async () => {
		const chat = new ChatController({ engine: 'local', localIntervalMs: 1, localWordsPerTick: 50 });
		renderStatic(chat);
		expect(screen.getByText(/Nothing is stored until you choose/)).toBeTruthy();
		const composer = screen.getByLabelText('Chat message') as HTMLTextAreaElement;
		await fireEvent.input(composer, { target: { value: 'hello' } });
		await fireEvent.keyDown(composer, { key: 'Enter' });
		await vi.waitFor(() => expect(chat.busy).toBe(false));
		expect(localStorage.getItem(LOCAL_KEY)).toBeNull();

		await fireEvent.click(screen.getByRole('button', { name: 'Save in this browser' }));
		expect(localStorage.getItem(LOCAL_KEY)).toContain('hello');
		expect(screen.getByText(/History is saved in this browser only/)).toBeTruthy();
	});

	it('keeps the session private when the user declines saving', async () => {
		const chat = new ChatController({ engine: 'local', localIntervalMs: 1, localWordsPerTick: 50 });
		renderStatic(chat);
		await fireEvent.click(screen.getByRole('button', { name: 'Keep private — don’t save' }));
		expect(screen.getByText(/Private session: conversations live in memory only/)).toBeTruthy();

		const composer = screen.getByLabelText('Chat message') as HTMLTextAreaElement;
		await fireEvent.input(composer, { target: { value: 'hello' } });
		await fireEvent.keyDown(composer, { key: 'Enter' });
		await vi.waitFor(() => expect(chat.busy).toBe(false));
		expect(chat.messages).toHaveLength(2);
		expect(localStorage.getItem(LOCAL_KEY)).toBeNull();
	});

	it('renames and deletes from the sidebar with confirmation, then clears all', async () => {
		const chat = new ChatController({ engine: 'local', localIntervalMs: 1, localWordsPerTick: 50 });
		chat.configure('static');
		chat.setHistoryChoice('save');
		await chat.send('sidebar topic');
		renderStatic(chat);

		await fireEvent.click(
			screen.getByRole('button', { name: 'Rename conversation sidebar topic' })
		);
		const nameInput = screen.getByLabelText('Conversation name') as HTMLInputElement;
		await fireEvent.input(nameInput, { target: { value: 'Better name' } });
		await fireEvent.click(screen.getByRole('button', { name: 'Save name' }));
		expect(chat.activeConversation?.title).toBe('Better name');

		await fireEvent.click(screen.getByRole('button', { name: 'Delete conversation Better name' }));
		const dialog = await screen.findByRole('alertdialog');
		await fireEvent.click(within(dialog).getByRole('button', { name: 'Delete conversation' }));
		await vi.waitFor(() => expect(chat.messages).toEqual([]));
		expect(loadHistory('local').conversations).toEqual([]);

		// Seed again, then clear-all through its own confirmation.
		await chat.send('second topic');
		await fireEvent.click(screen.getByRole('button', { name: 'Clear all conversations' }));
		const clearDialog = await screen.findByRole('alertdialog');
		await fireEvent.click(
			within(clearDialog).getByRole('button', { name: 'Clear all conversations' })
		);
		await vi.waitFor(() => expect(chat.messages).toEqual([]));
		expect(localStorage.getItem(LOCAL_KEY)).toBeNull();
	});

	it('preserves the composer draft across unmount and remount (route change)', async () => {
		const chat = new ChatController({ engine: 'local' });
		const first = renderStatic(chat);
		const composer = screen.getByLabelText('Chat message') as HTMLTextAreaElement;
		await fireEvent.input(composer, { target: { value: 'unfinished thought' } });
		first.unmount();
		cleanup();

		renderStatic(chat);
		expect((screen.getByLabelText('Chat message') as HTMLTextAreaElement).value).toBe(
			'unfinished thought'
		);
	});

	it('opens conversations in a sheet on narrow layouts', async () => {
		const chat = new ChatController({ engine: 'local' });
		renderStatic(chat);
		await fireEvent.click(screen.getByRole('button', { name: 'Open conversations' }));
		const sheet = document.querySelector('[data-slot="sheet-content"]');
		expect(sheet).toBeTruthy();
		expect(within(sheet as HTMLElement).getByText('New chat')).toBeTruthy();
	});

	it('server banner offers Try again after a pre-stream rejection', async () => {
		let calls = 0;
		const fetchFn = vi.fn(async () => {
			calls += 1;
			if (calls === 1) return errorResponse(409, 'busy', 'A reply is already in progress.');
			return fakeResponse([sseEvent('delta', 1, { text: 'after retry' }), sseEvent('done', 2)]);
		});
		vi.stubGlobal('fetch', fetchFn);
		const chat = new ChatController({ fetchFn: fetchFn as unknown as typeof fetch });
		render(ChatRoute, { props: { chat, mode: 'server' as const } });
		const composer = screen.getByLabelText('Chat message') as HTMLTextAreaElement;
		await vi.waitFor(() => expect(document.activeElement).toBe(composer));
		await fireEvent.input(composer, { target: { value: 'retry please' } });
		await fireEvent.keyDown(composer, { key: 'Enter' });
		const retry = await screen.findByRole('button', { name: 'Try again' });
		await fireEvent.click(retry);
		expect(await screen.findByText('after retry')).toBeTruthy();
		expect(calls).toBe(2);
		expect(chat.messages.filter((m) => m.role === 'user')).toHaveLength(1);
	});
});
