/**
 * Localized holiday trim catalogue (classic Christmas, Halloween,
 * St Patrick's, Fantasy Christmas, White Christmas): small spot illustrations
 * loaded only for the selected theme, gated exactly like theme scene
 * art (`shouldLoadThemeArt` in theme-scenes.ts — forced colors,
 * Save-Data, reduced-data, 2g-class connections request nothing).
 * These themes carry no panorama scene, backdrop, or rail art; each
 * spot occupies one bounded slot (nav strip, brand, panel top/spot,
 * sheet, card edge, pocket, or the reserved flight lane over the nav
 * trim) and never covers text or controls. One character per slot,
 * never repeated.
 *
 * Fantasy Christmas is a separate theme: it uses this slot machinery
 * with its own never-shared assets (evergreen lights strip, snow cap
 * and snow lip; no classic-Christmas art) alongside its independent
 * narrative scenes (`fantasy-scenes.ts`).
 */

/** One trim illustration file (same-origin static SVG). */
export interface HolidayTrimAsset {
	/** Same-origin URL under /skins-trim/. */
	src: string;
	/** Intrinsic width in px (reserved box, no layout shift). */
	width: number;
	/** Intrinsic height in px. */
	height: number;
}

/** Bounded decorative slot a trim asset may occupy. */
export type HolidayTrimSlot =
	| 'nav'
	| 'brand'
	| 'panel-top'
	| 'panel-spot'
	| 'sheet-spot'
	| 'card-spot'
	| 'pocket'
	| 'flight'
	| 'flight-lead';

function asset(themeId: string, file: string, width: number, height: number): HolidayTrimAsset {
	return { src: `/skins-trim/${themeId}/${file}`, width, height };
}

/** Trim assets per classic holiday theme, by slot. */
export const HOLIDAY_TRIM: Readonly<
	Record<string, Partial<Record<HolidayTrimSlot, HolidayTrimAsset>>>
> = {
	'winter-yuletide': {
		nav: asset('winter-yuletide', 'jewel-lights.svg', 324, 20),
		brand: asset('winter-yuletide', 'snow-cap.svg', 48, 16),
		'panel-top': asset('winter-yuletide', 'snow-lip.svg', 512, 14),
		'sheet-spot': asset('winter-yuletide', 'elf.svg', 96, 96),
		'card-spot': asset('winter-yuletide', 'yeti.svg', 96, 96),
		pocket: asset('winter-yuletide', 'snowman.svg', 124, 128),
		flight: asset('winter-yuletide', 'rocket-santa.svg', 150, 80),
		'flight-lead': asset('winter-yuletide', 'reindeer.svg', 88, 64)
	},
	halloween: {
		nav: asset('halloween', 'pumpkin-lights.svg', 264, 28),
		'panel-top': asset('halloween', 'web-trim.svg', 512, 24),
		'panel-spot': asset('halloween', 'vampire.svg', 96, 96),
		'sheet-spot': asset('halloween', 'skeleton.svg', 96, 96),
		'card-spot': asset('halloween', 'mummy.svg', 96, 96),
		flight: asset('halloween', 'bat.svg', 96, 48)
	},
	'st-patricks': {
		nav: asset('st-patricks', 'clover-trim.svg', 300, 24),
		'panel-spot': asset('st-patricks', 'leprechaun.svg', 96, 96),
		pocket: asset('st-patricks', 'fiddle-sheep.svg', 100, 96),
		flight: asset('st-patricks', 'lucky-coin.svg', 88, 56)
	},
	'fantasy-christmas': {
		nav: asset('fantasy-christmas', 'evergreen-lights.svg', 324, 20),
		brand: asset('fantasy-christmas', 'snow-cap.svg', 96, 24),
		'panel-top': asset('fantasy-christmas', 'snow-lip.svg', 512, 14)
	},
	// White Christmas (light): the approved classic character set
	// copied unchanged (yeti, snowman, reindeer lead, rocket-santa
	// flight) with a slim snowy-lights strip sized for the standard
	// header. Sheet spot stays empty.
	'white-christmas': {
		nav: asset('white-christmas', 'snow-lights.svg', 324, 12),
		brand: asset('white-christmas', 'snow-cap.svg', 48, 16),
		'panel-top': asset('white-christmas', 'snow-lip.svg', 512, 14),
		'card-spot': asset('white-christmas', 'yeti.svg', 96, 96),
		pocket: asset('white-christmas', 'snowman.svg', 124, 128),
		flight: asset('white-christmas', 'rocket-santa.svg', 150, 80),
		'flight-lead': asset('white-christmas', 'reindeer.svg', 88, 64)
	}
};

/** Whether a theme carries localized trim art instead of a scene. */
export function isHolidayTrimTheme(themeId: string | null | undefined): boolean {
	return typeof themeId === 'string' && themeId in HOLIDAY_TRIM;
}

/** The trim asset for one theme + slot, or undefined when the slot is empty. */
export function holidayTrimAsset(
	themeId: string | null | undefined,
	slot: HolidayTrimSlot
): HolidayTrimAsset | undefined {
	if (themeId === null || themeId === undefined) return undefined;
	return HOLIDAY_TRIM[themeId]?.[slot];
}
