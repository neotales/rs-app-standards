import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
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

/** Current (v2) portrait ids in stable picker/slot order. */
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
	it('ships the 22 approved portraits in curated order', () => {
		expect(AVATAR_PORTRAITS).toHaveLength(22);
		expect(AVATAR_PORTRAITS.map((portrait) => portrait.id)).toEqual(CURRENT_IDS);
		expect(new Set(AVATAR_PORTRAITS.map((portrait) => portrait.id)).size).toBe(22);
		expect(new Set(AVATAR_PORTRAITS.map((portrait) => portrait.src)).size).toBe(22);
		for (const portrait of AVATAR_PORTRAITS) {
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

	it('assigns portraits deterministically from the opaque local id', () => {
		// Pinned FNV-1a vectors: slot = hash % 22 in the v2 catalog. The slot
		// for a local id is unchanged from the legacy catalog; the artwork
		// at the slot is new (one-time visual change on upgrade).
		expect(stableHash('local-test-id')).toBe(1150813631);
		expect(stableHash('')).toBe(2166136261);
		expect(stableHash('local-test-id')).toBe(stableHash('local-test-id'));
		expect(assignedAvatar('local-test-id')).toBe(assignedAvatar('local-test-id'));
		expect(assignedAvatar('local-test-id').id).toBe(
			AVATAR_PORTRAITS[stableHash('local-test-id') % 22].id
		);
		expect(assignedAvatar('local-test-id').id).toBe('griffin');
		expect(assignedAvatar('').id).toBe('winged-warden');
		expect(assignedAvatar('local-pending').id).toBe('stone-gargoyle');
		expect(resolveAvatar('local-test-id', null)).toEqual(assignedAvatar('local-test-id'));
		expect(resolveAvatar('local-test-id', 'ember-dragon').id).toBe('ember-dragon');
		expect(resolveAvatar('local-test-id', 'bogus').id).toBe(assignedAvatar('local-test-id').id);
		expect(isAvatarId('ember-dragon')).toBe(true);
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
		// Canonical ids and null pass through untouched.
		expect(sanitizePersonalSettings({ avatarOverride: 'phoenix' }, 'x').avatarOverride).toBe(
			'phoenix'
		);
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
