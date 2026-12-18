/**
 * Opt-in decorative skins for the sample workspace, independent of the
 * fourteen colour themes.
 *
 * A skin is a complete optional environment, never a palette: choosing
 * one changes `data-vael-skin` on the root element (Layer 1 structure in
 * `app.css`, keyed on the shared `--vael-*` tokens) and shows that skin's
 * Layer 2 art, while `data-vael-theme` / `data-theme` (the colour theme)
 * and the editor palette/engine choices are untouched. `professional`
 * is the default and shows no art. Each expressive skin ships one
 * panorama scene (1440x420) and one companion close-up (400x360) as
 * same-origin static SVGs under `/skins/`; only the selected skin's
 * files are ever requested, and only when the data-saving gates below
 * allow art at all. All art is static — nothing animates.
 *
 * Budgets (vael-themes v2): Layer 1 structure rules per skin stay within
 * 6 KiB gzip, and Layer 2 art within 15 KiB gzip per skin. Both are
 * enforced in `tests/skins.test.ts`; see the README for the current
 * measured sizes of the shipped illustration pairs.
 *
 * Suppression rules (enforced by the shell and the stylesheet):
 * - High-contrast themes and forced-colors mode suppress skins entirely
 *   (the effective skin falls back to `professional`).
 * - Save-Data, `prefers-reduced-data: reduce`, and `2g`/`slow-2g`
 *   connections skip the art files; structure stays, no request is made.
 */
export type SkinId =
	| 'professional'
	| 'winter-yuletide'
	| 'halloween'
	| 'st-patricks'
	| 'spring-easter'
	| 'storybook'
	| 'pixel-chronicle';

/** One skin chooser option plus its same-origin art files, when it has art. */
export interface SkinOption {
	id: SkinId;
	label: string;
	description: string;
	/** Panorama scene URL (1440x420), absent for the professional default. */
	sceneSrc?: string;
	/** Companion close-up URL (400x360), absent for the professional default. */
	hearthSrc?: string;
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
		description: 'Christmas panorama and a hearth close-up.',
		sceneSrc: '/skins/winter-yuletide-scene.svg',
		hearthSrc: '/skins/winter-yuletide-hearth.svg'
	},
	{
		id: 'halloween',
		label: 'Halloween',
		description: 'Moonlit rooftops and a lantern close-up.',
		sceneSrc: '/skins/halloween-scene.svg',
		hearthSrc: '/skins/halloween-hearth.svg'
	},
	{
		id: 'st-patricks',
		label: 'St Patrick’s',
		description: 'Rolling hills and a rainbow, with a companion close-up.',
		sceneSrc: '/skins/st-patricks-scene.svg',
		hearthSrc: '/skins/st-patricks-hearth.svg'
	},
	{
		id: 'spring-easter',
		label: 'Spring Easter',
		description: 'Orchard blossom and decorated eggs, with a close-up.',
		sceneSrc: '/skins/spring-easter-scene.svg',
		hearthSrc: '/skins/spring-easter-hearth.svg'
	},
	{
		id: 'storybook',
		label: 'Storybook',
		description: 'An engraved folio world, with a companion close-up.',
		sceneSrc: '/skins/storybook-scene.svg',
		hearthSrc: '/skins/storybook-hearth.svg'
	},
	{
		id: 'pixel-chronicle',
		label: 'Pixel Chronicle',
		description: 'A stepped pixel landscape, with a companion close-up.',
		sceneSrc: '/skins/pixel-chronicle-scene.svg',
		hearthSrc: '/skins/pixel-chronicle-hearth.svg'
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
