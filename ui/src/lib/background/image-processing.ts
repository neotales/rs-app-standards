/**
 * Decoding and re-encoding for a chosen personal background.
 *
 * The caller has already bounded the input bytes and dimensions from
 * the file header (see `personal-background.ts`), so decoding here is
 * always of a size-checked still raster. The image is drawn to a
 * canvas at a bounded size and re-encoded to a fresh static blob:
 * canvas encoding writes no EXIF, GPS, or other source metadata, so
 * the result is metadata-free by construction and safe to keep in
 * IndexedDB. Animated inputs never reach this module; if one somehow
 * did, only its first frame would be drawn, still as a static blob.
 *
 * Output attempts degrade in order (WebP, then JPEG at two sizes,
 * then PNG) and the first blob inside the stored-size bound wins.
 * The accepted blob is re-inspected from its bytes before it is
 * handed back, so a surprising encoder result cannot be stored.
 */
import {
	MAX_BACKGROUND_OUTPUT_BYTES,
	MAX_BACKGROUND_OUTPUT_DIMENSION,
	inspectBackgroundImage,
	type BackgroundImageFormat,
	type BackgroundRejectionReason
} from './personal-background.js';

/** A re-encoded, metadata-free still image ready to show or store. */
export interface ProcessedBackgroundImage {
	blob: Blob;
	format: BackgroundImageFormat;
	width: number;
	height: number;
}

/** Processing outcome: a usable still image, or why not. */
export type ProcessBackgroundResult =
	{ ok: true; image: ProcessedBackgroundImage } | { ok: false; reason: BackgroundRejectionReason };

/** Decode + re-encode seam the controller depends on (injectable in tests). */
export type ProcessBackgroundImageFn = (source: Blob) => Promise<ProcessBackgroundResult>;

interface EncodeAttempt {
	type: string;
	quality?: number;
	maxDimension: number;
	/** Flatten onto neutral grey first (needed for JPEG transparency). */
	flatten: boolean;
}

const ENCODE_ATTEMPTS: readonly EncodeAttempt[] = [
	{
		type: 'image/webp',
		quality: 0.85,
		maxDimension: MAX_BACKGROUND_OUTPUT_DIMENSION,
		flatten: false
	},
	{
		type: 'image/jpeg',
		quality: 0.82,
		maxDimension: MAX_BACKGROUND_OUTPUT_DIMENSION,
		flatten: true
	},
	{ type: 'image/jpeg', quality: 0.7, maxDimension: 1280, flatten: true },
	{ type: 'image/png', maxDimension: 1280, flatten: false }
];

/** Size that fits `maxDimension` on the longest side, preserving aspect. */
function fittedSize(
	width: number,
	height: number,
	maxDimension: number
): { width: number; height: number } {
	const longest = Math.max(width, height);
	if (longest <= maxDimension) return { width, height };
	const scale = maxDimension / longest;
	return {
		width: Math.max(1, Math.round(width * scale)),
		height: Math.max(1, Math.round(height * scale))
	};
}

function encodeCanvas(
	canvas: HTMLCanvasElement,
	type: string,
	quality: number | undefined
): Promise<Blob | null> {
	return new Promise((resolve) => {
		canvas.toBlob((blob) => resolve(blob), type, quality);
	});
}

/**
 * Decode a size-checked still image and re-encode a bounded,
 * metadata-free static copy. Never throws; failures are typed reasons.
 */
export async function processBackgroundImage(source: Blob): Promise<ProcessBackgroundResult> {
	let bitmap: ImageBitmap;
	try {
		bitmap = await createImageBitmap(source, { imageOrientation: 'from-image' });
	} catch {
		try {
			bitmap = await createImageBitmap(source);
		} catch {
			return { ok: false, reason: 'decode-failed' };
		}
	}
	try {
		for (const attempt of ENCODE_ATTEMPTS) {
			const size = fittedSize(bitmap.width, bitmap.height, attempt.maxDimension);
			const canvas = document.createElement('canvas');
			canvas.width = size.width;
			canvas.height = size.height;
			const context = canvas.getContext('2d');
			if (context === null) return { ok: false, reason: 'decode-failed' };
			if (attempt.flatten) {
				// Neutral grey under transparent pixels; at the allowed
				// opacities this is only a faint tint behind the image.
				context.fillStyle = 'rgb(128, 128, 128)';
				context.fillRect(0, 0, size.width, size.height);
			}
			context.drawImage(bitmap, 0, 0, size.width, size.height);
			const blob = await encodeCanvas(canvas, attempt.type, attempt.quality);
			if (blob === null || blob.size > MAX_BACKGROUND_OUTPUT_BYTES) continue;
			// Verify the encoder kept its promise: static raster, bounded.
			const bytes = new Uint8Array(await blob.arrayBuffer());
			const inspected = inspectBackgroundImage(bytes);
			if (!inspected.ok) continue;
			return {
				ok: true,
				image: {
					blob,
					format: inspected.format,
					width: inspected.width,
					height: inspected.height
				}
			};
		}
		return { ok: false, reason: 'output-too-large' };
	} catch {
		return { ok: false, reason: 'decode-failed' };
	} finally {
		bitmap.close();
	}
}
