import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
	SYSTEM_THEME_IDS,
	THEME_GROUPS,
	THEME_OPTIONS,
	THEME_PICKER_SECTIONS,
	THEME_STORAGE_KEY,
	applyThemePreference,
	isThemePreference,
	readThemePreference,
	storeThemePreference,
	themeOption
} from '#lib/theme.js';

describe('theme preferences', () => {
	afterEach(() => localStorage.clear());

	it('offers System plus the generated themes in picker order', () => {
		expect(THEME_OPTIONS.map((option) => option.value)).toEqual([
			'system',
			'shades-of-jade',
			'osaka-jade',
			'jade-citadel',
			'jade-scroll',
			'midnight-cobalt',
			'alabaster-cobalt',
			'obsidian-silver',
			'alabaster-silver',
			'obsidian-slate',
			'alabaster-creme',
			'obsidian-amethyst',
			'alabaster-amethyst',
			'high-contrast-dark',
			'high-contrast-light'
		]);
	});

	it('groups named themes as VaelJS, Bright, Muted, Classic, and Contrast', () => {
		expect(THEME_GROUPS.map((group) => group.label)).toEqual([
			'VaelJS',
			'Bright',
			'Muted',
			'Classic',
			'Contrast'
		]);
		expect(THEME_PICKER_SECTIONS.map((section) => [section.id, section.options.length])).toEqual([
			['system', 1],
			['vaeljs', 4],
			['bright', 2],
			['muted', 4],
			['classic', 2],
			['contrast', 2]
		]);
		for (const section of THEME_PICKER_SECTIONS.slice(1)) {
			for (const option of section.options) {
				expect(option.group).toBe(section.id);
			}
		}
		expect(SYSTEM_THEME_IDS).toEqual({
			preference: 'system',
			dark: 'obsidian-amethyst',
			light: 'alabaster-amethyst'
		});
	});

	it('carries named canvas, surface, and accent swatches for every preference', () => {
		for (const option of THEME_OPTIONS) {
			expect(option.swatches.map((swatch) => swatch.name)).toEqual(
				option.value === 'system'
					? ['Dark canvas', 'Light canvas', 'Accent']
					: ['Canvas', 'Surface', 'Accent']
			);
			for (const swatch of option.swatches) {
				expect(swatch.value).toMatch(/^#[0-9A-F]{6}$/);
			}
		}
		const jade = themeOption('shades-of-jade');
		expect(jade.swatches[0].value).toBe('#040C08');
		expect(jade.swatches[2].value).toBe('#6CE8A5');
	});

	it('system removes both attributes so the stylesheet fallback resolves', () => {
		const root = document.createElement('html');
		applyThemePreference('obsidian-amethyst', root);
		applyThemePreference('system', root);
		expect(root.hasAttribute('data-vael-theme')).toBe(false);
		expect(root.hasAttribute('data-theme')).toBe(false);
	});

	it('named themes set the data-vael-theme/data-theme pair the stylesheet expects', () => {
		const root = document.createElement('html');
		for (const option of THEME_OPTIONS) {
			if (option.mode === null) continue;
			applyThemePreference(option.value, root);
			expect(root.getAttribute('data-vael-theme')).toBe(option.value);
			expect(root.getAttribute('data-theme')).toBe(option.mode);
		}
	});

	it('falls back to System for unknown preference values', () => {
		expect(themeOption('bogus').value).toBe('system');
		expect(themeOption(null).value).toBe('system');
		expect(isThemePreference('midnight-cobalt')).toBe(true);
		expect(isThemePreference('bogus')).toBe(false);
	});

	it('persists the preference and defaults unknown values to system', () => {
		expect(THEME_STORAGE_KEY).toBe('app-standards:sample-workspace:theme-preference:v1');
		expect(readThemePreference()).toBe('system');
		storeThemePreference('high-contrast-light');
		expect(readThemePreference()).toBe('high-contrast-light');
		localStorage.setItem(THEME_STORAGE_KEY, 'bogus');
		expect(readThemePreference()).toBe('system');
	});

	it('ships the generated prepaint script with no hand-copied mode map in the template', () => {
		const shipped = readFileSync(join(process.cwd(), 'static/theme-prepaint.js'), 'utf8');
		const canonical = readFileSync(
			join(process.cwd(), '../app-standards-themes/src/builtins/prepaint.js'),
			'utf8'
		);
		expect(shipped).toBe(canonical);
		for (const option of THEME_OPTIONS) {
			if (option.mode === null) continue;
			expect(shipped).toContain(`"${option.value}": "${option.mode}"`);
		}
		const template = readFileSync(join(process.cwd(), 'src/app.html'), 'utf8');
		expect(template).toContain('<script src="/theme-prepaint.js"></script>');
		for (const option of THEME_OPTIONS) {
			expect(template).not.toContain(option.value);
		}
	});
});
