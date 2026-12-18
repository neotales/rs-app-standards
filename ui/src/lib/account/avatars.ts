/**
 * Approved local avatar portraits for the sample workspace account menu.
 *
 * The curated manifest (`avatar-manifest.json`, ids in stable order) is the
 * single source for which portraits exist; the image files ship as
 * same-origin static assets and are loaded only when a portrait is shown
 * (the trigger loads one, the profile picker loads the set when it opens).
 * No portrait is fetched from a third party.
 *
 * Assignment is deterministic and offline: a stable hash of the opaque
 * local profile id selects a slot (`hash % portraits.length`) in the whole
 * current catalog, so the same local id always maps to the same portrait
 * with no network, account, or server involved. A user override (stored
 * in personal settings) wins over the assigned portrait; clearing the
 * override returns to the deterministic assignment.
 *
 * Catalog history and retirement (manifest schema v3): the current
 * catalog is exactly 28 portraits — the 19 party portraits, whose ids are
 * unchanged so saved party choices keep resolving, plus 9 Viking
 * portraits. The earlier packs are retired and no longer ship: the v2
 * pack (22 SVGs formerly in `/avatars-astra-v1/`) and the legacy pack
 * (22 SVGs formerly in `/avatars/`, MIT licensed Vaelhall contributors).
 * Assignment previously drew only from the v2 pack, so profiles without
 * an override see a one-time change of auto-assigned visual on this
 * upgrade; the new assignment is derived, not stored, and is stable from
 * this catalog onward. No compatibility-only portrait assets are shipped
 * for the retired packs: their files were removed with the retirement.
 * Already-open older bundles may therefore fail to load retired SVG
 * URLs (the avatar falls back to initials) and cannot understand newly
 * persisted canonical ids, so an older bundle may clear such an override
 * on a later commit of its own. Rollback means redeploying the previous
 * build, which restores the retired files and ids.
 *
 * Stored overrides written with retired ids migrate at the storage read
 * boundary (`sanitizePersonalSettings` in `settings.ts` passes the stored
 * value through `canonicalAvatarId` before validation): a retired v2 id
 * maps via `RETIRED_AVATAR_SUCCESSORS`; a legacy pre-v2 id first takes
 * its historical slot alias to the v2 id, then that id's successor.
 * Current ids (including every `party-*` id) pass through unchanged, so
 * migration is idempotent and cannot loop. Migration is in-memory on
 * load — it is not written back until the next successful settings
 * commit (which then persists the canonical id), and a failed save keeps
 * the migrated value for the tab while surfacing an error, exactly like
 * any other setting. Retired ids are never picker options: `isAvatarId`
 * / `avatarById` and the controller's `setAvatarOverride` accept current
 * ids only, and `resolveAvatar` canonicalizes its override argument.
 *
 * All 28 portraits are individual face-centred WebP crops cut from
 * supplied artwork sheets directed by Astra (a 4x4 sheet, a 2x2 goblin
 * sheet whose Coin Merchant crop ships under `party-goblin`, and a 3x3
 * Viking sheet) — none of the sheets is shipped (see
 * `static/avatars-party-v1/NOTICE.txt`, which also records that no
 * official or franchise branding is claimed for the characters).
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
	/** Same-origin static URL of the 192x192 WebP portrait. */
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
 * Legacy (pre-v2) portrait id → retired v2 id, by the historical picker
 * slot. All 22 legacy ids are listed explicitly, including the three
 * whose id was unchanged in v2 (`ember-dragon`, `rune-raven`,
 * `oath-knight`). Frozen migration data only: `canonicalAvatarId` chains
 * a legacy id through its v2 alias to that id's current successor.
 * Never shown as picker options.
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

/**
 * Retired v2 portrait id → current successor id. All 22 v2 ids are listed
 * explicitly; targets are unique current catalog ids chosen as the
 * closest thematic successor in the 28-portrait catalog. Six current
 * portraits are not any retired id's successor (they remain fully
 * pickable and assignable): `party-sprout-blob`, `party-clockwork-gnome`,
 * `party-fae`, `party-goblin`, `party-workshop-robot`, `party-sky-pirate`.
 * Frozen migration data only, used at the storage read boundary via
 * `canonicalAvatarId`; never shown as picker options.
 */
export const RETIRED_AVATAR_SUCCESSORS: Readonly<Record<string, string>> = {
	shieldmaiden: 'party-viking-shieldmaiden',
	'wandering-bard': 'party-viking-skald',
	'northern-lord': 'party-viking-jarl',
	'winged-warden': 'party-viking-navigator',
	'dwarven-smith': 'party-viking-runesmith',
	'fae-scout': 'party-viking-scout',
	manticore: 'party-viking-raider',
	'forest-drake': 'party-dragon-torch-tinkerer',
	'ember-dragon': 'party-red-mage',
	'enchanted-owl': 'party-viking-seeress',
	unicorn: 'party-kitsune',
	griffin: 'party-viking-shield-captain',
	'stone-gargoyle': 'party-stone-golem',
	phoenix: 'party-spark-artificer',
	'dire-wolf': 'party-gnome',
	'rune-raven': 'party-ninja',
	'court-sorcerer': 'party-black-mage',
	'ivory-mage': 'party-airship-engineer',
	'longbow-ranger': 'party-warrior',
	'oath-knight': 'party-demolition-expert',
	'hooded-rogue': 'party-bard',
	'abbey-healer': 'party-healer'
};

/** Whether `value` names a current (canonical) approved portrait. */
export function isAvatarId(value: unknown): value is string {
	return typeof value === 'string' && AVATAR_PORTRAITS.some((portrait) => portrait.id === value);
}

/**
 * Map a stored portrait id to its canonical current id: current ids pass
 * through unchanged; a retired v2 id maps to its successor in
 * `RETIRED_AVATAR_SUCCESSORS`; a legacy pre-v2 id first takes its frozen
 * slot alias to the v2 id and then that id's successor; anything else
 * (including null and non-strings) becomes null. This is the migration
 * applied to stored overrides before validation; it does not write
 * anything back by itself, and it is idempotent — applying it to an
 * already-canonical id returns the same id, so no migration loop is
 * possible.
 */
export function canonicalAvatarId(value: unknown): string | null {
	if (typeof value !== 'string') return null;
	if (isAvatarId(value)) return value;
	if (Object.hasOwn(RETIRED_AVATAR_SUCCESSORS, value)) {
		const successor = RETIRED_AVATAR_SUCCESSORS[value];
		return isAvatarId(successor) ? successor : null;
	}
	if (!Object.hasOwn(LEGACY_AVATAR_ID_ALIASES, value)) return null;
	const retired = LEGACY_AVATAR_ID_ALIASES[value];
	if (!Object.hasOwn(RETIRED_AVATAR_SUCCESSORS, retired)) return null;
	const successor = RETIRED_AVATAR_SUCCESSORS[retired];
	return isAvatarId(successor) ? successor : null;
}

/**
 * Look up an approved portrait by canonical id, or undefined for unknown
 * ids. Retired and legacy ids deliberately do not resolve here — migrate
 * stored values with `canonicalAvatarId` first.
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
 * The same id always yields the same portrait; an empty id yields the
 * first portrait so callers never need a special case. The slot is drawn
 * from the whole current catalog (`hash % portraits.length`). This is a
 * one-time change for profiles assigned under the retired catalogs: the
 * assignment is derived rather than stored, so it recomputes under the
 * 28-portrait catalog, while stored overrides migrate explicitly through
 * `canonicalAvatarId` instead.
 */
export function assignedAvatar(localId: string): AvatarPortrait {
	const index = AVATAR_PORTRAITS.length === 0 ? 0 : stableHash(localId) % AVATAR_PORTRAITS.length;
	return AVATAR_PORTRAITS[index];
}

/**
 * Resolve the portrait to show: the user's override when it resolves to
 * an approved portrait (a retired or legacy id is first mapped to its
 * current successor), otherwise the deterministic assignment for
 * `localId`.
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
