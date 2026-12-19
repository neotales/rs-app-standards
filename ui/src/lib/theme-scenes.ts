/**
 * Expressive whole-theme scenes: presentation art derived solely from the
 * shared theme ID.
 *
 * No theme ships panorama scene art. Easter (`spring-easter`) and
 * Storybook are art-free: their former SVGs are retired with no
 * replacements and they render in the ordinary shell from their
 * Layer 0 colours alone (see their minimal Layer 1 sheets). Pixel
 * Chronicle previously shipped two SVGs; those are retired too, and
 * the theme now carries one original 3:2 landscape WebP
 * (`pixel-chronicle-landscape.webp`, 512x341, 14,118 bytes) shown only
 * as a bounded, noninteractive spot — the navigator rail foot and the
 * Appearance preview — never as a header/content backdrop, banner,
 * or wallpaper, and never under other themes' names. The classic
 * holiday themes (Christmas, Halloween, St Patrick's) and Fantasy
 * Christmas carry no panorama either: they use the localized trim
 * catalogue in `holiday-trim.ts` instead. Ordinary themes and the
 * `system` preference likewise have no scene and never request art.
 * There is no second, independent selection: any scene shown is a
 * pure function of the one whole-theme preference, so structure
 * (layer 1 rules keyed on `data-vael-theme`) and art can never drift
 * into a mismatched pairing.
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
	 * Absent for spot/landscape themes: no backdrop or banner is ever
	 * emitted for them.
	 */
	sceneSrc?: string;
	/** Intrinsic panorama width in px (height is always 420). */
	sceneWidth?: number;
	/** Companion close-up URL (400x360), or the landscape spot image. */
	hearthSrc: string;
	/**
	 * Bounded landscape spot URL (3:2 WebP for Pixel Chronicle). Shown
	 * only in the navigator rail foot and the Appearance preview at its
	 * intrinsic aspect — contained, never cropped into a banner.
	 */
	landscapeSrc?: string;
	/** Intrinsic landscape width in px. */
	landscapeWidth?: number;
	/** Intrinsic landscape height in px. */
	landscapeHeight?: number;
}

/**
 * Art files per expressive theme ID, in picker order. Labels, groups, and
 * order come from the generated picker metadata (`THEME_OPTIONS`); this
 * table carries only the UI-owned presentation assets. Tests assert the
 * two registries agree exactly, in both directions.
 */
/**
 * Scenes by expressive theme ID, in picker order. Only Pixel Chronicle
 * registers art (one landscape spot); Easter and Storybook are
 * art-free, and every other expressive theme uses localized trim
 * instead of a panorama. Tests assert this registry agrees with the
 * picker-derived expressive set and that no retired file ships.
 */
export const THEME_SCENES: readonly ThemeScene[] = [
	{
		themeId: 'pixel-chronicle',
		hearthSrc: '/skins/pixel-chronicle-landscape.webp',
		landscapeSrc: '/skins/pixel-chronicle-landscape.webp',
		landscapeWidth: 512,
		landscapeHeight: 341
	}
];

/**
 * Whether `themeId` currently ships scene/spot art. Art-free
 * expressive themes (Easter, Storybook) return false: `ThemeArt`
 * renders nothing for them, no image is ever requested, and previews
 * must not reserve art space.
 */
export function hasThemeScene(themeId: string | null | undefined): boolean {
	return themeScene(themeId) !== undefined;
}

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
