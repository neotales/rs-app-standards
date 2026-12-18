/**
 * Approved local avatar portraits for the sample workspace account menu.
 *
 * The curated manifest (`avatar-manifest.json`, ids in stable order) is the
 * single source for which portraits exist; the SVG files themselves ship as
 * same-origin static assets and are loaded only when a portrait is shown
 * (the trigger loads one, the profile picker loads the set when it opens).
 * No portrait is fetched from a third party.
 *
 * Assignment is deterministic and offline: a stable hash of the opaque
 * local profile id selects a slot in the assigned pool (`hash %
 * ASSIGNED_PORTRAIT_COUNT`, the leading manifest entries), so the same
 * local id always maps to the same slot with no network, account, or server
 * involved. A user override (stored in personal settings) wins over the
 * assigned portrait; clearing the override returns to the deterministic
 * assignment.
 *
 * Catalog v2 replaced every portrait's artwork in place by slot: the slot
 * index for a local id is unchanged, but the portrait shown at each slot is
 * new on this one upgrade (including the three portraits that kept their
 * id). Stability is therefore "same slot within the current catalog", not
 * "same artwork forever". New portraits live in the versioned
 * `/avatars-astra-v1/` directory so a stale cached `/avatars/<id>.svg`
 * (or an already-open older bundle) can never serve old art under a new
 * name, and the legacy files stay served for the deployment overlap and
 * rollback window. Serving the legacy files is not presenting them as
 * current portraits: the manifest below references only the new originals.
 *
 * Stored overrides from the legacy catalog migrate at the storage read
 * boundary (`sanitizePersonalSettings` in `settings.ts` maps each legacy
 * id to its canonical successor by slot via `canonicalAvatarId`, before
 * validation). Aliases are never picker options: `isAvatarId` /
 * `avatarById` and the controller's `setAvatarOverride` accept canonical
 * ids only, and `resolveAvatar` canonicalizes its override argument.
 * Migration is in-memory on load — it is not written back until the next
 * successful settings commit (which then persists the canonical id), and
 * a failed save keeps the migrated value for the tab while surfacing an
 * error, exactly like any other setting. Rollback caveat: an older bundle
 * cannot understand newly persisted canonical ids and may clear such an
 * override on a later commit of its own.
 *
 * The v2 portraits are original artwork created for this project — see
 * the license block in the manifest and `static/avatars-astra-v1/NOTICE.txt`.
 * The legacy portraits retained for overlap remain MIT licensed
 * (Vaelhall contributors) — see `static/avatars/LICENSE-MIT.txt`.
 *
 * The catalog then grew by appending the 19 party portraits (the
 * `party-*` WebP crops in the versioned `/avatars-party-v1/`
 * directory) after the original 22. They are picker-only additions:
 * deterministic assignment still draws from the first
 * `assigned_portrait_count` manifest entries only, so every existing
 * profile keeps its assigned portrait and every saved override keeps
 * resolving by the same id. The `party-` prefix keeps the new ids
 * distinct from legacy and v2 ids (a stored legacy `black-mage`
 * override still migrates to `court-sorcerer`, never to
 * `party-black-mage`). The picker groups the party portraits first;
 * manifest order is unchanged for the assigned pool. Party crops are
 * individual face-centred WebP files cut from supplied sheets (a 4x4
 * sheet, plus a 2x2 goblin sheet whose Coin Merchant crop ships under
 * the unpublished `party-goblin` id) — neither sheet itself is shipped
 * (see `static/avatars-party-v1/NOTICE.txt`, which also records that
 * no official or franchise branding is claimed for the characters).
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
	/** Same-origin static URL of the portrait image (SVG, or WebP for party portraits). */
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
	/** Count of leading manifest entries used for deterministic assignment. */
	assigned_portrait_count?: number;
	title: string;
	license: { name: string; copyright: string; note: string; file: string };
	avatars: RawManifestEntry[];
}

const manifest = manifestData as unknown as AvatarManifest;

/** License/provenance block from the curated manifest (project originals). */
export const AVATAR_LICENSE = manifest.license;

/** All approved portraits in curated manifest (stable picker) order. */
export const AVATAR_PORTRAITS: readonly AvatarPortrait[] = manifest.avatars.map((entry) => ({
	id: entry.id,
	name: entry.name,
	category: entry.category,
	src: `/${entry.file}`
}));

/**
 * Number of leading manifest portraits in the deterministic assignment
 * pool. The pool is the original 22 v2 portraits; portraits appended
 * after it (the party portraits) are pickable overrides only and are
 * never auto-assigned, so growing the catalog cannot change the
 * portrait assigned to an existing local id. A missing or out-of-range
 * manifest count falls back to the whole catalog.
 */
export const ASSIGNED_PORTRAIT_COUNT: number = (() => {
	const declared = manifest.assigned_portrait_count;
	if (
		typeof declared !== 'number' ||
		!Number.isInteger(declared) ||
		declared < 1 ||
		declared > AVATAR_PORTRAITS.length
	) {
		return AVATAR_PORTRAITS.length;
	}
	return declared;
})();

/**
 * Legacy (pre-v2) portrait id → canonical v2 id, by picker slot. All 22
 * legacy ids are listed explicitly, including the three whose id is
 * unchanged (`ember-dragon`, `rune-raven`, `oath-knight` — same id, new
 * artwork in the versioned directory). Targets are unique canonical ids.
 * Used only at the storage read boundary; never shown as picker options.
 */
export const LEGACY_AVATAR_ID_ALIASES: Readonly<Record<string, string>> = {
	'viking-shieldmaiden': 'shieldmaiden',
	'viking-skald': 'wandering-bard',
	'viking-jarl': 'northern-lord',
	'valkyrie-warden': 'winged-warden',
	'forge-bot': 'dwarven-smith',
	'sprite-bot': 'fae-scout',
	'crimson-gnome': 'manticore',
	'emerald-gnome': 'forest-drake',
	'ember-dragon': 'ember-dragon',
	'arcane-owl': 'enchanted-owl',
	'ember-kitsune': 'unicorn',
	'clockwork-griffin': 'griffin',
	'rune-golem': 'stone-gargoyle',
	'moon-phoenix': 'phoenix',
	'timber-wolf': 'dire-wolf',
	'rune-raven': 'rune-raven',
	'black-mage': 'court-sorcerer',
	'white-mage': 'ivory-mage',
	'forest-ranger': 'longbow-ranger',
	'oath-knight': 'oath-knight',
	'shadow-rogue': 'hooded-rogue',
	'dawn-healer': 'abbey-healer'
};

/** Whether `value` names a current (canonical) approved portrait. */
export function isAvatarId(value: unknown): value is string {
	return typeof value === 'string' && AVATAR_PORTRAITS.some((portrait) => portrait.id === value);
}

/**
 * Map a stored portrait id to its canonical current id: current ids pass
 * through, legacy ids map to their v2 successor by slot, and anything
 * else (including null and non-strings) becomes null. This is the
 * migration applied to stored overrides before validation; it does not
 * write anything back by itself.
 */
export function canonicalAvatarId(value: unknown): string | null {
	if (typeof value !== 'string') return null;
	if (isAvatarId(value)) return value;
	if (!Object.hasOwn(LEGACY_AVATAR_ID_ALIASES, value)) return null;
	const alias = LEGACY_AVATAR_ID_ALIASES[value];
	return isAvatarId(alias) ? alias : null;
}

/**
 * Look up an approved portrait by canonical id, or undefined for unknown
 * ids. Legacy ids deliberately do not resolve here — migrate stored
 * values with `canonicalAvatarId` first.
 */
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
 * The same id always yields the same slot; an empty id yields the
 * first portrait so callers never need a special case. The slot is
 * drawn from the assigned pool only (`ASSIGNED_PORTRAIT_COUNT` leading
 * portraits), so appending picker-only portraits to the catalog
 * preserves each profile's assigned portrait — across the v2 artwork
 * replacement that meant the same slot with new artwork, and it still
 * means the same portrait now that party portraits exist.
 */
export function assignedAvatar(localId: string): AvatarPortrait {
	const index = ASSIGNED_PORTRAIT_COUNT === 0 ? 0 : stableHash(localId) % ASSIGNED_PORTRAIT_COUNT;
	return AVATAR_PORTRAITS[index];
}

/**
 * Resolve the portrait to show: the user's override when it names an
 * approved portrait (a legacy id is first mapped to its canonical
 * successor), otherwise the deterministic assignment for `localId`.
 */
export function resolveAvatar(
	localId: string,
	override: string | null | undefined
): AvatarPortrait {
	return avatarById(canonicalAvatarId(override)) ?? assignedAvatar(localId);
}

/** Short fallback letters for a display name (avatar image fallback). */
export function avatarInitials(displayName: string): string {
	const words = displayName.trim().split(/\s+/).filter(Boolean);
	if (words.length === 0) return '?';
	if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
	return `${words[0].charAt(0)}${words[1].charAt(0)}`.toUpperCase();
}
