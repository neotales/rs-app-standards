import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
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
	['spring-easter', 'Spring Easter'],
	['storybook', 'Storybook'],
	['pixel-chronicle', 'Pixel Chronicle']
] as const;

/** vael-themes v2 Layer 2 budget: optional art per expressive skin. */
const LAYER2_BUDGET_GZIP_BYTES = 15 * 1024;
/** vael-themes v2 Layer 1 budget: structure rules per expressive skin. */
const LAYER1_BUDGET_GZIP_BYTES = 6 * 1024;

describe('skin catalogue', () => {
	it('offers Professional first, then the six art skins', () => {
		expect(SKIN_OPTIONS.map((option) => option.id)).toEqual([
			'professional',
			'winter-yuletide',
			'halloween',
			'st-patricks',
			'spring-easter',
			'storybook',
			'pixel-chronicle'
		]);
		expect(SKIN_OPTIONS[0].sceneSrc).toBeUndefined();
		expect(SKIN_OPTIONS[0].hearthSrc).toBeUndefined();
		expect(skinOption('bogus').id).toBe('professional');
		expect(isSkinId('halloween')).toBe(true);
		expect(isSkinId('spring-easter')).toBe(true);
		expect(isSkinId('bogus')).toBe(false);
	});

	it('ships scene and companion SVGs as static same-origin files', () => {
		for (const [id, label] of ART_SKINS) {
			const option = skinOption(id);
			expect(option.label).toBe(label);
			for (const [src, viewBox] of [
				[option.sceneSrc, 'viewBox="0 0 1440 420"'],
				[option.hearthSrc, 'viewBox="0 0 400 360"']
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

	it('keeps every skin within the Layer 2 art budget (15 KiB gzip per skin)', () => {
		// The limit is the vael-themes v2 budget, not a number fitted to
		// the shipped files: if a pair exceeds it, this test fails and
		// the fix is a simplified derivative or a standards decision —
		// never a quieter limit. Sizes are reported in the failure
		// messages so the exceedance is visible at a glance.
		const violations: string[] = [];
		for (const [id] of ART_SKINS) {
			const option = skinOption(id);
			const total =
				gzipSync(readFileSync(join(process.cwd(), 'static', option.sceneSrc as string))).length +
				gzipSync(readFileSync(join(process.cwd(), 'static', option.hearthSrc as string))).length;
			if (total > LAYER2_BUDGET_GZIP_BYTES) {
				violations.push(`${id}: ${total} bytes gzip`);
			}
		}
		expect(violations).toEqual([]);
	});

	it('keeps every skin within the Layer 1 structure budget (6 KiB gzip per skin)', () => {
		const css = readFileSync(join(process.cwd(), 'src/app.css'), 'utf8');
		const marker = /\/\* ==== skin: ([a-z-]+) ==== \*\//g;
		const blocks = new Map<string, string>();
		let current: string | null = null;
		let lastIndex = 0;
		for (const match of css.matchAll(marker)) {
			if (current !== null) blocks.set(current, css.slice(lastIndex, match.index));
			current = match[1];
			lastIndex = match.index;
		}
		if (current !== null) blocks.set(current, css.slice(lastIndex));
		for (const [id] of ART_SKINS) {
			const block = blocks.get(id);
			expect(block, `${id} Layer 1 block`).toBeTruthy();
			const gzipped = gzipSync(block as string).length;
			expect(gzipped, `${id} Layer 1 CSS is ${gzipped} bytes gzip`).toBeLessThanOrEqual(
				LAYER1_BUDGET_GZIP_BYTES
			);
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
