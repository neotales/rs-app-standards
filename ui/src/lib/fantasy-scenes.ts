/**
 * Fantasy Christmas localized scenes: four small original transparent
 * WebPs (120px wide, native aspect, no cropping or upscaling), each
 * placed singly in one bounded slot and rendered only for the fantasy
 * theme under the same art gates as every other theme
 * (`shouldLoadThemeArt` — forced colors, Save-Data, reduced-data, and
 * 2g-class connections request nothing). No animation, no overlay, and
 * no classic-Christmas art: this catalogue is independent of the
 * portrait pack and shares no asset with classic Christmas (the
 * theme's own lights/snow trim in `holiday-trim.ts` is accounted
 * separately below). Files are 120px Box-filter downscales of the
 * uncropped masters, encoded lossy WebP quality 60 with reduced alpha
 * quality to fund the trim inside the same budget. Payload: the four
 * scenes are 13,130 raw bytes and 13,222 bytes as the sum of per-file
 * `gzipSync` sizes; with the evergreen-lights/snow-cap/snow-lip trim
 * (1,530 gzip bytes) and the embedded CSS snow data URI measured
 * dynamically from the Layer 1 sheet (224 gzip bytes) the honest
 * aggregate is 14,976 gzip bytes, inside the 15 KiB Layer 2 budget
 * (asserted in tests/theme-art.test.ts).
 */

/** One fantasy scene file (same-origin static WebP). */
export interface FantasyScene {
	/** Scene id (also the file stem under /skins-fantasy/). */
	id: string;
	/** Same-origin URL. */
	src: string;
	/** Intrinsic width in px (rendered at exactly this size). */
	width: number;
	/** Intrinsic height in px. */
	height: number;
	/** Bounded slot the scene occupies. */
	spot: FantasySpot;
}

/** Bounded decorative slot for a fantasy scene. */
export type FantasySpot = 'panel-spot' | 'pocket' | 'sheet-spot' | 'card-spot';

/** The four scenes, by context: goblin snowblower duel in the navigator
 *  pocket, orc Santa gift parade peeking over the panel header, blizzard
 *  caster on the view-panel card corner, healer cookie break in the sheet. */
export const FANTASY_SCENES: readonly FantasyScene[] = [
	{
		id: 'gift-parade',
		src: '/skins-fantasy/gift-parade.webp',
		width: 120,
		height: 114,
		spot: 'panel-spot'
	},
	{
		id: 'snowblower',
		src: '/skins-fantasy/snowblower.webp',
		width: 120,
		height: 99,
		spot: 'pocket'
	},
	{
		id: 'cookie-break',
		src: '/skins-fantasy/cookie-break.webp',
		width: 120,
		height: 93,
		spot: 'sheet-spot'
	},
	{
		id: 'snow-spell',
		src: '/skins-fantasy/snow-spell.webp',
		width: 120,
		height: 110,
		spot: 'card-spot'
	}
];

/** The fantasy scene for one slot, or undefined for other themes/slots. */
export function fantasyScene(
	spot: FantasySpot,
	themeId: string | null | undefined
): FantasyScene | undefined {
	if (themeId !== 'fantasy-christmas') return undefined;
	return FANTASY_SCENES.find((scene) => scene.spot === spot);
}
