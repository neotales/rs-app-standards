import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
	AVATAR_PORTRAITS,
	assignedAvatar,
	avatarById,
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

describe('avatar portraits', () => {
	it('ships the 22 approved portraits in curated order', () => {
		expect(AVATAR_PORTRAITS).toHaveLength(22);
		expect(AVATAR_PORTRAITS.map((portrait) => portrait.id)).toEqual([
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
		]);
		for (const portrait of AVATAR_PORTRAITS) {
			expect(portrait.src).toBe(`/avatars/${portrait.id}.svg`);
			const file = join(process.cwd(), 'static', 'avatars', `${portrait.id}.svg`);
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

	it('ships the MIT notice for the portraits', () => {
		const license = readFileSync(join(process.cwd(), 'static/avatars/LICENSE-MIT.txt'), 'utf8');
		expect(license).toContain('MIT License');
		expect(license).toContain('Copyright (c) 2026 Vaelhall contributors');
	});

	it('assigns portraits deterministically from the opaque local id', () => {
		expect(stableHash('local-test-id')).toBe(stableHash('local-test-id'));
		expect(assignedAvatar('local-test-id')).toBe(assignedAvatar('local-test-id'));
		expect(assignedAvatar('local-test-id').id).toBe(
			AVATAR_PORTRAITS[stableHash('local-test-id') % 22].id
		);
		expect(resolveAvatar('local-test-id', null)).toEqual(assignedAvatar('local-test-id'));
		expect(resolveAvatar('local-test-id', 'ember-dragon').id).toBe('ember-dragon');
		expect(resolveAvatar('local-test-id', 'bogus').id).toBe(assignedAvatar('local-test-id').id);
		expect(isAvatarId('ember-dragon')).toBe(true);
		expect(isAvatarId('bogus')).toBe(false);
		expect(avatarById(undefined)).toBeUndefined();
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
