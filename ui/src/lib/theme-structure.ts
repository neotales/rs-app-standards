/**
 * Selected-only Layer 1 structure loading (vael-themes v2).
 *
 * Layer 0 (the complete generated token sheet) is inlined in the document
 * head by `src/hooks.server.ts`, so colours paint instantly for every
 * theme. Each expressive theme's structure rules live in their own
 * stylesheet under `lib/themes/` and are fetched only when that theme is
 * the selected whole-theme preference — ordinary themes, `system`, and
 * high-contrast themes load nothing.
 *
 * Loading is race-proof: every call supersedes the previous one, stale
 * sheets are removed before the new one applies, and a failed load leaves
 * the usable base layout in place (with a console warning) rather than a
 * broken or half-themed shell. The stored preference is never touched;
 * this module only manages the `<link data-vael-theme-layer>` element.
 */
import { THEME_OPTIONS } from './theme.js';
import { expressiveThemeId as pickerExpressiveId } from './theme-scenes.js';
import winterYuletideUrl from './themes/winter-yuletide.css?url';
import halloweenUrl from './themes/halloween.css?url';
import stPatricksUrl from './themes/st-patricks.css?url';
import springEasterUrl from './themes/spring-easter.css?url';
import storybookUrl from './themes/storybook.css?url';
import pixelChronicleUrl from './themes/pixel-chronicle.css?url';
import vercelUrl from './themes/vercel.css?url';
import fantasyChristmasUrl from './themes/fantasy-christmas.css?url';
import whiteChristmasUrl from './themes/white-christmas.css?url';

/** Structure stylesheet URL per expressive theme ID (built asset chunks). */
export const THEME_STRUCTURE_URLS: Readonly<Record<string, string>> = {
	'winter-yuletide': winterYuletideUrl,
	halloween: halloweenUrl,
	'st-patricks': stPatricksUrl,
	'spring-easter': springEasterUrl,
	storybook: storybookUrl,
	'pixel-chronicle': pixelChronicleUrl,
	// Non-scene structure: loaded for the vercel theme alone, never via
	// the expressive/scene registry in theme-scenes.ts.
	vercel: vercelUrl,
	// Fantasy Christmas structure (own theme, no scene/trim sharing).
	'fantasy-christmas': fantasyChristmasUrl,
	// White Christmas structure (standard shell; trim art only).
	'white-christmas': whiteChristmasUrl
};

/**
 * Themes that deliberately keep the common Vaelstan shell geometry:
 * their Layer 1 structure sheets (padded/bordered framing and brand-type
 * overrides) are not loaded. Art eligibility is unaffected — theme
 * scenes still render through ThemeArt (e.g. the Pixel landscape in
 * the navigator rail foot). Revisit when cleaned structure sheets land.
 */
const COMMON_GEOMETRY_THEME_IDS: ReadonlySet<string> = new Set([
	'spring-easter',
	'storybook',
	'pixel-chronicle'
]);

/**
 * The expressive theme whose structure should load for a preference, or
 * null when the preference is ordinary/`system`/high-contrast (plain
 * base structure), has no structure file, or is a common-geometry theme
 * above. Derived from the generated picker metadata, never a hand-listed
 * theme set (the common-geometry exclusion is the one deliberate list).
 */
export function themeStructureId(preference: string | null | undefined): string | null {
	if (typeof preference === 'string' && COMMON_GEOMETRY_THEME_IDS.has(preference)) return null;
	if (typeof preference === 'string' && preference in THEME_STRUCTURE_URLS) return preference;
	const id = pickerExpressiveId(preference);
	if (id !== null && COMMON_GEOMETRY_THEME_IDS.has(id)) return null;
	return id !== null && id in THEME_STRUCTURE_URLS ? id : null;
}

let serial = 0;

function removeStructureLink(): void {
	document.head.querySelectorAll('link[data-vael-theme-layer]').forEach((link) => link.remove());
}

/**
 * Load the selected theme's Layer 1 structure, removing any previously
 * loaded theme's sheet first. Safe to call on every preference change:
 * rapid switches apply only the latest selection, and a failed load
 * leaves the base layout usable. Never throws.
 */
export async function loadThemeStructure(preference: string | null | undefined): Promise<void> {
	const mine = ++serial;
	if (typeof document === 'undefined') return;
	removeStructureLink();
	const id = themeStructureId(preference);
	if (id === null) return;
	const url = THEME_STRUCTURE_URLS[id];
	if (url === undefined) return;
	const link = document.createElement('link');
	link.rel = 'stylesheet';
	link.href = url;
	// The whole sheet is gated on forced-colors being off: the browser
	// stops applying it the moment forced colors engage and restores it
	// on exit, without discarding the stored preference.
	link.media = '(forced-colors: none)';
	link.dataset.vaelThemeLayer = id;
	document.head.appendChild(link);
	try {
		await new Promise<void>((resolve, reject) => {
			link.addEventListener('load', () => resolve(), { once: true });
			link.addEventListener('error', () => reject(new Error('failed')), { once: true });
		});
	} catch {
		link.remove();
		if (serial === mine) {
			console.warn(`[vael] theme structure failed to load for ${id}; base layout kept`);
		}
		return;
	}
	// A newer selection superseded this one while loading: drop the stale sheet.
	if (serial !== mine) link.remove();
}

/** Expressive theme IDs with structure files, in picker order (tests/docs). */
export function themeStructureIds(): string[] {
	return THEME_OPTIONS.map((option) => option.value).filter(
		(value) => themeStructureId(value) !== null
	);
}
