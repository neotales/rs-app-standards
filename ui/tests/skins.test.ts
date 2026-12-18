import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
	SKIN_OPTIONS,
	effectiveSkin,
	isSkinId,
	shouldLoadSkinArt,
	skinOption
} from '#lib/account/skins.js';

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

const ART_SKINS = [
	['winter-yuletide', 'Winter Yuletide'],
	['halloween', 'Halloween'],
	['st-patricks', 'St Patrick’s'],
	['storybook', 'Storybook'],
	['pixel-chronicle', 'Pixel Chronicle']
] as const;

describe('skin catalogue', () => {
	it('offers Professional first, then the five art skins', () => {
		expect(SKIN_OPTIONS.map((option) => option.id)).toEqual([
			'professional',
			'winter-yuletide',
			'halloween',
			'st-patricks',
			'storybook',
			'pixel-chronicle'
		]);
		expect(SKIN_OPTIONS[0].friezeSrc).toBeUndefined();
		expect(SKIN_OPTIONS[0].vignetteSrc).toBeUndefined();
		expect(skinOption('bogus').id).toBe('professional');
		expect(isSkinId('halloween')).toBe(true);
		expect(isSkinId('bogus')).toBe(false);
	});

	it('ships all ten original skin SVGs as static same-origin files', () => {
		for (const [id, label] of ART_SKINS) {
			const option = skinOption(id);
			expect(option.label).toBe(label);
			const friezeStem =
				id === 'storybook'
					? 'storybook-chronicle'
					: id === 'pixel-chronicle'
						? 'hd2d-chronicle'
						: id;
			for (const [src, viewBox] of [
				[option.friezeSrc, 'viewBox="0 0 480 32"'],
				[option.vignetteSrc, 'viewBox="0 0 160 96"']
			] as const) {
				expect(src, id).toBeTruthy();
				const file = join(process.cwd(), 'static', src as string);
				expect(existsSync(file), src).toBe(true);
				expect(src).toContain(`/skins/${friezeStem}-`);
				const svg = readFileSync(file, 'utf8');
				expect(svg, src).toContain(viewBox);
				expect(svg, src).not.toMatch(/<script|<foreignObject|<image|<use\b|<text[\s>]/i);
				expect(svg.match(/https?:\/\/[^\s"']+/g), src).toEqual(['http://www.w3.org/2000/svg']);
				for (const match of svg.matchAll(/#[0-9a-fA-F]{6}\b/g)) {
					const { hue, saturation } = hueOfHex(match[0]);
					expect(hue >= 165 && hue <= 205 && saturation >= 0.15, `${src} ${match[0]}`).toBe(false);
				}
			}
		}
	});
});

describe('skin suppression and art gates', () => {
	it('falls back to professional under high-contrast themes and forced colors', () => {
		expect(effectiveSkin('halloween', {})).toBe('halloween');
		expect(effectiveSkin('halloween', { highContrastTheme: true })).toBe('professional');
		expect(effectiveSkin('halloween', { forcedColors: true })).toBe('professional');
		expect(effectiveSkin('professional', {})).toBe('professional');
	});

	it('loads art only for a selected, unsuppressed skin on a fast-enough connection', () => {
		expect(shouldLoadSkinArt('winter-yuletide', {})).toBe(true);
		expect(shouldLoadSkinArt('winter-yuletide', { effectiveType: '4g' })).toBe(true);
		expect(shouldLoadSkinArt('professional', {})).toBe(false);
		expect(shouldLoadSkinArt('winter-yuletide', { highContrastTheme: true })).toBe(false);
		expect(shouldLoadSkinArt('winter-yuletide', { forcedColors: true })).toBe(false);
		expect(shouldLoadSkinArt('winter-yuletide', { saveData: true })).toBe(false);
		expect(shouldLoadSkinArt('winter-yuletide', { reducedData: true })).toBe(false);
		expect(shouldLoadSkinArt('winter-yuletide', { effectiveType: '2g' })).toBe(false);
		expect(shouldLoadSkinArt('winter-yuletide', { effectiveType: 'slow-2g' })).toBe(false);
	});
});
