/**
 * Theme preference handling for the shared Astra themes.
 *
 * Picker metadata (options, groups, labels, order, swatches, the `system`
 * fallback pair, and the storage key) comes from the generated
 * `app-standards-themes/src/builtins/picker.json`, which the Rust registry
 * in `app-standards-themes` produces and drift-checks (`themes picker` /
 * `themes check`). Nothing theme-specific is hand-listed in this app.
 *
 * A preference is either `system` or one built-in theme id. `system` is a
 * preference, never a theme id: applying it removes both data attributes so
 * the bare stylesheet block (plus its `prefers-color-scheme` fallback)
 * resolves the theme. Named themes set `data-vael-theme` and `data-theme`
 * to the pair the generated stylesheet selectors expect.
 *
 * Applying a theme only touches attributes on the root element, so editor
 * focus, selection, scroll, and drafts are untouched — switching themes
 * never remounts anything.
 */
import pickerData from '../../../app-standards-themes/src/builtins/picker.json';

/** One picker swatch: a named token colour copied from a theme. */
export interface ThemeSwatch {
	name: string;
	value: string;
}

/** Picker metadata for one preference, including the `system` preference. */
export interface ThemeOption {
	value: string;
	label: string;
	mode: 'dark' | 'light' | null;
	group: string | null;
	order: number;
	swatches: ThemeSwatch[];
}

/** One picker section: the system preference, or one theme group. */
export interface ThemePickerSection {
	id: string;
	label: string;
	options: ThemeOption[];
}

interface RawPickerEntry {
	id: string;
	label: string;
	mode: 'dark' | 'light' | null;
	group: string | null;
	order: number;
	swatches: ThemeSwatch[];
}

interface PickerMetadata {
	version: number;
	storageKey: string;
	system: { preference: string; dark: string; light: string };
	groups: { id: string; label: string; order: number }[];
	prepaintModes: Record<string, string>;
	themes: RawPickerEntry[];
}

const rawPicker = pickerData as unknown as PickerMetadata;
const picker = {
	...rawPicker,
	themes: rawPicker.themes.map((entry): ThemeOption => ({
		value: entry.id,
		label: entry.label,
		mode: entry.mode,
		group: entry.group,
		order: entry.order,
		swatches: entry.swatches
	}))
};

/** Storage key shared with the generated prepaint script. */
export const THEME_STORAGE_KEY: string = picker.storageKey;

/** Fallback pair the `system` preference resolves to, per colour scheme. */
export const SYSTEM_THEME_IDS = picker.system;

/** Picker groups in display order (system is a separate first section). */
export const THEME_GROUPS = picker.groups;

/** All preferences in generated picker order, `system` first. */
export const THEME_OPTIONS: ThemeOption[] = picker.themes;

/** Grouped preferences for the appearance picker, in display order. */
export const THEME_PICKER_SECTIONS: ThemePickerSection[] = [
	{
		id: 'system',
		label: 'System',
		options: THEME_OPTIONS.filter((option) => option.value === picker.system.preference)
	},
	...picker.groups.map((group) => ({
		id: group.id,
		label: group.label,
		options: picker.themes
			.filter((option) => option.group === group.id)
			.sort((a, b) => a.order - b.order)
	}))
];

export type ThemePreference = string;

/** Look up a preference by id, falling back to `system`. */
export function themeOption(value: string | null | undefined): ThemeOption {
	return (
		THEME_OPTIONS.find((option) => option.value === value) ??
		THEME_OPTIONS.find((option) => option.value === picker.system.preference) ??
		THEME_OPTIONS[0]
	);
}

/** Whether `value` names a generated preference. */
export function isThemePreference(value: unknown): value is ThemePreference {
	return typeof value === 'string' && THEME_OPTIONS.some((option) => option.value === value);
}

/** Read the stored preference, defaulting to `system`. Never throws. */
export function readThemePreference(): ThemePreference {
	try {
		const stored = localStorage.getItem(THEME_STORAGE_KEY);
		return isThemePreference(stored) ? stored : picker.system.preference;
	} catch {
		return picker.system.preference;
	}
}

/** Persist the preference for the next load. Never throws. */
export function storeThemePreference(preference: ThemePreference): void {
	try {
		localStorage.setItem(THEME_STORAGE_KEY, preference);
	} catch {
		// Private mode or full storage: the live switch still applies.
	}
}

/**
 * Apply a preference to a root element by setting or removing the
 * `data-vael-theme` / `data-theme` attributes the generated
 * stylesheet keys on.
 */
export function applyThemePreference(preference: ThemePreference, root: HTMLElement): void {
	const option = themeOption(preference);
	if (option.mode === null) {
		root.removeAttribute('data-vael-theme');
		root.removeAttribute('data-theme');
		return;
	}
	root.setAttribute('data-vael-theme', option.value);
	root.setAttribute('data-theme', option.mode);
}
