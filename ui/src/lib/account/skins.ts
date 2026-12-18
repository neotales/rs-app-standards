/**
 * Opt-in decorative skins for the sample workspace, independent of the
 * fourteen colour themes.
 *
 * A skin is structure plus optional art, never a palette: choosing a
 * skin changes `data-vael-skin` on the root element and the reserved
 * art slots in the shell, while `data-vael-theme` / `data-theme` (the
 * colour theme) are untouched. `professional` is the default and shows
 * no art. The other five skins each ship one header frieze (480x32) and
 * one vignette (160x96) as same-origin static SVGs under `/skins/`;
 * only the selected skin's files are ever requested, and only when the
 * data-saving gates below allow art at all.
 *
 * Suppression rules (enforced by the shell and the stylesheet):
 * - High-contrast themes and forced-colors mode suppress skins entirely
 *   (the effective skin falls back to `professional`).
 * - Save-Data, `prefers-reduced-data: reduce`, and `2g`/`slow-2g`
 *   connections skip the art files; structure stays, no request is made.
 * - Animation (currently only Winter Yuletide's slow drift) runs only
 *   under `prefers-reduced-motion: no-preference` with the user's
 *   skin-motion switch on and their motion preference not `reduced`.
 *   There is no flashing animation anywhere.
 */
export type SkinId =
	| 'professional'
	| 'winter-yuletide'
	| 'halloween'
	| 'st-patricks'
	| 'storybook'
	| 'pixel-chronicle';

/** One skin chooser option plus its same-origin art files, when it has art. */
export interface SkinOption {
	id: SkinId;
	label: string;
	description: string;
	/** Header frieze URL (480x32), absent for the professional default. */
	friezeSrc?: string;
	/** Vignette URL (160x96) for the navigator footer / status slot. */
	vignetteSrc?: string;
}

/** Skin options in chooser order, professional default first. */
export const SKIN_OPTIONS: readonly SkinOption[] = [
	{
		id: 'professional',
		label: 'Professional',
		description: 'No decorative art. The plain workspace structure.'
	},
	{
		id: 'winter-yuletide',
		label: 'Winter Yuletide',
		description: 'Slow snow and a light strand in the header frieze and a winter vignette.',
		friezeSrc: '/skins/winter-yuletide-frieze.svg',
		vignetteSrc: '/skins/winter-yuletide-vignette.svg'
	},
	{
		id: 'halloween',
		label: 'Halloween',
		description: 'Bats and crescent moons, plus a pumpkin cat vignette.',
		friezeSrc: '/skins/halloween-frieze.svg',
		vignetteSrc: '/skins/halloween-vignette.svg'
	},
	{
		id: 'st-patricks',
		label: 'St Patrick’s',
		description: 'A rainbow ribbon and shamrocks, plus a leprechaun and gold vignette.',
		friezeSrc: '/skins/st-patricks-frieze.svg',
		vignetteSrc: '/skins/st-patricks-vignette.svg'
	},
	{
		id: 'storybook',
		label: 'Storybook',
		description: 'Engraved vine corners and a sleeping dragon vignette.',
		friezeSrc: '/skins/storybook-chronicle-frieze.svg',
		vignetteSrc: '/skins/storybook-chronicle-vignette.svg'
	},
	{
		id: 'pixel-chronicle',
		label: 'Pixel Chronicle',
		description: 'A stepped brass frame with a mage vignette.',
		friezeSrc: '/skins/hd2d-chronicle-frieze.svg',
		vignetteSrc: '/skins/hd2d-chronicle-vignette.svg'
	}
];

/** Whether `value` names a known skin. */
export function isSkinId(value: unknown): value is SkinId {
	return typeof value === 'string' && SKIN_OPTIONS.some((option) => option.id === value);
}

/** Look up a skin option, falling back to the professional default. */
export function skinOption(id: string | null | undefined): SkinOption {
	return SKIN_OPTIONS.find((option) => option.id === id) ?? SKIN_OPTIONS[0];
}

/** Environment facts that suppress skins or their art. */
export interface SkinEnvironment {
	/** The resolved colour theme is a high-contrast theme. */
	highContrastTheme?: boolean;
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
 * The skin actually shown: high-contrast themes and forced colors
 * suppress skins entirely, so the effective skin is `professional`.
 */
export function effectiveSkin(skin: SkinId, env: SkinEnvironment): SkinId {
	if (env.highContrastTheme || env.forcedColors) return 'professional';
	return isSkinId(skin) ? skin : 'professional';
}

/**
 * Whether skin art files may be fetched: never for the professional
 * default, never when skins are suppressed, and never on Save-Data,
 * reduced-data, or 2g-class connections.
 */
export function shouldLoadSkinArt(skin: SkinId, env: SkinEnvironment): boolean {
	if (effectiveSkin(skin, env) === 'professional') return false;
	if (env.saveData || env.reducedData) return false;
	if (env.effectiveType === '2g' || env.effectiveType === 'slow-2g') return false;
	return true;
}
