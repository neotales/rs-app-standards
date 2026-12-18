/**
 * Approved local avatar portraits for the sample workspace account menu.
 *
 * The curated manifest (`avatar-manifest.json`, ids in stable order) is the
 * single source for which portraits exist; the SVG files themselves ship as
 * same-origin static assets under `/avatars/` and are loaded only when a
 * portrait is shown (the trigger loads one, the profile picker loads the
 * set when it opens). No portrait is fetched from a third party.
 *
 * Assignment is deterministic and offline: a stable hash of the opaque
 * local profile id selects a portrait, so the same local id always maps to
 * the same portrait with no network, account, or server involved. A user
 * override (stored in personal settings) wins over the assigned portrait;
 * clearing the override returns to the deterministic assignment.
 *
 * Portraits are MIT licensed (Vaelhall contributors) — see the license
 * block in the manifest and `static/avatars/LICENSE-MIT.txt`.
 */
import manifestData from './avatar-manifest.json';

/** One approved portrait from the curated manifest. */
export interface AvatarPortrait {
	/** Stable kebab-case portrait id (also the static file stem). */
	id: string;
	/** Display name shown in the picker and aria labels. */
	name: string;
	/** Picker grouping from the curated manifest. */
	category: string;
	/** Same-origin static URL of the 64x64 SVG portrait. */
	src: string;
}

interface RawManifestEntry {
	id: string;
	name: string;
	category: string;
	file: string;
}

interface AvatarManifest {
	schema_version: number;
	title: string;
	license: { name: string; copyright: string; note: string; file: string };
	avatars: RawManifestEntry[];
}

const manifest = manifestData as unknown as AvatarManifest;

/** License block from the curated manifest (MIT, Vaelhall contributors). */
export const AVATAR_LICENSE = manifest.license;

/** All approved portraits in curated manifest (stable picker) order. */
export const AVATAR_PORTRAITS: readonly AvatarPortrait[] = manifest.avatars.map((entry) => ({
	id: entry.id,
	name: entry.name,
	category: entry.category,
	src: `/${entry.file}`
}));

/** Whether `value` names an approved portrait. */
export function isAvatarId(value: unknown): value is string {
	return typeof value === 'string' && AVATAR_PORTRAITS.some((portrait) => portrait.id === value);
}

/** Look up an approved portrait by id, or undefined for unknown ids. */
export function avatarById(id: string | null | undefined): AvatarPortrait | undefined {
	if (id === null || id === undefined) return undefined;
	return AVATAR_PORTRAITS.find((portrait) => portrait.id === id);
}

/**
 * Stable 32-bit FNV-1a hash of a string over its UTF-16 code units.
 * Pure and dependency-free, so the avatar mapping is reproducible in
 * tests, browsers, and offline contexts alike.
 */
export function stableHash(value: string): number {
	let hash = 0x811c9dc5;
	for (let index = 0; index < value.length; index += 1) {
		hash ^= value.charCodeAt(index);
		hash = Math.imul(hash, 0x01000193);
	}
	return hash >>> 0;
}

/**
 * The portrait deterministically assigned to an opaque local profile id.
 * The same id always yields the same portrait; an empty id yields the
 * first portrait so callers never need a special case.
 */
export function assignedAvatar(localId: string): AvatarPortrait {
	const index = AVATAR_PORTRAITS.length === 0 ? 0 : stableHash(localId) % AVATAR_PORTRAITS.length;
	return AVATAR_PORTRAITS[index];
}

/**
 * Resolve the portrait to show: the user's override when it names an
 * approved portrait, otherwise the deterministic assignment for `localId`.
 */
export function resolveAvatar(
	localId: string,
	override: string | null | undefined
): AvatarPortrait {
	return avatarById(override) ?? assignedAvatar(localId);
}

/** Short fallback letters for a display name (avatar image fallback). */
export function avatarInitials(displayName: string): string {
	const words = displayName.trim().split(/\s+/).filter(Boolean);
	if (words.length === 0) return '?';
	if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
	return `${words[0].charAt(0)}${words[1].charAt(0)}`.toUpperCase();
}
