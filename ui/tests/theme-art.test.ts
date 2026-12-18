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
import { HOLIDAY_TRIM, holidayTrimAsset, isHolidayTrimTheme } from '#lib/holiday-trim.js';
import { FANTASY_SCENES } from '#lib/fantasy-scenes.js';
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

/** WCAG relative luminance of a #RRGGBB colour. */
function luminanceOfHex(hex: string): number {
	const channel = (start: number) => {
		const value = Number.parseInt(hex.slice(start, start + 2), 16) / 255;
		return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
	};
	return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

/** WCAG contrast ratio between two #RRGGBB colours. */
function contrastOfHex(a: string, b: string): number {
	const [hi, lo] = [luminanceOfHex(a), luminanceOfHex(b)].sort((x, y) => y - x);
	return (hi + 0.05) / (lo + 0.05);
}

const ART_THEMES = [
	['winter-yuletide', 'Christmas'],
	['halloween', 'Halloween'],
	['st-patricks', "St Patrick's"],
	['spring-easter', 'Easter'],
	['storybook', 'Storybook'],
	['pixel-chronicle', 'Pixel Chronicle'],
	['fantasy-christmas', 'Fantasy Christmas']
] as const;

/** Panorama-scene themes; the classic holidays use localized trim spots. */
const SCENE_THEMES = ART_THEMES.filter(([id]) => ['spring-easter', 'pixel-chronicle'].includes(id));
/** Spot-only art themes: one localized close-up, never a panorama. */
const SPOT_THEMES = ART_THEMES.filter(([id]) => id === 'storybook');
/** Classic holiday trim themes (no panorama, backdrop, or rail art). */
const TRIM_THEMES = ART_THEMES.filter(([id]) =>
	['winter-yuletide', 'halloween', 'st-patricks'].includes(id)
);

/** vael-themes v2 Layer 2 budget: optional art per expressive theme. */
const LAYER2_BUDGET_GZIP_BYTES = 15 * 1024;
/** vael-themes v2 Layer 1 budget: structure rules per expressive theme. */
const LAYER1_BUDGET_GZIP_BYTES = 6 * 1024;

describe('whole-theme scene catalogue', () => {
	it('derives scene themes from the picker expressive group, with trim themes scene-free', () => {
		const pickerExpressive = THEME_OPTIONS.filter((option) => option.group === 'expressive').map(
			(option) => option.value
		);
		expect(pickerExpressive).toEqual(ART_THEMES.map(([id]) => id));
		expect(THEME_SCENES.map((scene) => scene.themeId)).toEqual([
			'spring-easter',
			'storybook',
			'pixel-chronicle'
		]);
		for (const [id, label] of ART_THEMES) {
			expect(themeOption(id).label, id).toBe(label);
		}
		for (const [id] of SCENE_THEMES) {
			expect(themeScene(id)?.themeId, id).toBe(id);
			expect(themeScene(id)?.sceneSrc, id).toBeTruthy();
			expect(themeScene(id)?.hearthSrc, id).toBeTruthy();
			expect(isHolidayTrimTheme(id), id).toBe(false);
		}
		for (const [id] of SPOT_THEMES) {
			expect(themeScene(id)?.themeId, id).toBe(id);
			// Spot-only: no panorama is ever emitted for this theme.
			expect(themeScene(id)?.sceneSrc, id).toBeUndefined();
			expect(themeScene(id)?.hearthSrc, id).toBeTruthy();
			expect(isHolidayTrimTheme(id), id).toBe(false);
		}
		for (const [id] of TRIM_THEMES) {
			expect(themeScene(id), id).toBeUndefined();
			expect(isHolidayTrimTheme(id), id).toBe(true);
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
		for (const [id, label] of SCENE_THEMES) {
			const scene = themeScene(id);
			expect(scene, id).toBeTruthy();
			expect(themeOption(id).label).toBe(label);
			const sceneViewBox = 'viewBox="0 0 1440 420"';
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

	it('ships the storybook spot as one localized close-up, with no panorama file', () => {
		for (const [id] of SPOT_THEMES) {
			const scene = themeScene(id);
			const file = join(process.cwd(), 'static', scene?.hearthSrc as string);
			expect(existsSync(file), scene?.hearthSrc).toBe(true);
			const svg = readFileSync(file, 'utf8');
			expect(svg, scene?.hearthSrc).toContain('viewBox="0 0 400 360"');
			expect(svg, scene?.hearthSrc).not.toMatch(
				/<script|<foreignObject|<image|<use\b|<text[\s>]|<animate\b|<set\b|@keyframes|animation:/i
			);
			// The retired banner ships nowhere: nothing can fetch it.
			expect(
				existsSync(join(process.cwd(), 'static', `/skins/${id}-scene.svg`)),
				`${id} panorama file`
			).toBe(false);
		}
	});

	it('keeps every expressive theme within the Layer 2 art budget (15 KiB gzip)', () => {
		// The limit is the vael-themes v2 budget, not a number fitted to
		// the shipped files: if a pair exceeds it, this test fails and
		// the fix is a simplified derivative or a standards decision —
		// never a quieter limit. Sizes are reported in the failure
		// messages so the exceedance is visible at a glance.
		const violations: string[] = [];
		for (const [id] of SCENE_THEMES) {
			const scene = themeScene(id);
			const total =
				gzipSync(readFileSync(join(process.cwd(), 'static', scene?.sceneSrc as string))).length +
				gzipSync(readFileSync(join(process.cwd(), 'static', scene?.hearthSrc as string))).length;
			if (total > LAYER2_BUDGET_GZIP_BYTES) {
				violations.push(`${id}: ${total} bytes gzip`);
			}
		}
		for (const [id] of SPOT_THEMES) {
			const scene = themeScene(id);
			const total = gzipSync(
				readFileSync(join(process.cwd(), 'static', scene?.hearthSrc as string))
			).length;
			if (total > LAYER2_BUDGET_GZIP_BYTES) {
				violations.push(`${id} spot: ${total} bytes gzip`);
			}
		}
		for (const [id] of TRIM_THEMES) {
			const bySlot = HOLIDAY_TRIM[id] ?? {};
			let total = 0;
			for (const spot of Object.values(bySlot)) {
				if (!spot) continue;
				total += gzipSync(readFileSync(join(process.cwd(), 'static', spot.src))).length;
			}
			if (total > LAYER2_BUDGET_GZIP_BYTES) {
				violations.push(`${id} trim: ${total} bytes gzip`);
			}
		}
		expect(violations).toEqual([]);
	});

	it('ships localized trim spots as static self-contained SVGs, one per slot', () => {
		for (const [id] of TRIM_THEMES) {
			expect(holidayTrimAsset(id, 'nav')?.src, id).toContain(`/skins-trim/${id}/`);
			for (const [slot, spot] of Object.entries(HOLIDAY_TRIM[id] ?? {})) {
				if (!spot) continue;
				const file = join(process.cwd(), 'static', spot.src);
				expect(existsSync(file), spot.src).toBe(true);
				const svg = readFileSync(file, 'utf8');
				expect(svg, spot.src).not.toMatch(
					/<script|<foreignObject|<image|<use\b|<text[\s>]|<animate\b|<set\b|@keyframes|animation:/i
				);
				expect(svg.match(/https?:\/\/[^\s"']+/g), spot.src).toEqual(['http://www.w3.org/2000/svg']);
				for (const match of svg.matchAll(/#[0-9a-fA-F]{6}\b/g)) {
					const { hue, saturation } = hueOfHex(match[0]);
					expect(hue >= 165 && hue <= 205 && saturation >= 0.15, `${spot.src} ${match[0]}`).toBe(
						false
					);
				}
				void slot;
			}
		}
		// No classic spot is shared with another trim theme.
		const srcs = TRIM_THEMES.flatMap(([id]) =>
			Object.values(HOLIDAY_TRIM[id] ?? {}).map((spot) => spot?.src)
		);
		expect(new Set(srcs).size).toBe(srcs.length);
	});

	it('ships the four fantasy scenes within the Layer 2 budget (15 KiB)', () => {
		expect(FANTASY_SCENES.map((scene) => scene.id)).toEqual([
			'gift-parade',
			'snowblower',
			'cookie-break',
			'snow-spell'
		]);
		// Both measures must fit: raw transfer bytes and the aggregate of
		// per-file gzipSync sizes (the Node convention used for every
		// other theme's Layer 2 accounting above).
		let rawTotal = 0;
		let gzipTotal = 0;
		for (const scene of FANTASY_SCENES) {
			const file = join(process.cwd(), 'static', scene.src);
			expect(existsSync(file), scene.src).toBe(true);
			expect(scene.width, scene.id).toBe(120);
			const bytes = readFileSync(file);
			rawTotal += bytes.length;
			gzipTotal += gzipSync(bytes).length;
		}
		expect(rawTotal, `fantasy art raw total ${rawTotal} bytes`).toBeLessThanOrEqual(
			LAYER2_BUDGET_GZIP_BYTES
		);
		expect(gzipTotal, `fantasy art gzipSync total ${gzipTotal} bytes`).toBeLessThanOrEqual(
			LAYER2_BUDGET_GZIP_BYTES
		);
		// No classic-Christmas or trim asset is reused by fantasy scenes.
		expect(FANTASY_SCENES.every((scene) => !scene.src.includes('skins-trim'))).toBe(true);
		// The theme's own lights/snow trim is inside the same honest
		// aggregate: scenes + trim together stay within the budget.
		let trimGzipTotal = 0;
		for (const spot of Object.values(HOLIDAY_TRIM['fantasy-christmas'] ?? {})) {
			if (!spot) continue;
			const file = join(process.cwd(), 'static', spot.src);
			expect(existsSync(file), spot.src).toBe(true);
			expect(spot.src).toContain('/skins-trim/fantasy-christmas/');
			const svg = readFileSync(file, 'utf8');
			expect(svg, spot.src).not.toMatch(
				/<script|<foreignObject|<image|<use\b|<text[\s>]|<animate\b|<set\b|@keyframes|animation:/i
			);
			expect(svg.match(/https?:\/\/[^\s"']+/g), spot.src).toEqual(['http://www.w3.org/2000/svg']);
			for (const match of svg.matchAll(/#[0-9a-fA-F]{6}\b/g)) {
				const { hue, saturation } = hueOfHex(match[0]);
				expect(hue >= 165 && hue <= 205 && saturation >= 0.15, `${spot.src} ${match[0]}`).toBe(
					false
				);
			}
			trimGzipTotal += gzipSync(readFileSync(file)).length;
		}
		// Embedded artwork counts too: every SVG data URI actually
		// present in the fantasy Layer 1 sheet (the CSS panel-top snow)
		// is measured with the same gzipSync convention, extracted
		// dynamically from the stylesheet — no hardcoded allowance.
		const fantasyCss = readFileSync(
			join(process.cwd(), 'src/lib/themes/fantasy-christmas.css'),
			'utf8'
		);
		let embeddedGzipTotal = 0;
		for (const match of fantasyCss.matchAll(/url\("data:image\/svg\+xml,([^"]+)"\)/g)) {
			embeddedGzipTotal += gzipSync(Buffer.from(match[1])).length;
		}
		expect(
			gzipTotal + trimGzipTotal + embeddedGzipTotal,
			`fantasy aggregate (scenes ${gzipTotal} + trim ${trimGzipTotal} + embedded CSS artwork ${embeddedGzipTotal}) bytes gzip`
		).toBeLessThanOrEqual(LAYER2_BUDGET_GZIP_BYTES);
		// Fantasy trim assets are never shared with a classic trim theme.
		const classicSrcs = TRIM_THEMES.flatMap(([id]) =>
			Object.values(HOLIDAY_TRIM[id] ?? {}).map((spot) => spot?.src)
		);
		for (const spot of Object.values(HOLIDAY_TRIM['fantasy-christmas'] ?? {})) {
			expect(classicSrcs, spot?.src).not.toContain(spot?.src);
		}
	});

	it('keeps every expressive theme within the Layer 1 structure budget (6 KiB gzip)', () => {
		// Layer 1 is selected-only: each expressive theme's structure lives
		// in its own stylesheet under src/lib/themes/, loaded on selection.
		// The base bundle must carry none of it.
		const baseCss = readFileSync(join(process.cwd(), 'src/app.css'), 'utf8');
		expect(baseCss).not.toContain('data-vael-skin');
		for (const [id] of ART_THEMES) {
			expect(baseCss, `${id} structure stays out of the base bundle`).not.toContain(
				`html[data-vael-theme='${id}']`
			);
			const file = join(process.cwd(), 'src/lib/themes', `${id}.css`);
			expect(existsSync(file), `${id} structure file`).toBe(true);
			const block = readFileSync(file, 'utf8');
			expect(block, `${id} Layer 1 keyed on data-vael-theme`).toContain(
				`html[data-vael-theme='${id}']`
			);
			const gzipped = gzipSync(block).length;
			expect(gzipped, `${id} Layer 1 CSS is ${gzipped} bytes gzip`).toBeLessThanOrEqual(
				LAYER1_BUDGET_GZIP_BYTES
			);
		}
	});
});

describe('easter mobile masthead controls', () => {
	it('keeps menu/files buttons on an opaque surface with a focus ring over the art', () => {
		const css = readFileSync(join(process.cwd(), 'src/lib/themes/spring-easter.css'), 'utf8');
		const mobile = css.slice(css.indexOf('@media (max-width: 767px)'));
		expect(mobile).toContain("button[aria-label='Open navigation menu']");
		expect(mobile).toContain("button[aria-label='Open workspace navigator']");
		expect(mobile).toContain('background: var(--vael-bg-surface)');
		expect(mobile).toContain('border: 2px solid var(--vael-accent-text)');
		expect(mobile).toContain(':focus-visible');
		expect(mobile).toContain('box-shadow: 0 0 0 7px var(--vael-bg-surface)');
		expect(mobile).toContain('outline: 3px solid var(--vael-text-primary)');
	});
});

describe('follow-editor token contrast and artwork gating', () => {
	it('keeps every chart-driven editor role at 4.5:1+ on the follow backgrounds', () => {
		// The Follow application editor renders string/number/literal/
		// keyword/type from chart tokens on bg-surface (editor and
		// widget backgrounds) and bg-sunken (gutter). Both engines use
		// the same resolved colours, so both inherit this guarantee.
		const roles: Readonly<Record<string, string>> = {
			string: '--vael-chart-2',
			number: '--vael-chart-1',
			literal: '--vael-chart-5',
			keyword: '--vael-chart-5',
			type: '--vael-chart-3'
		};
		for (const id of ['fantasy-christmas', 'halloween', 'storybook']) {
			const file = join(process.cwd(), '../app-standards-themes/src/builtins', `${id}.json`);
			const parsed = JSON.parse(readFileSync(file, 'utf8')) as {
				tokens: Record<string, string>;
			};
			for (const [role, token] of Object.entries(roles)) {
				for (const surface of ['--vael-bg-surface', '--vael-bg-sunken']) {
					const ratio = contrastOfHex(parsed.tokens[token], parsed.tokens[surface]);
					expect(ratio, `${id} ${role} (${token}) on ${surface}`).toBeGreaterThanOrEqual(4.5);
				}
			}
		}
	});

	it('gates embedded fantasy snow on the shell artwork state, and storybook nav has no colour transition', () => {
		const fantasyCss = readFileSync(
			join(process.cwd(), 'src/lib/themes/fantasy-christmas.css'),
			'utf8'
		);
		expect(fantasyCss).toContain("[data-vael-artwork='on']");
		const shell = readFileSync(
			join(process.cwd(), 'src/lib/components/app/AppShell.svelte'),
			'utf8'
		);
		expect(shell).toContain('data-vael-artwork');
		const storybookCss = readFileSync(join(process.cwd(), 'src/lib/themes/storybook.css'), 'utf8');
		expect(storybookCss).toContain('transition: none');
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
