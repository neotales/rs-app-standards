import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import AppearanceRoute from '#lib/components/appearance/AppearanceRoute.svelte';
import { PersonalBackgroundController } from '#lib/background/controller.svelte.js';
import type {
	BackgroundLoadResult,
	BackgroundStorage,
	BackgroundWriteResult
} from '#lib/background/indexeddb.js';
import type { ProcessBackgroundImageFn } from '#lib/background/image-processing.js';
import {
	clampBackgroundOpacityPercent,
	inspectBackgroundImage,
	type SavedBackground
} from '#lib/background/personal-background.js';

/** Minimal PNG header bytes (signature + IHDR + optional chunks + IDAT). */
function pngBytes(
	width: number,
	height: number,
	extraChunks: { type: string; data?: Uint8Array }[] = []
): Uint8Array {
	const bytes: number[] = [
		0x89,
		0x50,
		0x4e,
		0x47,
		0x0d,
		0x0a,
		0x1a,
		0x0a,
		0,
		0,
		0,
		13,
		0x49,
		0x48,
		0x44,
		0x52,
		(width >>> 24) & 0xff,
		(width >>> 16) & 0xff,
		(width >>> 8) & 0xff,
		width & 0xff,
		(height >>> 24) & 0xff,
		(height >>> 16) & 0xff,
		(height >>> 8) & 0xff,
		height & 0xff,
		8,
		6,
		0,
		0,
		0,
		0,
		0,
		0,
		0
	];
	for (const chunk of extraChunks) {
		const data = chunk.data ?? new Uint8Array(0);
		bytes.push(
			(data.length >>> 24) & 0xff,
			(data.length >>> 16) & 0xff,
			(data.length >>> 8) & 0xff,
			data.length & 0xff
		);
		for (const c of chunk.type) bytes.push(c.charCodeAt(0));
		bytes.push(...data, 0, 0, 0, 0);
	}
	bytes.push(0, 0, 0, 0, 0x49, 0x44, 0x41, 0x54, 0, 0, 0, 0, 0, 0, 0, 0);
	return new Uint8Array(bytes);
}

/** Minimal JPEG header bytes (SOI + optional APP0 + SOF0). */
function jpegBytes(width: number, height: number): Uint8Array {
	return new Uint8Array([
		0xff,
		0xd8,
		0xff,
		0xe0,
		0x00,
		0x10,
		0x4a,
		0x46,
		0x49,
		0x46,
		0,
		1,
		1,
		0,
		0,
		1,
		0,
		1,
		0,
		0,
		0xff,
		0xc0,
		0x00,
		0x11,
		0x08,
		(height >> 8) & 0xff,
		height & 0xff,
		(width >> 8) & 0xff,
		width & 0xff,
		0x03,
		0x01,
		0x22,
		0x00,
		0x02,
		0x11,
		0x01,
		0x03,
		0x11,
		0x01
	]);
}

/** Minimal WebP bytes with one chunk of the given fourCC and payload. */
function webpBytes(fourCc: string, payload: number[]): Uint8Array {
	const body: number[] = [0x57, 0x45, 0x42, 0x50];
	for (const c of fourCc) body.push(c.charCodeAt(0));
	body.push(payload.length & 0xff, (payload.length >> 8) & 0xff, 0, 0, ...payload);
	if (payload.length % 2 === 1) body.push(0);
	const riff: number[] = [0x52, 0x49, 0x46, 0x46];
	riff.push(body.length & 0xff, (body.length >> 8) & 0xff, 0, 0);
	return new Uint8Array([...riff, ...body]);
}

/** VP8X payload: flags byte + reserved + 24-bit LE (size-1) pairs. */
function vp8xPayload(flags: number, width: number, height: number): number[] {
	const w = width - 1;
	const h = height - 1;
	return [
		flags,
		0,
		0,
		0,
		w & 0xff,
		(w >> 8) & 0xff,
		(w >> 16) & 0xff,
		h & 0xff,
		(h >> 8) & 0xff,
		(h >> 16) & 0xff
	];
}

/** In-memory storage with injectable failures. */
class MemoryStorage implements BackgroundStorage {
	record: SavedBackground | null = null;
	failSave = false;
	failDelete = false;

	async load(): Promise<BackgroundLoadResult> {
		return { ok: true, record: this.record };
	}

	async save(record: SavedBackground): Promise<BackgroundWriteResult> {
		if (this.failSave) return { ok: false, unavailable: false };
		this.record = record;
		return { ok: true };
	}

	async deleteSaved(): Promise<BackgroundWriteResult> {
		if (this.failDelete) return { ok: false, unavailable: false };
		this.record = null;
		return { ok: true };
	}
}

const REVOKED: string[] = [];
let urlCounter = 0;

/** Fake processor: accepts the header-checked file, returns a fresh blob. */
const fakeProcessor: ProcessBackgroundImageFn = async () => ({
	ok: true,
	image: {
		blob: new Blob([new Uint8Array([1, 2, 3])], { type: 'image/webp' }),
		format: 'webp',
		width: 640,
		height: 480
	}
});

function makeController(storage: MemoryStorage, maxInputBytes?: number) {
	return new PersonalBackgroundController({
		storage,
		processImage: fakeProcessor,
		createObjectUrl: () => `blob:fake-${(urlCounter += 1)}`,
		revokeObjectUrl: (url) => REVOKED.push(url),
		...(maxInputBytes === undefined ? {} : { maxInputBytes })
	});
}

function pngFile(width = 800, height = 600): File {
	return new File([pngBytes(width, height) as BlobPart], 'photo.png', { type: 'image/png' });
}

afterEach(() => {
	cleanup();
	REVOKED.length = 0;
	vi.restoreAllMocks();
});

describe('inspectBackgroundImage', () => {
	it('accepts PNG, JPEG, and WebP still images with their dimensions', () => {
		expect(inspectBackgroundImage(pngBytes(800, 600))).toEqual({
			ok: true,
			format: 'png',
			width: 800,
			height: 600
		});
		expect(inspectBackgroundImage(jpegBytes(1024, 768))).toEqual({
			ok: true,
			format: 'jpeg',
			width: 1024,
			height: 768
		});
		expect(inspectBackgroundImage(webpBytes('VP8X', vp8xPayload(0, 1920, 1080)))).toEqual({
			ok: true,
			format: 'webp',
			width: 1920,
			height: 1080
		});
	});

	it('rejects animated WebP and APNG before decoding', () => {
		// VP8X animation flag.
		expect(inspectBackgroundImage(webpBytes('VP8X', vp8xPayload(0x02, 100, 100)))).toEqual({
			ok: false,
			reason: 'animated-image'
		});
		// ANIM chunk before any image chunk.
		expect(inspectBackgroundImage(webpBytes('ANIM', [0, 0, 0, 0, 0, 0]))).toEqual({
			ok: false,
			reason: 'animated-image'
		});
		// APNG: acTL before IDAT.
		expect(
			inspectBackgroundImage(pngBytes(100, 100, [{ type: 'acTL', data: new Uint8Array(8) }]))
		).toEqual({ ok: false, reason: 'animated-image' });
	});

	it('rejects SVG, GIF, truncated, and oversized inputs by header', () => {
		const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>');
		expect(inspectBackgroundImage(svg)).toEqual({ ok: false, reason: 'unsupported-format' });
		const gif = new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 1, 0, 1, 0, 0, 0]);
		expect(inspectBackgroundImage(gif)).toEqual({ ok: false, reason: 'unsupported-format' });
		expect(inspectBackgroundImage(new Uint8Array([0x89, 0x50, 0x4e]))).toEqual({
			ok: false,
			reason: 'invalid-image'
		});
		expect(inspectBackgroundImage(pngBytes(5000, 100))).toEqual({
			ok: false,
			reason: 'dimensions-too-large'
		});
		expect(inspectBackgroundImage(pngBytes(4096, 4096))).toEqual({
			ok: false,
			reason: 'too-many-pixels'
		});
		expect(inspectBackgroundImage(pngBytes(10, 10), 8)).toEqual({
			ok: false,
			reason: 'too-many-bytes'
		});
	});

	it('clamps opacity to 0–30 with the subtle default for junk input', () => {
		expect(clampBackgroundOpacityPercent(-5)).toBe(0);
		expect(clampBackgroundOpacityPercent(45)).toBe(30);
		expect(clampBackgroundOpacityPercent(12.6)).toBe(13);
		expect(clampBackgroundOpacityPercent(Number.NaN)).toBe(10);
		expect(clampBackgroundOpacityPercent('loud')).toBe(10);
	});
});

describe('personal background CSS invariants', () => {
	it('keeps every text-bearing surface opaque; wallpaper only in decorative space', () => {
		const css = readFileSync(join(process.cwd(), 'src/app.css'), 'utf8');
		const start = css.indexOf('Personal background (shell-owned');
		const end = css.indexOf('Placeholder ink:', start);
		expect(start).toBeGreaterThan(-1);
		expect(end).toBeGreaterThan(start);
		const block = css.slice(start, end);
		// No translucent mixing anywhere in the personal-background rules:
		// the editor surface must keep its opaque inline palette colour.
		expect(block).not.toContain('color-mix');
		expect(block).not.toContain('transparent');
		expect(block).not.toContain("[data-vael-part='editor-surface']");
		// Critical panels are pinned to opaque token backgrounds.
		for (const part of ['app-header', 'status', 'view-panel', 'work-panel', 'navigator-panel']) {
			expect(block, part).toContain(`[data-vael-part='${part}']`);
		}
		expect(block).toContain('background: var(--vael-bg-canvas) !important');
		// The image shows only in the decorative frame/gaps around panels.
		expect(block).toContain("[data-vael-part='content']");
		expect(block).toContain("[data-vael-part='workspace']");
	});
});

describe('PersonalBackgroundController', () => {
	it('shows a chosen image in this tab only until explicitly saved', async () => {
		const storage = new MemoryStorage();
		const controller = makeController(storage);
		expect(await controller.chooseFile(pngFile())).toBe(true);
		expect(controller.origin).toBe('tab-only');
		expect(controller.objectUrl).not.toBeNull();
		expect(storage.record).toBeNull();

		expect(await controller.save()).toBe(true);
		expect(controller.origin).toBe('saved');
		expect(storage.record?.opacityPercent).toBe(10);

		// Strength change after save is an unsaved change; reset restores.
		controller.setOpacityPercent(25);
		expect(controller.origin).toBe('changed');
		controller.resetToSaved();
		expect(controller.origin).toBe('saved');
		expect(controller.opacityPercent).toBe(10);
	});

	it('returns to saved after replacing the image and saving again', async () => {
		const storage = new MemoryStorage();
		const controller = makeController(storage);
		await controller.chooseFile(pngFile());
		expect(await controller.save()).toBe(true);
		expect(controller.origin).toBe('saved');

		// Replacement makes it 'changed'; saving the replacement must
		// flip back even though no other tracked value changes.
		await controller.chooseFile(pngFile(200, 200));
		expect(controller.origin).toBe('changed');
		expect(await controller.save()).toBe(true);
		expect(controller.origin).toBe('saved');
		expect(storage.record).not.toBeNull();
	});

	it('keeps the shown image and reports generically on a rejected file', async () => {
		const controller = makeController(new MemoryStorage());
		expect(await controller.chooseFile(pngFile())).toBe(true);
		const shownUrl = controller.objectUrl;
		const svg = new File(['<svg></svg>'], 'sneaky.png', { type: 'image/png' });
		expect(await controller.chooseFile(svg)).toBe(false);
		expect(controller.error).toContain('PNG, JPEG, or WebP');
		expect(controller.error).not.toContain('sneaky');
		expect(controller.objectUrl).toBe(shownUrl);
	});

	it('rejects an oversized file before reading it, and revokes replaced URLs', async () => {
		const controller = makeController(new MemoryStorage(), 16);
		expect(await controller.chooseFile(pngFile())).toBe(false);
		expect(controller.error).toContain('8 MB');
		expect(controller.blob).toBeNull();

		const roomy = makeController(new MemoryStorage());
		await roomy.chooseFile(pngFile());
		const firstUrl = roomy.objectUrl;
		await roomy.chooseFile(pngFile(200, 200));
		expect(REVOKED).toContain(firstUrl);
	});

	it('reports a failed save honestly and keeps the tab-only image', async () => {
		const storage = new MemoryStorage();
		storage.failSave = true;
		const controller = makeController(storage);
		await controller.chooseFile(pngFile());
		expect(await controller.save()).toBe(false);
		expect(controller.error).toContain('tab only');
		expect(controller.origin).toBe('tab-only');
		expect(controller.hasSavedRecord).toBe(false);
	});

	it('restores the saved record on load, then deletes it for good', async () => {
		const storage = new MemoryStorage();
		const savedBlob = new Blob([new Uint8Array([9])], { type: 'image/png' });
		storage.record = { blob: savedBlob, opacityPercent: 18, format: 'png', width: 10, height: 10 };
		const controller = makeController(storage);
		await controller.load();
		expect(controller.origin).toBe('saved');
		expect(controller.opacityPercent).toBe(18);

		await controller.remove();
		expect(controller.blob).toBeNull();
		expect(controller.opacityPercent).toBe(10);
		expect(controller.hasSavedRecord).toBe(false);
		expect(storage.record).toBeNull();
		expect(controller.error).toBeNull();
	});

	it('says plainly when deletion fails, so the saved image may return', async () => {
		const storage = new MemoryStorage();
		storage.record = {
			blob: new Blob([new Uint8Array([9])], { type: 'image/png' }),
			opacityPercent: 12,
			format: 'png',
			width: 10,
			height: 10
		};
		storage.failDelete = true;
		const controller = makeController(storage);
		await controller.load();
		await controller.remove();
		expect(controller.blob).toBeNull();
		expect(controller.hasSavedRecord).toBe(true);
		expect(controller.error).toContain('come back after a reload');
		expect(storage.record).not.toBeNull();
	});
});

describe('AppearanceRoute background section', () => {
	it('offers the picker, limits, sharing notice, and a tab-only status', async () => {
		const controller = makeController(new MemoryStorage());
		render(AppearanceRoute, { props: { personalBackground: controller } });
		expect(screen.getByRole('heading', { name: 'Background' })).toBeTruthy();
		expect(screen.getByText(/Anyone who uses this profile/)).toBeTruthy();
		expect(screen.getByText(/up to 8 MB/)).toBeTruthy();
		expect(screen.getByText('No background chosen.')).toBeTruthy();
		const input = document.getElementById('background-file-input') as HTMLInputElement;
		expect(input.accept).toBe('image/png,image/jpeg,image/webp');

		await fireEvent.change(input, { target: { files: [pngFile()] } });
		expect(await screen.findByText(/Showing in this tab only/)).toBeTruthy();
		expect(screen.getByText('Replace image')).toBeTruthy();
		expect(document.querySelector('[data-vael-part="background-preview"]')).toBeTruthy();
	});

	it('explains a hidden backdrop without disabling the choice', async () => {
		const controller = makeController(new MemoryStorage());
		render(AppearanceRoute, {
			props: { personalBackground: controller, personalBackgroundSuppressedReason: 'high-contrast' }
		});
		expect(await screen.findByText(/high-contrast theme is in use/)).toBeTruthy();
		expect(screen.getByRole('button', { name: /Choose image/ })).toBeTruthy();
	});
});
