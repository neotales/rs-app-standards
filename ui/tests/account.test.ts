import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
	ASSIGNED_PORTRAIT_COUNT,
	AVATAR_PORTRAITS,
	LEGACY_AVATAR_ID_ALIASES,
	assignedAvatar,
	avatarById,
	canonicalAvatarId,
	isAvatarId,
	resolveAvatar,
	stableHash
} from '#lib/account/avatars.js';
import {
	PERSONAL_SETTINGS_STORAGE_KEY,
	applyPersonalSettings,
	defaultPersonalSettings,
	loadPersonalSettings,
	persistPersonalSettings,
	sanitizeDisplayName,
	sanitizePersonalSettings
} from '#lib/account/settings.js';

/** Pixel dimensions parsed from a WebP file header (VP8 or VP8X chunks). */
function webpDimensions(bytes: Buffer): { width: number; height: number } {
	expect(bytes.subarray(0, 4).toString('ascii')).toBe('RIFF');
	expect(bytes.subarray(8, 12).toString('ascii')).toBe('WEBP');
	const chunk = bytes.subarray(12, 16).toString('ascii');
	if (chunk === 'VP8X') {
		return { width: 1 + bytes.readUIntLE(24, 3), height: 1 + bytes.readUIntLE(27, 3) };
	}
	if (chunk === 'VP8 ') {
		return {
			width: bytes.readUInt16LE(26) & 0x3fff,
			height: bytes.readUInt16LE(28) & 0x3fff
		};
	}
	throw new Error(`unexpected WebP chunk ${chunk}`);
}

/** Hue in HSL degrees for a #RRGGBB colour, for the zero-cyan art check. */
function hueOfHex(hex: string): { hue: number; saturation: number } {
	const r = Number.parseInt(hex.slice(1, 3), 16) / 255;
	const g = Number.parseInt(hex.slice(3, 5), 16) / 255;
	const b = Number.parseInt(hex.slice(5, 7), 16) / 255;
	const max = Math.max(r, g, b);
	const min = Math.min(r, g, b);
	const delta = max - min;
	const lightness = (max + min) / 2;
	const saturation = delta === 0 ? 0 : delta / (1 - Math.abs(2 * lightness - 1));
	let hue = 0;
	if (delta !== 0) {
		if (max === r) hue = 60 * (((g - b) / delta) % 6);
		else if (max === g) hue = 60 * ((b - r) / delta + 2);
		else hue = 60 * ((r - g) / delta + 4);
	}
	return { hue: (hue + 360) % 360, saturation };
}

/** Party portrait ids appended after the v2 catalog, in sheet reading order. */
const PARTY_IDS = [
	'party-airship-engineer',
	'party-black-mage',
	'party-red-mage',
	'party-healer',
	'party-warrior',
	'party-ninja',
	'party-bard',
	'party-kitsune',
	'party-sprout-blob',
	'party-gnome',
	'party-clockwork-gnome',
	'party-stone-golem',
	'party-fae',
	'party-goblin',
	'party-demolition-expert',
	'party-spark-artificer',
	'party-dragon-torch-tinkerer',
	'party-workshop-robot',
	'party-sky-pirate'
];

/** Party portrait display names in the same order as {@link PARTY_IDS}. */
const PARTY_NAMES = [
	'Airship Engineer',
	'Black Mage',
	'Red Mage',
	'Healer',
	'Warrior',
	'Ninja',
	'Bard',
	'Kitsune',
	'Sprout Blob',
	'Gnome',
	'Clockwork Gnome',
	'Stone Golem',
	'Fae',
	'Coin Merchant',
	'Demolition Expert',
	'Spark Artificer',
	'Dragon Torch Tinkerer',
	'Workshop Robot',
	'Sky Pirate'
];

/** Current (v2) portrait ids in stable picker/slot order (the assigned pool). */
const CURRENT_IDS = [
	'shieldmaiden',
	'wandering-bard',
	'northern-lord',
	'winged-warden',
	'dwarven-smith',
	'fae-scout',
	'manticore',
	'forest-drake',
	'ember-dragon',
	'enchanted-owl',
	'unicorn',
	'griffin',
	'stone-gargoyle',
	'phoenix',
	'dire-wolf',
	'rune-raven',
	'court-sorcerer',
	'ivory-mage',
	'longbow-ranger',
	'oath-knight',
	'hooded-rogue',
	'abbey-healer'
];

/** Legacy (pre-v2) portrait ids in their original slot order. */
const LEGACY_IDS = [
	'viking-shieldmaiden',
	'viking-skald',
	'viking-jarl',
	'valkyrie-warden',
	'forge-bot',
	'sprite-bot',
	'crimson-gnome',
	'emerald-gnome',
	'ember-dragon',
	'arcane-owl',
	'ember-kitsune',
	'clockwork-griffin',
	'rune-golem',
	'moon-phoenix',
	'timber-wolf',
	'rune-raven',
	'black-mage',
	'white-mage',
	'forest-ranger',
	'oath-knight',
	'shadow-rogue',
	'dawn-healer'
];

describe('avatar portraits', () => {
	it('ships the 22 approved portraits in curated order at the head of the catalog', () => {
		expect(AVATAR_PORTRAITS).toHaveLength(41);
		expect(AVATAR_PORTRAITS.slice(0, 22).map((portrait) => portrait.id)).toEqual(CURRENT_IDS);
		expect(new Set(AVATAR_PORTRAITS.map((portrait) => portrait.id)).size).toBe(41);
		expect(new Set(AVATAR_PORTRAITS.map((portrait) => portrait.src)).size).toBe(41);
		for (const portrait of AVATAR_PORTRAITS.slice(0, 22)) {
			expect(portrait.src).toBe(`/avatars-astra-v1/${portrait.id}.svg`);
			const file = join(process.cwd(), 'static', portrait.src);
			expect(existsSync(file), portrait.id).toBe(true);
			const svg = readFileSync(file, 'utf8');
			expect(svg, portrait.id).toContain('viewBox="0 0 64 64"');
			expect(svg, portrait.id).not.toMatch(/<script|<foreignObject|<image|<use\b/i);
			// The only URL in a portrait is the SVG xmlns identifier.
			expect(svg.match(/https?:\/\/[^\s"']+/g), portrait.id).toEqual([
				'http://www.w3.org/2000/svg'
			]);
			for (const match of svg.matchAll(/#[0-9a-fA-F]{6}\b/g)) {
				const { hue, saturation } = hueOfHex(match[0]);
				expect(hue >= 165 && hue <= 205 && saturation >= 0.15, `${portrait.id} ${match[0]}`).toBe(
					false
				);
			}
		}
	});

	it('ships the 19 party portraits as individual optimized WebP crops after the v2 catalog', () => {
		const party = AVATAR_PORTRAITS.slice(22);
		expect(party.map((portrait) => portrait.id)).toEqual(PARTY_IDS);
		expect(party.map((portrait) => portrait.name)).toEqual(PARTY_NAMES);
		for (const portrait of party) {
			expect(portrait.category).toBe('Party portraits');
			// Same-origin only: no remote portrait loads.
			expect(portrait.src).toBe(`/avatars-party-v1/${portrait.id}.webp`);
			const file = join(process.cwd(), 'static', portrait.src);
			expect(existsSync(file), portrait.id).toBe(true);
			const bytes = readFileSync(file);
			// Individual 192x192 crops, nowhere near the 1600x1600 source sheet.
			expect(bytes.length, portrait.id).toBeGreaterThan(0);
			expect(bytes.length, portrait.id).toBeLessThan(32_768);
			expect(webpDimensions(bytes), portrait.id).toEqual({ width: 192, height: 192 });
		}
		const totalBytes = party.reduce(
			(sum, portrait) => sum + statSync(join(process.cwd(), 'static', portrait.src)).size,
			0
		);
		expect(totalBytes).toBeLessThan(262_144);
		// The party ids must not shadow any v2 or legacy id.
		for (const id of PARTY_IDS) {
			expect(CURRENT_IDS).not.toContain(id);
			expect(LEGACY_IDS).not.toContain(id);
		}
	});

	it('keeps the legacy portraits and their MIT notice for the upgrade overlap', () => {
		// Already-open older bundles still resolve their unversioned URLs;
		// the files are served for overlap/rollback, not used as current
		// portraits (asserted by the manifest order/src checks above).
		for (const legacyId of LEGACY_IDS) {
			const file = join(process.cwd(), 'static', 'avatars', `${legacyId}.svg`);
			expect(existsSync(file), legacyId).toBe(true);
		}
		const license = readFileSync(join(process.cwd(), 'static/avatars/LICENSE-MIT.txt'), 'utf8');
		expect(license).toContain('MIT License');
		expect(license).toContain('Copyright (c) 2026 Vaelhall contributors');
	});

	it('describes the new portraits as project originals, not Vaelhall artwork', () => {
		const notice = readFileSync(join(process.cwd(), 'static/avatars-astra-v1/NOTICE.txt'), 'utf8');
		expect(notice).toContain('original artwork created for');
		expect(notice).toContain('not derived from Vaelhall');
		expect(notice).toContain('avatars/LICENSE-MIT.txt');
	});

	it('records the party sheet provenance without claiming official branding', () => {
		const notice = readFileSync(
			join(process.cwd(), 'static/avatars-party-v1/NOTICE.txt'),
			'utf8'
		).replace(/\s+/g, ' ');
		expect(notice).toContain('1600x1600');
		expect(notice).toContain('4x4');
		expect(notice).toContain('2x2 (800x800 cells)');
		expect(notice).toContain('Coin Merchant crop ships under the `party-goblin` portrait id');
		expect(notice).toContain('The 19 WebP portraits');
		expect(notice).toContain('directed by Astra');
		expect(notice).toContain('No official or franchise branding is claimed');
		expect(notice).toContain('not presented as an exact or official Vaelworks robot');
		expect(notice).toContain('neither whole sheet is shipped');
	});

	it('assigns portraits deterministically from the opaque local id', () => {
		// Pinned FNV-1a vectors: slot = hash % 22 in the assigned pool. The
		// slot for a local id is unchanged from the legacy catalog; the
		// artwork at the slot is new (one-time visual change on upgrade).
		// Appending the picker-only party portraits must not move any
		// existing profile's assigned portrait.
		expect(ASSIGNED_PORTRAIT_COUNT).toBe(22);
		expect(stableHash('local-test-id')).toBe(1150813631);
		expect(stableHash('')).toBe(2166136261);
		expect(stableHash('local-test-id')).toBe(stableHash('local-test-id'));
		expect(assignedAvatar('local-test-id')).toBe(assignedAvatar('local-test-id'));
		expect(assignedAvatar('local-test-id').id).toBe(
			AVATAR_PORTRAITS[stableHash('local-test-id') % ASSIGNED_PORTRAIT_COUNT].id
		);
		expect(assignedAvatar('local-test-id').id).toBe('griffin');
		expect(assignedAvatar('').id).toBe('winged-warden');
		expect(assignedAvatar('local-pending').id).toBe('stone-gargoyle');
		// No local id is ever auto-assigned a party portrait.
		for (let index = 0; index < 200; index += 1) {
			expect(CURRENT_IDS, `profile-${index}`).toContain(assignedAvatar(`profile-${index}`).id);
		}
		expect(resolveAvatar('local-test-id', null)).toEqual(assignedAvatar('local-test-id'));
		expect(resolveAvatar('local-test-id', 'ember-dragon').id).toBe('ember-dragon');
		expect(resolveAvatar('local-test-id', 'party-sky-pirate').id).toBe('party-sky-pirate');
		expect(resolveAvatar('local-test-id', 'bogus').id).toBe(assignedAvatar('local-test-id').id);
		expect(isAvatarId('ember-dragon')).toBe(true);
		expect(isAvatarId('party-sky-pirate')).toBe(true);
		expect(isAvatarId('bogus')).toBe(false);
		expect(avatarById(undefined)).toBeUndefined();
	});

	it('maps all 22 legacy ids to their canonical successors by slot', () => {
		expect(Object.entries(LEGACY_AVATAR_ID_ALIASES)).toEqual(
			LEGACY_IDS.map((legacyId, index) => [legacyId, CURRENT_IDS[index]])
		);
		const targets = Object.values(LEGACY_AVATAR_ID_ALIASES);
		expect(new Set(targets).size).toBe(22);
		for (const target of targets) expect(isAvatarId(target)).toBe(true);
		// Canonical resolution: legacy ids do not resolve directly, but
		// canonicalAvatarId/resolveAvatar migrate them to the slot successor.
		expect(isAvatarId('viking-skald')).toBe(false);
		expect(avatarById('viking-skald')).toBeUndefined();
		expect(canonicalAvatarId('wandering-bard')).toBe('wandering-bard');
		expect(canonicalAvatarId('viking-skald')).toBe('wandering-bard');
		expect(canonicalAvatarId('ember-dragon')).toBe('ember-dragon');
		// The party-prefixed ids resolve to themselves and never shadow a
		// legacy alias: a stored legacy `black-mage` still migrates to its
		// v2 successor, not to the new party portrait.
		expect(canonicalAvatarId('party-black-mage')).toBe('party-black-mage');
		expect(canonicalAvatarId('black-mage')).toBe('court-sorcerer');
		expect(canonicalAvatarId('bogus')).toBeNull();
		expect(canonicalAvatarId(null)).toBeNull();
		expect(canonicalAvatarId(42)).toBeNull();
		expect(canonicalAvatarId('__proto__')).toBeNull();
		expect(resolveAvatar('local-test-id', 'viking-skald').id).toBe('wandering-bard');
	});
});

describe('personal settings', () => {
	afterEach(() => {
		localStorage.clear();
		vi.restoreAllMocks();
	});

	it('sanitizes unknown stored values field by field', () => {
		const clean = sanitizePersonalSettings(
			{
				localId: 'keep-me',
				displayName: '  Ada  ',
				avatarOverride: 'not-a-portrait',
				density: 'roomy',
				motion: 'sometimes',
				// Legacy v1 skin fields are consumed by theme migration
				// and never carried into the sanitized profile.
				skin: 'halloween',
				skinMotionAllowed: true
			},
			'fallback-id'
		);
		expect(clean).toEqual({
			version: 1,
			localId: 'keep-me',
			displayName: 'Ada',
			avatarOverride: null,
			density: 'comfortable',
			motion: 'system'
		});
		expect('skin' in clean).toBe(false);
		expect(sanitizePersonalSettings(null, 'fallback-id').localId).toBe('fallback-id');
		expect(sanitizePersonalSettings('junk', 'fallback-id').displayName).toBe('Local user');
	});

	it('migrates every legacy portrait override and preserves unrelated preferences', () => {
		LEGACY_IDS.forEach((legacyId, index) => {
			const migrated = sanitizePersonalSettings(
				{
					localId: 'keep-me',
					displayName: '  Ada  ',
					avatarOverride: legacyId,
					density: 'compact',
					motion: 'allowed',
					skin: 'halloween',
					skinMotionAllowed: true
				},
				'fallback-id'
			);
			expect(migrated.avatarOverride, legacyId).toBe(CURRENT_IDS[index]);
			expect(migrated.localId, legacyId).toBe('keep-me');
			expect(migrated.displayName, legacyId).toBe('Ada');
			expect(migrated.density, legacyId).toBe('compact');
			expect(migrated.motion, legacyId).toBe('allowed');
			// Legacy skin fields are consumed by the v2 theme migration
			// and never carried into the sanitized profile.
			expect('skin' in migrated, legacyId).toBe(false);
			expect('skinMotionAllowed' in migrated, legacyId).toBe(false);
		});
		// Canonical ids (including party portraits) and null pass through untouched.
		expect(sanitizePersonalSettings({ avatarOverride: 'phoenix' }, 'x').avatarOverride).toBe(
			'phoenix'
		);
		expect(
			sanitizePersonalSettings({ avatarOverride: 'party-sky-pirate' }, 'x').avatarOverride
		).toBe('party-sky-pirate');
		expect(sanitizePersonalSettings({ avatarOverride: null }, 'x').avatarOverride).toBeNull();
	});

	it('migrates a stored legacy override on load without writing back until the next commit', () => {
		const stored = {
			version: 1,
			localId: 'local-test-id',
			displayName: 'Ada',
			avatarOverride: 'viking-skald',
			density: 'compact',
			motion: 'allowed',
			skin: 'halloween',
			skinMotionAllowed: true
		};
		localStorage.setItem(PERSONAL_SETTINGS_STORAGE_KEY, JSON.stringify(stored));
		const loaded = loadPersonalSettings();
		expect(loaded.error).toBeNull();
		expect(loaded.settings.avatarOverride).toBe('wandering-bard');
		expect(loaded.settings.localId).toBe('local-test-id');
		expect(loaded.settings.displayName).toBe('Ada');
		expect(loaded.settings.density).toBe('compact');
		expect(loaded.settings.motion).toBe('allowed');
		expect('skin' in loaded.settings).toBe(false);
		expect('skinMotionAllowed' in loaded.settings).toBe(false);
		// Read-time migration is in memory only: storage still holds the
		// legacy id until a successful commit (here an unrelated edit).
		// The retired skin fields drop out on that commit; the v2 theme
		// migration (prepaint/hydration) already consumed them.
		const rawBefore = JSON.parse(storedRaw()) as Record<string, unknown>;
		expect(rawBefore.avatarOverride).toBe('viking-skald');
		expect(persistPersonalSettings({ ...loaded.settings, motion: 'reduced' })).toBeNull();
		const rawAfter = JSON.parse(storedRaw()) as Record<string, unknown>;
		expect(rawAfter.avatarOverride).toBe('wandering-bard');
		expect(rawAfter.motion).toBe('reduced');
		expect(rawAfter.density).toBe('compact');
		expect(rawAfter.skin).toBeUndefined();
	});

	it('keeps a migrated override in memory when storage denies the next save', () => {
		localStorage.setItem(
			PERSONAL_SETTINGS_STORAGE_KEY,
			JSON.stringify({
				version: 1,
				localId: 'local-test-id',
				displayName: 'Ada',
				avatarOverride: 'dawn-healer',
				density: 'comfortable',
				motion: 'system',
				skin: 'professional',
				skinMotionAllowed: false
			})
		);
		const loaded = loadPersonalSettings();
		expect(loaded.settings.avatarOverride).toBe('abbey-healer');
		vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
			throw new Error('quota exceeded');
		});
		// The denied commit reports the storage error; the in-memory
		// settings (with the migrated canonical id) still apply.
		expect(persistPersonalSettings({ ...loaded.settings, displayName: 'Ada L.' })).toMatch(
			/Personal settings could not be saved/
		);
		expect(loaded.settings.avatarOverride).toBe('abbey-healer');
	});

	it('bounds display names and falls back when empty', () => {
		expect(sanitizeDisplayName('   ')).toBe('Local user');
		expect(sanitizeDisplayName(42)).toBe('Local user');
		expect(sanitizeDisplayName(` ${'x'.repeat(60)} `)).toHaveLength(40);
	});

	it('persists, reloads, and keeps the local id stable', () => {
		const first = loadPersonalSettings();
		expect(first.error).toBeNull();
		expect(first.settings.localId).not.toBe('local-pending');
		const edited = {
			...first.settings,
			displayName: 'Ada',
			avatarOverride: 'ember-dragon',
			density: 'compact' as const,
			motion: 'allowed' as const
		};
		expect(persistPersonalSettings(edited)).toBeNull();
		const reloaded = loadPersonalSettings();
		expect(reloaded.settings).toEqual(edited);
		expect(PERSONAL_SETTINGS_STORAGE_KEY).toBe(
			'app-standards:sample-workspace:personal-settings:v1'
		);
		// A party portrait override round-trips through storage unchanged.
		const withParty = { ...edited, avatarOverride: 'party-sky-pirate' };
		expect(persistPersonalSettings(withParty)).toBeNull();
		expect(loadPersonalSettings().settings).toEqual(withParty);
	});

	it('falls back to defaults with an error when storage is corrupt or failing', () => {
		localStorage.setItem(PERSONAL_SETTINGS_STORAGE_KEY, '{not json');
		const corrupt = loadPersonalSettings();
		expect(corrupt.settings.displayName).toBe('Local user');
		expect(corrupt.error).toMatch(/Personal settings could not be saved/);

		vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
			throw new Error('quota exceeded');
		});
		expect(persistPersonalSettings(defaultPersonalSettings('local-x'))).toMatch(
			/Personal settings could not be saved/
		);
	});

	it('applies density and motion as root attributes only, never theme attributes', () => {
		const root = document.createElement('html');
		const settings = {
			...defaultPersonalSettings('local-x'),
			density: 'compact' as const,
			motion: 'reduced' as const
		};
		applyPersonalSettings(settings, root);
		expect(root.getAttribute('data-vael-density')).toBe('compact');
		expect(root.getAttribute('data-vael-motion')).toBe('reduced');
		// The whole-theme preference owns data-vael-theme/data-theme;
		// personal settings never set a skin or theme attribute.
		expect(root.hasAttribute('data-vael-theme')).toBe(false);
		expect(root.hasAttribute('data-vael-skin')).toBe(false);
		expect(root.hasAttribute('data-vael-skin-motion')).toBe(false);
	});
});

/** Raw stored personal-settings JSON (test helper; storage is seeded). */
function storedRaw(): string {
	return localStorage.getItem(PERSONAL_SETTINGS_STORAGE_KEY) ?? '{}';
}
