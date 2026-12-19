/**
 * Configurable dashboard (`/dashboard`): typed widget registry, strict
 * YAML v1 contract, canonical export and browser-local persistence.
 * See this folder's README for the full contract. Public route and
 * schema are held for reviewer signoff; nothing here fetches, embeds,
 * executes scripts or follows links on import.
 */
export {
	DASHBOARD_LIMITS,
	type ChecklistItem,
	type DashboardConfig,
	type DashboardWidget,
	type LauncherIcon,
	type LauncherLink,
	type WidgetKind,
	type WidgetSettings,
	type WidgetFor,
	type WidgetSettingsByKind,
	type WidgetWidth
} from './types.js';
export {
	KNOWN_INTERNAL_ROUTES,
	defaultChecklistItems,
	defaultLauncherLinks,
	defaultSettingsFor,
	isSafeDashboardUrl,
	validateDashboardConfig,
	valueDepth,
	type ValidationResult
} from './schema.js';
export {
	YAML_PARSER_PACKAGE,
	exportDashboardYaml,
	parseDashboardYaml,
	utf8ByteLength,
	withinCanonicalByteCap,
	type ImportResult
} from './yaml.js';
export {
	DASHBOARD_STORAGE_KEY,
	clearSavedDashboard,
	loadDashboard,
	saveDashboard,
	type DashboardStorage,
	type LoadDashboardResult,
	type SaveDashboardResult
} from './storage.js';
export {
	WIDGET_REGISTRY,
	createWidget,
	widgetDefinition,
	type RegistryIcon,
	type WidgetDefinition
} from './registry.js';
export { DEFAULT_DASHBOARD, defaultDashboard } from './sample.js';
