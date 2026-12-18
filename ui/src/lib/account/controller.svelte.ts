import { avatarById, resolveAvatar, type AvatarPortrait } from './avatars.js';
import { isSkinId, type SkinId } from './skins.js';
import {
	applyPersonalSettings,
	defaultPersonalSettings,
	loadPersonalSettings,
	persistPersonalSettings,
	sanitizeDisplayName,
	type DensityPreference,
	type MotionPreference,
	type PersonalSettings
} from './settings.js';

/**
 * Personal-settings state for the account menu.
 *
 * Lives in the page (like the chat controller) so the account trigger
 * always shows the current name and portrait, and dialogs/sheets edit
 * one shared object. Every change applies immediately (still
 * attribute-only on the root element, so editor/chat drafts, caret,
 * focus, and scroll are preserved) and persists to browser storage;
 * a failed save surfaces `storageError` in the open dialog while the
 * change keeps applying for this tab.
 */
export class PersonalSettingsController {
	settings = $state<PersonalSettings>(defaultPersonalSettings('local-pending'));
	/** Last storage problem to show in dialogs, or null when clean. */
	storageError = $state<string | null>(null);
	#skinSuppressed = false;

	// No auto-load in the constructor: the page calls `load()` from
	// onMount (like theme/saved files), so server rendering and the
	// first client render agree on the placeholder local id.

	/** Portrait currently shown: override if chosen, else the assigned one. */
	get portrait(): AvatarPortrait {
		return resolveAvatar(this.settings.localId, this.settings.avatarOverride);
	}

	/** Whether the user has picked a portrait instead of the assigned one. */
	get hasAvatarOverride(): boolean {
		return avatarById(this.settings.avatarOverride) !== undefined;
	}

	/** (Re)read settings from storage and apply them to the root element. */
	load(): void {
		const loaded = loadPersonalSettings();
		this.settings = loaded.settings;
		this.storageError = loaded.error;
		this.#apply();
	}

	/** Set the display name (trimmed/bounded; empty falls back to the default). */
	setDisplayName(name: string): void {
		this.#commit({ ...this.settings, displayName: sanitizeDisplayName(name) });
	}

	/** Choose an approved portrait, ignoring unknown ids. */
	setAvatarOverride(avatarId: string): void {
		if (!avatarById(avatarId)) return;
		this.#commit({ ...this.settings, avatarOverride: avatarId });
	}

	/** Clear the portrait override, returning to the assigned portrait. */
	clearAvatarOverride(): void {
		this.#commit({ ...this.settings, avatarOverride: null });
	}

	/** Set the density preference. */
	setDensity(density: DensityPreference): void {
		this.#commit({ ...this.settings, density });
	}

	/** Set the motion preference. */
	setMotion(motion: MotionPreference): void {
		this.#commit({ ...this.settings, motion });
	}

	/** Set the decorative skin, ignoring unknown ids. */
	setSkin(skin: SkinId): void {
		if (!isSkinId(skin)) return;
		this.#commit({ ...this.settings, skin });
	}

	/** Allow or disallow animated skin art (still OS/motion gated in CSS). */
	setSkinMotionAllowed(allowed: boolean): void {
		this.#commit({ ...this.settings, skinMotionAllowed: allowed });
	}

	/**
	 * Suppress skins entirely (high-contrast theme or forced colors).
	 * Re-applies attributes only; the stored preference is untouched.
	 */
	setSkinSuppressed(suppressed: boolean): void {
		this.#skinSuppressed = suppressed;
		this.#apply();
	}

	#commit(next: PersonalSettings): void {
		this.settings = next;
		this.storageError = persistPersonalSettings(next);
		this.#apply();
	}

	#apply(): void {
		if (typeof document !== 'undefined') {
			applyPersonalSettings(this.settings, document.documentElement, this.#skinSuppressed);
		}
	}
}
