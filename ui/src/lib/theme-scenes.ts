/**
 * Expressive whole-theme scenes: presentation art derived solely from the
 * shared theme ID.
 *
 * Two expressive themes (Easter, Pixel Chronicle) ship one panorama
 * scene (1440x420) and one companion close-up (400x360) as same-origin
 * static SVGs under `/skins/`. Storybook ships only the companion
 * close-up, shown as a single localized chapter spot (a `sceneSrc`-less
 * entry): it never renders a panorama backdrop, banner, or navigator
 * rail. The classic holiday themes (Christmas, Halloween, St Patrick's)
 * and Fantasy Christmas carry no panorama: they use the localized trim
 * catalogue in `holiday-trim.ts` instead.
 * Ordinary themes and the `system` preference have no scene and never
 * request art. There is no second, independent selection: the scene shown
 * is a pure function of the one whole-theme preference, so structure
 * (layer 1 rules keyed on `data-vael-theme`) and art can never drift into
 * a mismatched pairing.
 *
 * Gates (vael-themes v2): art renders only for the selected expressive
 * theme, after the theme itself is applied, and never under forced-colors
 * mode, Save-Data, `prefers-reduced-data: reduce`, or a `2g`/`slow-2g`
 * connection. Data-saving suppresses the pictures only — never the
 * selected theme's colours. High-contrast needs no gate here: the single
 * choice means an expressive theme is never also a high-contrast theme.
 * All art is static — nothing animates.
 */
import { THEME_OPTIONS } from './theme.js';

/** Same-origin art files for one expressive whole theme. */
export interface ThemeScene {
	/** Shared theme ID (also the retired v1 skin ID, kept as a stable file name). */
	themeId: string;
	/**
	 * Panorama scene URL (1440x420, except Christmas at 3600x420).
	 * Absent for spot-only themes (Storybook): no backdrop, banner, or
	 * rail is ever emitted for them.
	 */
	sceneSrc?: string;
	/** Intrinsic panorama width in px (height is always 420). */
	sceneWidth?: number;
	/** Companion close-up URL (400x360). */
	hearthSrc: string;
}

/**
 * Art files per expressive theme ID, in picker order. Labels, groups, and
 * order come from the generated picker metadata (`THEME_OPTIONS`); this
 * table carries only the UI-owned presentation assets. Tests assert the
 * two registries agree exactly, in both directions.
 */
/** Panorama scenes by expressive theme ID, in picker order. */
export const THEME_SCENES: readonly ThemeScene[] = [
	{
		themeId: 'spring-easter',
		sceneSrc: '/skins/spring-easter-scene.svg',
		hearthSrc: '/skins/spring-easter-hearth.svg'
	},
	{
		// Spot-only: the hearth close-up as one localized chapter spot.
		themeId: 'storybook',
		hearthSrc: '/skins/storybook-hearth.svg'
	},
	{
		themeId: 'pixel-chronicle',
		sceneSrc: '/skins/pixel-chronicle-scene.svg',
		hearthSrc: '/skins/pixel-chronicle-hearth.svg'
	}
];

/** Whether `value` names a generated expressive-group theme. */
export function isExpressiveThemeId(value: string | null | undefined): boolean {
	return (
		typeof value === 'string' &&
		THEME_OPTIONS.some((option) => option.value === value && option.group === 'expressive')
	);
}

/**
 * The expressive theme the whole-theme preference currently selects, or
 * null for ordinary themes, high-contrast themes, and `system` (whose
 * scene-free fallback pair is the amethyst signature).
 */
export function expressiveThemeId(preference: string | null | undefined): string | null {
	return isExpressiveThemeId(preference) ? (preference as string) : null;
}

/** Look up a theme's scene files, or undefined when it has none. */
export function themeScene(themeId: string | null | undefined): ThemeScene | undefined {
	return THEME_SCENES.find((scene) => scene.themeId === themeId);
}

/** Environment facts that suppress theme art. */
export interface ThemeArtEnvironment {
	/** Forced-colors mode is active (`forced-colors: active`). */
	forcedColors?: boolean;
	/** `navigator.connection.saveData` is on. */
	saveData?: boolean;
	/** `navigator.connection.effectiveType`, when known. */
	effectiveType?: string;
	/** `prefers-reduced-data: reduce` matches. */
	reducedData?: boolean;
}

/**
 * The expressive theme whose art may show right now: the selected
 * expressive theme, or null when the preference has no scene or
 * forced-colors mode suppresses decorative art. The stored preference is
 * never changed by suppression.
 */
export function effectiveThemeArtId(
	preference: string | null | undefined,
	env: ThemeArtEnvironment
): string | null {
	if (env.forcedColors) return null;
	return expressiveThemeId(preference);
}

/**
 * Whether theme art files may be fetched: only for the effective
 * expressive theme, and never on Save-Data, reduced-data, or 2g-class
 * connections. Structure and colours are unaffected by these gates.
 */
export function shouldLoadThemeArt(
	preference: string | null | undefined,
	env: ThemeArtEnvironment
): boolean {
	if (effectiveThemeArtId(preference, env) === null) return false;
	if (env.saveData || env.reducedData) return false;
	if (env.effectiveType === '2g' || env.effectiveType === 'slow-2g') return false;
	return true;
}
