/**
 * Personal background state, created once in the app shell.
 *
 * The controller owns the currently shown image (tab-only or saved),
 * its strength, and the save-or-private distinction:
 *
 * - Choosing a file shows it in this tab only. Nothing is stored.
 * - "Save in this browser" writes the re-encoded image to IndexedDB
 *   as the single saved record. Until that explicit choice, a saved
 *   record from before is left exactly as it was.
 * - Removing clears the tab image and deletes the saved record. If
 *   the delete fails, state says so plainly: the saved image is gone
 *   in this tab but may return after a reload.
 *
 * Failures never clear a working image and never echo a file name or
 * image content; messages are generic sentences. Object URLs are
 * revoked on every replace, remove, and dispose.
 */
import { indexedDbBackgroundStorage, type BackgroundStorage } from './indexeddb.js';
import {
	processBackgroundImage,
	type ProcessBackgroundImageFn,
	type ProcessedBackgroundImage
} from './image-processing.js';
import {
	DEFAULT_BACKGROUND_OPACITY_PERCENT,
	MAX_BACKGROUND_INPUT_BYTES,
	backgroundRejectionMessage,
	clampBackgroundOpacityPercent,
	inspectBackgroundImage,
	type BackgroundImageFormat,
	type SavedBackground
} from './personal-background.js';

/** Injectable seams, mainly so tests run without canvas or IndexedDB. */
export interface PersonalBackgroundControllerOptions {
	/** Persistence adapter; defaults to IndexedDB. */
	storage?: BackgroundStorage;
	/** Decode/re-encode step; defaults to the browser canvas processor. */
	processImage?: ProcessBackgroundImageFn;
	/** Object URL makers; defaults to `URL.createObjectURL`/`revokeObjectURL`. */
	createObjectUrl?: (blob: Blob) => string;
	revokeObjectUrl?: (url: string) => void;
	/** Input byte bound; defaults to the product limit. */
	maxInputBytes?: number;
}

/** Where the shown image stands relative to IndexedDB. */
export type PersonalBackgroundOrigin = 'tab-only' | 'saved' | 'changed';

/**
 * Reactive personal-background state. Created once by the shell and
 * shared with the Appearance route through shell context.
 */
export class PersonalBackgroundController {
	/** Re-encoded image currently shown (tab-only or saved), if any. */
	blob = $state<Blob | null>(null);
	/** Object URL for {@link blob}; revoked whenever it is replaced. */
	objectUrl = $state<string | null>(null);
	/** Image strength, percent in the allowed range. */
	opacityPercent = $state(DEFAULT_BACKGROUND_OPACITY_PERCENT);
	/** Format of the shown image. */
	format = $state<BackgroundImageFormat | null>(null);
	/** Pixel width of the shown (re-encoded) image. */
	width = $state<number | null>(null);
	/** Pixel height of the shown (re-encoded) image. */
	height = $state<number | null>(null);
	/** Whether a saved record exists in IndexedDB (even if not shown). */
	hasSavedRecord = $state(false);
	/** Strength of the saved record, when one exists. */
	savedOpacityPercent = $state<number | null>(null);
	/** True while a save or delete runs. */
	busy = $state(false);
	/** Last action failure, in user-facing words. Never echoes input. */
	error = $state<string | null>(null);
	/** IndexedDB is unavailable in this browser; tab-only still works. */
	storageUnavailable = $state(false);

	#storage: BackgroundStorage;
	#processImage: ProcessBackgroundImageFn;
	#createObjectUrl: (blob: Blob) => string;
	#revokeObjectUrl: (url: string) => void;
	#maxInputBytes: number;
	// Reactive: saving a replacement image while a record already
	// exists changes no other tracked value, so `origin` needs this
	// identity change to recompute from 'changed' back to 'saved'.
	#savedBlob = $state<Blob | null>(null);
	#savedFormat: BackgroundImageFormat | null = null;
	#savedWidth: number | null = null;
	#savedHeight: number | null = null;

	constructor(options: PersonalBackgroundControllerOptions = {}) {
		this.#storage = options.storage ?? indexedDbBackgroundStorage;
		this.#processImage = options.processImage ?? processBackgroundImage;
		this.#createObjectUrl = options.createObjectUrl ?? ((blob) => URL.createObjectURL(blob));
		this.#revokeObjectUrl = options.revokeObjectUrl ?? ((url) => URL.revokeObjectURL(url));
		this.#maxInputBytes = options.maxInputBytes ?? MAX_BACKGROUND_INPUT_BYTES;
	}

	/**
	 * Where the shown image stands: a fresh tab-only choice, the saved
	 * record as stored, or changes (new image and/or strength) that
	 * have not been saved yet.
	 */
	readonly origin = $derived<PersonalBackgroundOrigin | 'none'>(
		this.blob === null
			? 'none'
			: this.#savedBlob !== null &&
				  this.blob === this.#savedBlob &&
				  this.opacityPercent === this.savedOpacityPercent
				? 'saved'
				: this.hasSavedRecord
					? 'changed'
					: 'tab-only'
	);

	/** Whether saving now would change the stored record. */
	readonly canSave = $derived(this.blob !== null && !this.busy && this.origin !== 'saved');

	#revokeCurrentUrl(): void {
		if (this.objectUrl !== null) this.#revokeObjectUrl(this.objectUrl);
		this.objectUrl = null;
	}

	#show(image: ProcessedBackgroundImage): void {
		this.#revokeCurrentUrl();
		this.blob = image.blob;
		this.format = image.format;
		this.width = image.width;
		this.height = image.height;
		this.objectUrl = this.#createObjectUrl(image.blob);
	}

	#clearShown(): void {
		this.#revokeCurrentUrl();
		this.blob = null;
		this.format = null;
		this.width = null;
		this.height = null;
	}

	/**
	 * Load the saved record, if any, and show it. An unavailable
	 * database is not an error here: the tab-only experience still
	 * works, and {@link storageUnavailable} records the fact. A real
	 * read failure surfaces as an error and shows nothing.
	 */
	async load(): Promise<void> {
		const result = await this.#storage.load();
		if (!result.ok) {
			if (result.unavailable) {
				this.storageUnavailable = true;
			} else {
				this.error =
					'The saved background in this browser could not be read, so none is showing. Choose a new image if you like; saving may still work.';
			}
			return;
		}
		this.storageUnavailable = false;
		if (result.record === null) return;
		this.hasSavedRecord = true;
		this.savedOpacityPercent = result.record.opacityPercent;
		this.#savedBlob = result.record.blob;
		this.#savedFormat = result.record.format;
		this.#savedWidth = result.record.width;
		this.#savedHeight = result.record.height;
		this.opacityPercent = result.record.opacityPercent;
		this.#show(result.record);
	}

	/**
	 * Choose a new image from the user's device. Bounds are checked
	 * from the file size and header bytes before any decoding; a
	 * rejected choice leaves the currently shown image untouched.
	 * The choice shows in this tab only until explicitly saved.
	 */
	async chooseFile(file: Blob): Promise<boolean> {
		this.error = null;
		// The size bound is enforced before the bytes are read at all.
		if (file.size > this.#maxInputBytes) {
			this.error = backgroundRejectionMessage('too-many-bytes');
			return false;
		}
		let bytes: Uint8Array;
		try {
			bytes = new Uint8Array(await file.arrayBuffer());
		} catch {
			this.error = backgroundRejectionMessage('decode-failed');
			return false;
		}
		const inspected = inspectBackgroundImage(bytes, this.#maxInputBytes);
		if (!inspected.ok) {
			this.error = backgroundRejectionMessage(inspected.reason);
			return false;
		}
		const processed = await this.#processImage(file);
		if (!processed.ok) {
			this.error = backgroundRejectionMessage(processed.reason);
			return false;
		}
		this.#show(processed.image);
		return true;
	}

	/** Set image strength, clamped to the allowed range. */
	setOpacityPercent(value: number): void {
		this.opacityPercent = clampBackgroundOpacityPercent(value);
	}

	/** Restore the subtle default strength. The image itself is kept. */
	resetOpacity(): void {
		this.opacityPercent = DEFAULT_BACKGROUND_OPACITY_PERCENT;
	}

	/**
	 * Discard tab-only changes and show the saved record again.
	 * No-op when nothing is saved.
	 */
	resetToSaved(): void {
		if (!this.hasSavedRecord || this.#savedBlob === null) return;
		this.opacityPercent = this.savedOpacityPercent ?? DEFAULT_BACKGROUND_OPACITY_PERCENT;
		this.#show({
			blob: this.#savedBlob,
			format: this.#savedFormat ?? this.format ?? 'png',
			width: this.#savedWidth ?? this.width ?? 0,
			height: this.#savedHeight ?? this.height ?? 0
		});
		this.error = null;
	}

	/**
	 * Save the shown image and strength as the single IndexedDB
	 * record, replacing any previous saved background. On failure the
	 * image keeps showing in this tab only and the error says so.
	 */
	async save(): Promise<boolean> {
		if (this.blob === null || this.format === null || this.width === null || this.height === null) {
			return false;
		}
		this.busy = true;
		this.error = null;
		const record: SavedBackground = {
			blob: this.blob,
			opacityPercent: this.opacityPercent,
			format: this.format,
			width: this.width,
			height: this.height
		};
		const result = await this.#storage.save(record);
		this.busy = false;
		if (!result.ok) {
			this.storageUnavailable = result.unavailable;
			this.error =
				'The background could not be saved in this browser (storage may be full or unavailable). It is still showing in this tab only, and nothing was changed in saved storage.';
			return false;
		}
		this.storageUnavailable = false;
		this.hasSavedRecord = true;
		this.savedOpacityPercent = record.opacityPercent;
		this.#savedBlob = record.blob;
		this.#savedFormat = record.format;
		this.#savedWidth = record.width;
		this.#savedHeight = record.height;
		return true;
	}

	/**
	 * Remove the background: clear the tab image and delete the saved
	 * record. If the delete fails, the tab image is still cleared but
	 * the saved record remains and this says so — it may come back
	 * after a reload. Strength resets to the default either way.
	 */
	async remove(): Promise<void> {
		this.error = null;
		this.opacityPercent = DEFAULT_BACKGROUND_OPACITY_PERCENT;
		if (!this.hasSavedRecord) {
			this.#clearShown();
			return;
		}
		this.busy = true;
		const result = await this.#storage.deleteSaved();
		this.busy = false;
		this.#clearShown();
		if (!result.ok) {
			this.storageUnavailable = result.unavailable;
			this.error =
				'The saved background could not be deleted in this browser, so it may come back after a reload. It is removed in this tab. Try removing it again.';
			return;
		}
		this.storageUnavailable = false;
		this.hasSavedRecord = false;
		this.savedOpacityPercent = null;
		this.#savedBlob = null;
		this.#savedFormat = null;
		this.#savedWidth = null;
		this.#savedHeight = null;
	}

	/** Revoke the live object URL. Call when the shell unmounts. */
	dispose(): void {
		this.#revokeCurrentUrl();
	}
}
