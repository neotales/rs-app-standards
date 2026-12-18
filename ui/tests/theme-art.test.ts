import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import {
	THEME_SCENES,
	effectiveThemeArtId,
	expressiveThemeId,
	isExpressiveThemeId,
	shouldLoadThemeArt,
	themeScene
} from '#lib/theme-scenes.js';
import { THEME_OPTIONS, themeOption } from '#lib/theme.js';

/** Hue/saturation for a #RRGGBB colour, for the zero-cyan art check. */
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

const ART_THEMES = [
	['winter-yuletide', 'Christmas'],
	['halloween', 'Halloween'],
	['st-patricks', "St Patrick's"],
	['spring-easter', 'Easter'],
	['storybook', 'Storybook'],
	['pixel-chronicle', 'Pixel Chronicle']
] as const;

/** vael-themes v2 Layer 2 budget: optional art per expressive theme. */
const LAYER2_BUDGET_GZIP_BYTES = 15 * 1024;
/** vael-themes v2 Layer 1 budget: structure rules per expressive theme. */
const LAYER1_BUDGET_GZIP_BYTES = 6 * 1024;

describe('whole-theme scene catalogue', () => {
	it('derives exactly the picker expressive group, in picker order, with picker labels', () => {
		const pickerExpressive = THEME_OPTIONS.filter((option) => option.group === 'expressive').map(
			(option) => option.value
		);
		expect(THEME_SCENES.map((scene) => scene.themeId)).toEqual(pickerExpressive);
		expect(pickerExpressive).toEqual(ART_THEMES.map(([id]) => id));
		for (const [id, label] of ART_THEMES) {
			expect(themeOption(id).label, id).toBe(label);
			expect(themeScene(id)?.themeId, id).toBe(id);
		}
		expect(themeScene('bogus')).toBeUndefined();
		expect(themeScene('system')).toBeUndefined();
		expect(themeScene(null)).toBeUndefined();
	});

	it('identifies expressive themes only from the generated picker group', () => {
		expect(isExpressiveThemeId('winter-yuletide')).toBe(true);
		expect(isExpressiveThemeId('pixel-chronicle')).toBe(true);
		expect(isExpressiveThemeId('shades-of-jade')).toBe(false);
		expect(isExpressiveThemeId('high-contrast-dark')).toBe(false);
		expect(isExpressiveThemeId('system')).toBe(false);
		expect(isExpressiveThemeId(null)).toBe(false);
		expect(expressiveThemeId('halloween')).toBe('halloween');
		expect(expressiveThemeId('obsidian-amethyst')).toBeNull();
		expect(expressiveThemeId('system')).toBeNull();
		expect(expressiveThemeId(null)).toBeNull();
	});

	it('ships scene and companion SVGs as static same-origin files', () => {
		for (const [id, label] of ART_THEMES) {
			const scene = themeScene(id);
			expect(scene, id).toBeTruthy();
			expect(themeOption(id).label).toBe(label);
			// Christmas ships Astra's compact wide scene: the original
			// 1440px action centred in a 3600px panorama, same height.
			const sceneViewBox =
				id === 'winter-yuletide' ? 'viewBox="0 0 3600 420"' : 'viewBox="0 0 1440 420"';
			for (const [src, viewBox] of [
				[scene?.sceneSrc, sceneViewBox],
				[scene?.hearthSrc, 'viewBox="0 0 400 360"']
			] as const) {
				expect(src, id).toBeTruthy();
				const file = join(process.cwd(), 'static', src as string);
				expect(existsSync(file), src).toBe(true);
				expect(src).toContain(`/skins/${id}-`);
				const svg = readFileSync(file, 'utf8');
				expect(svg, src).toContain(viewBox);
				// Static, self-contained art only: no scripts, embedded
				// rasters, references, text, or animation of any kind.
				expect(svg, src).not.toMatch(
					/<script|<foreignObject|<image|<use\b|<text[\s>]|<animate\b|<set\b|@keyframes|animation:/i
				);
				expect(svg.match(/https?:\/\/[^\s"']+/g), src).toEqual(['http://www.w3.org/2000/svg']);
				for (const match of svg.matchAll(/#[0-9a-fA-F]{6}\b/g)) {
					const { hue, saturation } = hueOfHex(match[0]);
					expect(hue >= 165 && hue <= 205 && saturation >= 0.15, `${src} ${match[0]}`).toBe(false);
				}
			}
		}
	});

	it('keeps every expressive theme within the Layer 2 art budget (15 KiB gzip)', () => {
		// The limit is the vael-themes v2 budget, not a number fitted to
		// the shipped files: if a pair exceeds it, this test fails and
		// the fix is a simplified derivative or a standards decision —
		// never a quieter limit. Sizes are reported in the failure
		// messages so the exceedance is visible at a glance.
		const violations: string[] = [];
		for (const [id] of ART_THEMES) {
			const scene = themeScene(id);
			const total =
				gzipSync(readFileSync(join(process.cwd(), 'static', scene?.sceneSrc as string))).length +
				gzipSync(readFileSync(join(process.cwd(), 'static', scene?.hearthSrc as string))).length;
			if (total > LAYER2_BUDGET_GZIP_BYTES) {
				violations.push(`${id}: ${total} bytes gzip`);
			}
		}
		expect(violations).toEqual([]);
	});

	it('keeps every expressive theme within the Layer 1 structure budget (6 KiB gzip)', () => {
		const css = readFileSync(join(process.cwd(), 'src/app.css'), 'utf8');
		const marker = /\/\* ==== theme: ([a-z-]+) ==== \*\//g;
		const blocks = new Map<string, string>();
		let current: string | null = null;
		let lastIndex = 0;
		for (const match of css.matchAll(marker)) {
			if (current !== null) blocks.set(current, css.slice(lastIndex, match.index));
			current = match[1];
			lastIndex = match.index;
		}
		if (current !== null) blocks.set(current, css.slice(lastIndex));
		// Structure is keyed on the whole-theme attribute only: no
		// independent skin attribute may select structure or art.
		expect(css).not.toContain('data-vael-skin');
		for (const [id] of ART_THEMES) {
			const block = blocks.get(id);
			expect(block, `${id} Layer 1 block`).toBeTruthy();
			expect(block, `${id} Layer 1 keyed on data-vael-theme`).toContain(
				`html[data-vael-theme='${id}']`
			);
			const gzipped = gzipSync(block as string).length;
			expect(gzipped, `${id} Layer 1 CSS is ${gzipped} bytes gzip`).toBeLessThanOrEqual(
				LAYER1_BUDGET_GZIP_BYTES
			);
		}
	});
});

describe('whole-theme art suppression and fetch gates', () => {
	it('resolves art solely from the expressive preference', () => {
		expect(effectiveThemeArtId('halloween', {})).toBe('halloween');
		expect(effectiveThemeArtId('winter-yuletide', {})).toBe('winter-yuletide');
		expect(effectiveThemeArtId('shades-of-jade', {})).toBeNull();
		expect(effectiveThemeArtId('high-contrast-dark', {})).toBeNull();
		expect(effectiveThemeArtId('system', {})).toBeNull();
		expect(effectiveThemeArtId(null, {})).toBeNull();
		// Forced colors suppress the art, never the stored preference.
		expect(effectiveThemeArtId('halloween', { forcedColors: true })).toBeNull();
	});

	it('loads art only for the selected expressive theme on a fast-enough connection', () => {
		expect(shouldLoadThemeArt('winter-yuletide', {})).toBe(true);
		expect(shouldLoadThemeArt('winter-yuletide', { effectiveType: '4g' })).toBe(true);
		expect(shouldLoadThemeArt('shades-of-jade', {})).toBe(false);
		expect(shouldLoadThemeArt('high-contrast-dark', {})).toBe(false);
		expect(shouldLoadThemeArt('system', {})).toBe(false);
		expect(shouldLoadThemeArt('winter-yuletide', { forcedColors: true })).toBe(false);
		expect(shouldLoadThemeArt('winter-yuletide', { saveData: true })).toBe(false);
		expect(shouldLoadThemeArt('winter-yuletide', { reducedData: true })).toBe(false);
		expect(shouldLoadThemeArt('winter-yuletide', { effectiveType: '2g' })).toBe(false);
		expect(shouldLoadThemeArt('winter-yuletide', { effectiveType: 'slow-2g' })).toBe(false);
	});
});
