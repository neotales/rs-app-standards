/**
 * Personal background images: pure bounds and header inspection.
 *
 * A personal background is an optional, theme-independent picture the
 * user picks from their own device. It is decoration only: it never
 * carries information, never replaces a theme colour, and is hidden
 * outright by the stronger gates in the shell (see
 * {@link PersonalBackgroundSuppressedReason}). This module owns only
 * the parts that are testable without a browser canvas: byte and
 * dimension bounds checked from the file header *before* any pixel
 * decoding, rejection of animated rasters and non-raster content, and
 * the opacity range. Decoding and re-encoding live in
 * `image-processing.ts`; persistence in `indexeddb.ts`; reactive state
 * in `controller.svelte.ts`.
 *
 * Inspection reads magic bytes, never the file name or the declared
 * MIME type, so a renamed SVG or a GIF cannot slip through as a PNG.
 * Nothing here logs file names or image content.
 */

/** Raster formats accepted as a personal background. */
export type BackgroundImageFormat = 'png' | 'jpeg' | 'webp';

/** Largest accepted input file, in bytes (checked before reading it). */
export const MAX_BACKGROUND_INPUT_BYTES = 8 * 1024 * 1024;

/** Largest accepted width or height, in pixels (checked pre-decode). */
export const MAX_BACKGROUND_DIMENSION = 4096;

/** Largest accepted total pixel count (checked pre-decode). */
export const MAX_BACKGROUND_PIXELS = 16_000_000;

/** Longest side of the re-encoded backdrop actually stored and shown. */
export const MAX_BACKGROUND_OUTPUT_DIMENSION = 1920;

/** Largest re-encoded blob kept in memory or IndexedDB, in bytes. */
export const MAX_BACKGROUND_OUTPUT_BYTES = 2 * 1024 * 1024;

/** Faintest allowed image strength, percent. */
export const MIN_BACKGROUND_OPACITY_PERCENT = 0;

/** Strongest allowed image strength, percent. Deliberately subtle. */
export const MAX_BACKGROUND_OPACITY_PERCENT = 30;

/** Image strength for a fresh choice, percent. */
export const DEFAULT_BACKGROUND_OPACITY_PERCENT = 10;

/** Why a candidate image was rejected, without echoing its content. */
export type BackgroundRejectionReason =
	| 'too-many-bytes'
	| 'dimensions-too-large'
	| 'too-many-pixels'
	| 'unsupported-format'
	| 'animated-image'
	| 'invalid-image'
	| 'decode-failed'
	| 'output-too-large';

/** Header inspection outcome: accepted format/dimensions, or a reason. */
export type BackgroundInspection =
	| { ok: true; format: BackgroundImageFormat; width: number; height: number }
	| { ok: false; reason: BackgroundRejectionReason };

/** User-facing explanation for a rejection. Never includes a file name. */
export function backgroundRejectionMessage(reason: BackgroundRejectionReason): string {
	switch (reason) {
		case 'too-many-bytes':
			return 'That image is larger than the 8 MB limit, so it was not used. Choose a smaller PNG, JPEG, or WebP.';
		case 'dimensions-too-large':
			return 'That image is larger than 4096 pixels on one side, so it was not used. Choose a smaller PNG, JPEG, or WebP.';
		case 'too-many-pixels':
			return 'That image has too many pixels to use safely, so it was not used. Choose a smaller PNG, JPEG, or WebP.';
		case 'unsupported-format':
			return 'Use a PNG, JPEG, or WebP image. SVG and other formats were not used.';
		case 'animated-image':
			return 'Animated images are not used as a background. Choose a still PNG, JPEG, or WebP.';
		case 'invalid-image':
			return 'That file is not a readable PNG, JPEG, or WebP image, so it was not used.';
		case 'decode-failed':
			return 'That image could not be read in this browser, so it was not used.';
		case 'output-too-large':
			return 'That image is too detailed to keep as a background in this browser, so it was not used.';
	}
}

/**
 * Clamp an unknown opacity value to an integer in the allowed range.
 * Non-numeric or non-finite input falls back to the subtle default.
 */
export function clampBackgroundOpacityPercent(value: unknown): number {
	if (typeof value !== 'number' || !Number.isFinite(value)) {
		return DEFAULT_BACKGROUND_OPACITY_PERCENT;
	}
	const rounded = Math.round(value);
	if (rounded < MIN_BACKGROUND_OPACITY_PERCENT) return MIN_BACKGROUND_OPACITY_PERCENT;
	if (rounded > MAX_BACKGROUND_OPACITY_PERCENT) return MAX_BACKGROUND_OPACITY_PERCENT;
	return rounded;
}

/**
 * Why the shell suppresses the personal backdrop right now, strongest
 * first. Suppression never changes or deletes the saved choice; the
 * backdrop returns as soon as the gate lifts. The personal background
 * is deliberately independent of `shouldLoadThemeArt`: ordinary themes
 * have no theme art, yet a personal background must still work there.
 */
export type PersonalBackgroundSuppressedReason =
	'forced-colors' | 'high-contrast' | 'artwork-off' | 'save-data' | 'reduced-data';

/** Sentence explaining a suppression to the user. */
export function personalBackgroundSuppressedMessage(
	reason: PersonalBackgroundSuppressedReason
): string {
	switch (reason) {
		case 'forced-colors':
			return 'Forced colours are in use, so the background is hidden. Your choice is kept.';
		case 'high-contrast':
			return 'A high-contrast theme is in use, so the background is hidden. Your choice is kept.';
		case 'artwork-off':
			return 'Decorative artwork is off in Global settings, so the background is hidden. Your choice is kept.';
		case 'save-data':
			return 'Save-Data is on, so the background is hidden. Your choice is kept.';
		case 'reduced-data':
			return 'Reduced data is on, so the background is hidden. Your choice is kept.';
	}
}

/** One saved personal background record (re-encoded, metadata-free). */
export interface SavedBackground {
	/** Re-encoded static raster. Never the user's original file. */
	blob: Blob;
	/** Image strength when saved, percent in the allowed range. */
	opacityPercent: number;
	/** Format of {@link SavedBackground.blob}. */
	format: BackgroundImageFormat;
	/** Pixel width of the re-encoded image. */
	width: number;
	/** Pixel height of the re-encoded image. */
	height: number;
}

function accepted(
	format: BackgroundImageFormat,
	width: number,
	height: number
): BackgroundInspection {
	if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) {
		return { ok: false, reason: 'invalid-image' };
	}
	if (width > MAX_BACKGROUND_DIMENSION || height > MAX_BACKGROUND_DIMENSION) {
		return { ok: false, reason: 'dimensions-too-large' };
	}
	if (width * height > MAX_BACKGROUND_PIXELS) {
		return { ok: false, reason: 'too-many-pixels' };
	}
	return { ok: true, format, width, height };
}

function ascii(bytes: Uint8Array, start: number, length: number): string {
	let out = '';
	for (let i = start; i < start + length; i += 1) out += String.fromCharCode(bytes[i] ?? 0);
	return out;
}

function u16be(bytes: Uint8Array, start: number): number {
	return ((bytes[start] ?? 0) << 8) | (bytes[start + 1] ?? 0);
}

function u32be(bytes: Uint8Array, start: number): number {
	return (
		((bytes[start] ?? 0) * 2 ** 24 +
			((bytes[start + 1] ?? 0) << 16) +
			((bytes[start + 2] ?? 0) << 8) +
			(bytes[start + 3] ?? 0)) >>>
		0
	);
}

function u32le(bytes: Uint8Array, start: number): number {
	return (
		((bytes[start] ?? 0) +
			((bytes[start + 1] ?? 0) << 8) +
			((bytes[start + 2] ?? 0) << 16) +
			((bytes[start + 3] ?? 0) << 24)) >>>
		0
	);
}

/**
 * Inspect a PNG header. APNG is rejected: an `acTL` chunk, or an `fcTL`
 * chunk before the first `IDAT`, marks an animated image even though
 * its first frame would decode as a still.
 */
function inspectPng(bytes: Uint8Array): BackgroundInspection {
	if (bytes.length < 33) return { ok: false, reason: 'invalid-image' };
	// First chunk must be a 13-byte IHDR carrying the dimensions.
	if (u32be(bytes, 8) !== 13 || ascii(bytes, 12, 4) !== 'IHDR') {
		return { ok: false, reason: 'invalid-image' };
	}
	const width = u32be(bytes, 16);
	const height = u32be(bytes, 20);
	let offset = 8;
	// Walk chunk headers only, stopping at the first IDAT.
	while (offset + 12 <= bytes.length) {
		const length = u32be(bytes, offset);
		const type = ascii(bytes, offset + 4, 4);
		if (type === 'acTL') return { ok: false, reason: 'animated-image' };
		if (type === 'IDAT') break;
		if (type === 'fcTL') return { ok: false, reason: 'animated-image' };
		if (type === 'IEND') return { ok: false, reason: 'invalid-image' };
		offset += 12 + length;
	}
	return accepted('png', width, height);
}

/**
 * Inspect a JPEG header by walking markers to the first start-of-frame,
 * which carries the dimensions. Reaching SOS (scan data) first means
 * the header is incomplete.
 */
function inspectJpeg(bytes: Uint8Array): BackgroundInspection {
	let offset = 2; // after SOI (FF D8)
	while (offset + 4 <= bytes.length) {
		if (bytes[offset] !== 0xff) return { ok: false, reason: 'invalid-image' };
		// Skip padding 0xFF bytes before the marker code.
		let marker = bytes[offset + 1] ?? 0;
		while (marker === 0xff) {
			offset += 1;
			marker = bytes[offset + 1] ?? 0;
		}
		if (marker === 0xd9) return { ok: false, reason: 'invalid-image' }; // EOI before SOF
		if (marker === 0xda) return { ok: false, reason: 'invalid-image' }; // SOS before SOF
		// Standalone markers carry no length field.
		if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) {
			offset += 2;
			continue;
		}
		const segmentLength = u16be(bytes, offset + 2);
		if (segmentLength < 2) return { ok: false, reason: 'invalid-image' };
		const isStartOfFrame =
			marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
		if (isStartOfFrame) {
			const height = u16be(bytes, offset + 5);
			const width = u16be(bytes, offset + 7);
			return accepted('jpeg', width, height);
		}
		offset += 2 + segmentLength;
	}
	return { ok: false, reason: 'invalid-image' };
}

/**
 * Inspect a WebP header. Animated WebP is rejected via the VP8X
 * animation flag and via `ANIM`/`ANMF` chunks, whichever appears.
 * Still-image dimensions come from the VP8X canvas, the lossy VP8
 * frame header, or the lossless VP8L header.
 */
function inspectWebp(bytes: Uint8Array): BackgroundInspection {
	if (bytes.length < 21) return { ok: false, reason: 'invalid-image' };
	const riffEnd = Math.min(bytes.length, 8 + u32le(bytes, 4));
	let offset = 12;
	while (offset + 8 <= riffEnd) {
		const fourCc = ascii(bytes, offset, 4);
		const chunkSize = u32le(bytes, offset + 4);
		const dataStart = offset + 8;
		if (fourCc === 'ANIM' || fourCc === 'ANMF') {
			return { ok: false, reason: 'animated-image' };
		}
		if (fourCc === 'VP8X') {
			if (chunkSize < 10 || dataStart + 10 > riffEnd) {
				return { ok: false, reason: 'invalid-image' };
			}
			// Flags byte: bit 1 (0x02) set means an animated image.
			if ((bytes[dataStart] ?? 0) & 0x02) return { ok: false, reason: 'animated-image' };
			const width =
				((bytes[dataStart + 4] ?? 0) |
					((bytes[dataStart + 5] ?? 0) << 8) |
					((bytes[dataStart + 6] ?? 0) << 16)) +
				1;
			const height =
				((bytes[dataStart + 7] ?? 0) |
					((bytes[dataStart + 8] ?? 0) << 8) |
					((bytes[dataStart + 9] ?? 0) << 16)) +
				1;
			return accepted('webp', width, height);
		}
		if (fourCc === 'VP8 ') {
			// Lossy: 3-byte frame tag, 3-byte magic, then 14-bit dimensions.
			if (chunkSize < 14 || dataStart + 10 > riffEnd) {
				return { ok: false, reason: 'invalid-image' };
			}
			if (
				bytes[dataStart + 3] !== 0x9d ||
				bytes[dataStart + 4] !== 0x01 ||
				bytes[dataStart + 5] !== 0x2a
			) {
				return { ok: false, reason: 'invalid-image' };
			}
			const width = u16le14(bytes, dataStart + 6);
			const height = u16le14(bytes, dataStart + 8);
			return accepted('webp', width, height);
		}
		if (fourCc === 'VP8L') {
			if (chunkSize < 5 || dataStart + 5 > riffEnd) {
				return { ok: false, reason: 'invalid-image' };
			}
			if ((bytes[dataStart] ?? 0) !== 0x2f) return { ok: false, reason: 'invalid-image' };
			const packed =
				(bytes[dataStart + 1] ?? 0) |
				((bytes[dataStart + 2] ?? 0) << 8) |
				((bytes[dataStart + 3] ?? 0) << 16) |
				((bytes[dataStart + 4] ?? 0) << 24);
			const width = (packed & 0x3fff) + 1;
			const height = ((packed >>> 14) & 0x3fff) + 1;
			return accepted('webp', width, height);
		}
		// Advance past this chunk; WebP chunks are padded to even sizes.
		offset = dataStart + chunkSize + (chunkSize % 2);
	}
	return { ok: false, reason: 'invalid-image' };
}

function u16le14(bytes: Uint8Array, start: number): number {
	return (((bytes[start + 1] ?? 0) << 8) | (bytes[start] ?? 0)) & 0x3fff;
}

/**
 * Inspect candidate image bytes without decoding any pixels. Byte size
 * is checked first, then magic bytes select the parser; anything that
 * is not PNG, JPEG, or WebP (including SVG and GIF) is unsupported.
 * Dimension and pixel bounds are enforced by the parsers, so an
 * oversized image is rejected before the browser is asked to decode it.
 */
export function inspectBackgroundImage(
	bytes: Uint8Array,
	maxBytes: number = MAX_BACKGROUND_INPUT_BYTES
): BackgroundInspection {
	if (bytes.byteLength > maxBytes) return { ok: false, reason: 'too-many-bytes' };
	if (bytes.length < 12) return { ok: false, reason: 'invalid-image' };
	if (
		bytes[0] === 0x89 &&
		bytes[1] === 0x50 &&
		bytes[2] === 0x4e &&
		bytes[3] === 0x47 &&
		bytes[4] === 0x0d &&
		bytes[5] === 0x0a &&
		bytes[6] === 0x1a &&
		bytes[7] === 0x0a
	) {
		return inspectPng(bytes);
	}
	if (bytes[0] === 0xff && bytes[1] === 0xd8) {
		return inspectJpeg(bytes);
	}
	if (ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 4) === 'WEBP') {
		return inspectWebp(bytes);
	}
	return { ok: false, reason: 'unsupported-format' };
}
