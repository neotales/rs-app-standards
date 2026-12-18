# app-standards-themes

Shared Astra theme definitions for every surface in this repository. This crate is
**runnable**: it owns the twenty-two built-in themes below as JSON, validates them, and
generates the deterministic CSS sheet, picker metadata, and prepaint script consumed
by web surfaces. Desktop, mobile, backend, and web surfaces themselves remain planned;
they will consume these definitions rather than fork them.

Canonical public standard:
<https://github.com/neotales/docs/blob/dev/standards/vael-themes.md>

## Built-in themes

One registry in `src/lib.rs` assigns every built-in a picker label, group, and
per-group order; modes and token values always come from the JSON files. Picker
order is group order (VaelJS, Bright, Muted, Classic, Contrast, Expressive), then the
per-group order below. The twenty-two palettes are original 31-token adaptations:
the Jade values are reworked from the public VaelJS Zen Garden anchors (canvas
accents such as `#040C08` / `#6CE8A5` / `#D4A843` for Shades of Jade), with the
remaining tokens (status tints, charts, borders) authored here to pass the
matrix below — no site CSS is copied.

| ID | Mode | Group (order) | Role |
|---|---|---|---|
| `shades-of-jade` | dark | VaelJS (0) | Deep green-black, jade accent, gold charts |
| `osaka-jade` | dark | VaelJS (1) | Soft green-charcoal, jade accent |
| `jade-citadel` | dark | VaelJS (2) | Purple-ink surfaces, jade accent, gold strong borders/focus |
| `jade-scroll` | light | VaelJS (3) | Warm ivory paper, deep jade accent |
| `midnight-cobalt` | dark | Bright (0) | Deep navy, bright cobalt accent text/focus |
| `alabaster-cobalt` | light | Bright (1) | Pale cobalt canvas, cobalt accent |
| `obsidian-silver` | dark | Muted (0) | Cool graphite, silver accent |
| `alabaster-silver` | light | Muted (1) | Silver-grey canvas, graphite-slate accent |
| `obsidian-slate` | dark | Muted (2) | Muted cool graphite, steel-slate accent |
| `alabaster-creme` | light | Muted (3) | Warm ivory crème, warm graphite accent |
| `obsidian-amethyst` | dark | Classic (0) | Default dark signature; `system` dark fallback |
| `alabaster-amethyst` | light | Classic (1) | Default light signature; `system` light fallback |
| `vercel` | dark | Classic (2) | Neutral near-black canvas (`#0A0A0A`), lifted `#111111` surfaces, graphite hairlines, warm-white primary action; non-scene dark structure (no holiday art) |
| `high-contrast-dark` | dark | Contrast (0) | High-contrast dark (`2px` borders) |
| `high-contrast-light` | light | Contrast (1) | High-contrast light (`2px` borders) |
| `winter-yuletide` | dark | Expressive (0) | Christmas lodge: fir-black surfaces, cranberry accent, brass text/borders |
| `halloween` | dark | Expressive (1) | Charcoal and ink-black surfaces, low-contrast graphite dividers, smoky violet strong borders, pumpkin-orange accent, lantern-amber text |
| `st-patricks` | light | Expressive (2) | Oat-cream surfaces, deep moss accent, gilt focus ring |
| `spring-easter` | light | Expressive (3) | Cream surfaces, blossom-pink accent, plum ink |
| `storybook` | light | Expressive (4) | Warm ivory canvas, cream paper surfaces, dark ink-green text/borders, oxblood accent/bookmark, dark gilt chart accent |
| `fantasy-christmas` | dark | Expressive (6) | Deep spruce and dark walnut surfaces, parchment-ivory ink, cranberry accent, antique-brass text/borders; separate from classic Christmas |
| `pixel-chronicle` | dark | Expressive (5) | Plum-indigo surfaces, hot-gold accent, apricot text |

`system` is a **preference, not a theme ID**. It is never a built-in ID, never a
CSS selector value, and is rejected as a JSON `id`. A consumer resolves `system`
itself against `prefers-color-scheme`; the generated bare `:root` block below is
the no-JavaScript equivalent (dark by default, light under the media query).

## JSON source format (schema version 1)

One JSON file per built-in theme lives in `src/builtins/<id>.json` and is embedded
directly with `include_str!`. That JSON is the single source of truth: Rust values,
CSS, and the checked-in generated sheet are all derived from it, never edited in
parallel.

```json
{
  "schema_version": 1,
  "id": "obsidian-amethyst",
  "mode": "dark",
  "tokens": {
    "--vael-bg-canvas": "#101012"
  }
}
```

Parsing is strict and bounded (at most 64 KiB):

- Exactly the fields `schema_version`, `id`, `mode`, and `tokens`; missing or
  extra fields — at the top level or inside `tokens` — are rejected, as are
  duplicate fields.
- `schema_version` must be the number `1`.
- `id` must be safe kebab-case: 1–64 characters, starting with a lowercase ASCII
  letter, then lowercase ASCII letters, digits, or single hyphens, never ending
  in a hyphen. The reserved ID `system` is rejected.
- `mode` must be exactly `dark` or `light`.
- `tokens` must contain exactly the 31 color tokens in the table below.
- Every token value must be a `#RRGGBB` hex color (case-insensitive on input,
  normalised to uppercase). Named colors, `rgb()`/`hsl()`/`oklch()`, `var()`,
  `url()`, 3/4/8-digit hex, and any value containing whitespace or CSS syntax
  are rejected, so a token can never break out of its declaration.

## Color tokens (complete v1 public table)

All tokens are flat `--vael-*` CSS custom properties carrying a `#RRGGBB` color.
There are no aliases, references, or per-app forks in v1.

| Token | Semantic role |
|---|---|
| `--vael-bg-canvas` | Page / app shell background |
| `--vael-bg-surface` | Cards, nav bars, sidebars, primary containers |
| `--vael-bg-elevated` | Popovers, hover rows, raised panels, inline-code surface |
| `--vael-bg-sunken` | Code blocks, inset logs, sunken inputs |
| `--vael-bg-scrim` | Modal backdrop scrim |
| `--vael-border-subtle` | Hairline dividers inside surfaces |
| `--vael-border-default` | Standard card, input, and sidebar borders |
| `--vael-border-strong` | Active control borders and high-emphasis dividers (interactive boundary) |
| `--vael-text-primary` | Headings and primary body copy |
| `--vael-text-secondary` | Body subcopy and secondary UI labels |
| `--vael-text-muted` | Captions, metadata, placeholders |
| `--vael-accent-solid` | Primary action fill |
| `--vael-accent-hover` | Primary action hover fill |
| `--vael-accent-text` | Prose links and inline accent text |
| `--vael-accent-tint` | Selected nav item, active pill, subtle badge fill |
| `--vael-text-on-accent` | Foreground text/icon inside `--vael-accent-solid` |
| `--vael-focus-ring` | `:focus-visible` outline color |
| `--vael-house-purple` | House badge purple: exactly `#C084FC` (dark) / `#6D28D9` (light) |
| `--vael-status-success` | Verified / healthy / passed foreground |
| `--vael-status-success-tint` | Success tint surface |
| `--vael-status-warn` | Pending / warning foreground |
| `--vael-status-warn-tint` | Warning tint surface |
| `--vael-status-danger` | Error / failed / destructive foreground |
| `--vael-status-danger-tint` | Danger tint surface |
| `--vael-status-info` | Informational foreground (indigo, never cyan) |
| `--vael-status-info-tint` | Info tint surface |
| `--vael-chart-1` | Chart series 1 (amber role) |
| `--vael-chart-2` | Chart series 2 (green role) |
| `--vael-chart-3` | Chart series 3 (indigo role) |
| `--vael-chart-4` | Chart series 4 (rose role) |
| `--vael-chart-5` | Chart series 5 (purple role) |

Astra is deliberately restrained: layered surfaces (canvas → surface →
elevated, with sunken stepped the other way; all four steps distinct in every
non-high-contrast palette), crisp small radii, flat 1px hairlines (`2px` in
high-contrast themes), and a per-family primary accent (amethyst in the classic
pair, jade/gold in the VaelJS themes, cobalt in the bright pair, silver/slate in
the muted pairs) under the constant house-purple badge token. The seven
Expressive themes carry bespoke palettes of their own (fir/cranberry/brass,
charcoal/ink with smoky violet and pumpkin orange, oat/moss/gilt,
cream/blossom, warm ivory/cream paper with ink green and oxblood,
plum/hot-gold, and deep spruce/walnut with cranberry and antique brass)
under exactly the same validation matrix — no shared or lazy
palette substitutes.

## Validation matrix

This matrix was fixed before the palettes were tuned and is enforced by
`Theme::validate` for every built-in and every parsed custom theme. Contrast is
the WCAG relative-luminance ratio. The four surfaces are `--vael-bg-canvas`,
`--vael-bg-surface`, `--vael-bg-elevated`, and `--vael-bg-sunken`;
`--vael-bg-scrim` sits behind modal content and carries no text, and the subtle /
default hairline borders are decorative dividers, so neither is in the text
matrix. A theme is high-contrast when its ID starts with `high-contrast-` (the
reserved high-contrast family); only the text/status thresholds change.

| Check | Requirement |
|---|---|
| `--vael-text-primary`, `--vael-text-secondary`, `--vael-text-muted` on each of the four surfaces | ≥ 4.5:1 (≥ 7.0:1 high-contrast) |
| Each `--vael-status-*` foreground on its own `--vael-status-*-tint` | ≥ 4.5:1 (≥ 7.0:1 high-contrast) |
| `--vael-text-on-accent` against `--vael-accent-solid` and `--vael-accent-hover` | ≥ 5.0:1 |
| `--vael-accent-text` (links) on each of the four surfaces | ≥ 5.0:1 |
| `--vael-focus-ring` and `--vael-border-strong` (interactive boundaries) on each of the four surfaces | ≥ 3.0:1 |
| Mode split on `--vael-bg-canvas` relative luminance | dark < 0.179 ≤ light |
| `--vael-house-purple` | exactly `#C084FC` in dark themes, `#6D28D9` in light themes |

Zero cyan/teal/sky, checked per token with meaningful chroma only:

| Space | Meaningful when | Banned hue (inclusive) |
|---|---|---|
| HSL | saturation ≥ 15% | 165°–205° |
| OKLCH | chroma ≥ 0.05 | 172°–238° |

Near-neutral grays below those chroma floors are exempt in that space because
their hue is not perceptually meaningful; saturated colors must clear both
spaces.

## Generated CSS

`generate_css` renders built-ins (or any validated theme set containing a dark
and a light fallback) deterministically — sorted by theme ID, fixed token
order, no timestamps:

1. A bare `:root` block with the dark signature (`obsidian-amethyst` for the
   built-ins), immediately followed by
   `@media (prefers-color-scheme: light) { :root { … alabaster-amethyst … } }`.
   This is the system fallback when no `data-vael-theme` attribute is set.
2. One block per theme:
   `:root[data-vael-theme="<id>"][data-theme="<mode>"]`, so `data-theme` always
   matches the theme's real mode.
3. `color-scheme: dark | light` in every block.
4. The color tokens above, plus fixed structure tokens:
   `--vael-font-sans` / `--vael-font-display` (`IBM Plex Sans`, …),
   `--vael-font-mono` (`JetBrains Mono`, …), `--vael-radius-sm/md/lg`
   (`2px`/`4px`/`6px`), `--vael-border-width` (`1px`, or `2px` for
   high-contrast IDs), `--vael-border-style: solid`, and
   `--vael-skin-tier: minimal`.

The checked-in `src/builtins/generated.css` is the generated sheet itself. The
drift check (`check_builtin_generated_parity`, exercised by `themes check` and
the test suite) fails if any generated artifact no longer matches what the
registry and JSON sources generate. Regenerate all three snapshots with:

```sh
cargo run --locked -- themes css > app-standards-themes/src/builtins/generated.css
cargo run --locked -- themes picker > app-standards-themes/src/builtins/picker.json
cargo run --locked -- themes prepaint > app-standards-themes/src/builtins/prepaint.js
cargo run --locked -- themes prepaint > ui/static/theme-prepaint.js
```

The CSS sheet must stay ≤ 4096 bytes gzipped (enforced by a test; all twenty-two
themes gzip to just under the 4,096-byte budget (named blocks carry tokens only and inherit the theme-independent fixed lines from the bare-root block)), so it can be
inlined before first paint. The complete sheet — bare-`:root` fallback pair
plus every named theme block — is the artifact that must fit the budget;
there is no per-theme lazy colour sheet.

## Generated picker metadata and prepaint script

`generate_picker_json` renders `src/builtins/picker.json` from the same
registry (metadata `version` 2, `PICKER_METADATA_VERSION`): the shared v2
`storageKey` (`THEME_PREFERENCE_STORAGE_KEY`,
`...:theme-preference:v2`), the `legacyStorageKey`
(`LEGACY_THEME_PREFERENCE_STORAGE_KEY`, the v1 key), the
`personalSettingsStorageKey` (`PERSONAL_SETTINGS_STORAGE_KEY`), the `system`
fallback pair (`SYSTEM_DARK_ID` / `SYSTEM_LIGHT_ID`), and a `migration`
object carrying `legacySkins` (the `LEGACY_SKIN_MIGRATION` skin→theme table)
and `highContrastThemeIds`; then the groups in display order, a
`prepaintModes` id→mode map, and `themes`: the `system` preference first (mode
and group `null`, dark/light canvas and accent swatches), then every theme in
picker order with named `Canvas` / `Surface` / `Accent` swatches copied from
its tokens. Web consumers import this file directly; they must not hand-list
theme options, groups, modes, swatches, storage keys, or the migration table.

`generate_prepaint_js` renders `src/builtins/prepaint.js`: a dependency-free
script that reads the stored v2 preference and sets `data-vael-theme` /
`data-theme` before first paint (`system` and unknown values set nothing).
When no v2 value is present it migrates legacy v1 data first, following
exactly the precedence of `resolve_whole_theme_preference`: a present v2
choice (including `system`) always wins; otherwise a valid high-contrast
legacy theme beats a legacy skin; otherwise a valid non-`professional` legacy
skin (the `skin` field of the personal-settings JSON) migrates to its whole
theme even over a stored v1 colour; otherwise the valid legacy colour — or
`system` — is preserved. The resolved value is written to the v2 key
best-effort before it is applied, so denied or malformed storage never blocks
paint, corrupt personal-settings JSON simply yields no skin, legacy keys are
read but never rewritten, and a stale skin can never reapply after migration.
The web app ships a generated copy at `ui/static/theme-prepaint.js`, loaded
from `app.html`; a UI test drift-checks it against the snapshot here. Never
hand-copy the mode map, skin map, or storage keys into a template — hydration
must resolve through the same generated metadata so it cannot overwrite the
prepaint result with a competing hand-written mapping.

## Shell hooks for later skins

The web slice marks its stable shell regions with `data-vael-part` attributes
for future structure skins to target without depending on component internals:
`shell`, `app-header`, `navigator` (one per rendered navigator), `editor`,
`chat`, `status` (status bar), `status-alert` (one per rendered alert), and
`appearance-dialog`. Hooks are presentational anchors only — they carry no
state, and skins must not rely on them for behaviour.

## Rust API

- `Theme::from_json_str(&str) -> Result<Theme, ThemeError>` — strict parse plus
  full validation (schema, ID, mode, colors, hue ban, contrast matrix).
- `Theme::new(ThemeId, ThemeMode, ThemeTokens) -> Result<Theme, ThemeError>` —
  validated constructor for programmatically built themes.
- `Theme::to_json_string(&self) -> String` — canonical schema-v1 JSON.
- `ThemeId::new(&str)`, `ThemeMode::parse(&str)`, `Color::parse(&str)` — the
  typed building blocks, each rejecting unsafe input with a contextual error.
- `Color::relative_luminance`, `Color::contrast_ratio`, `Color::to_hsl`,
  `Color::to_oklch` — the color math behind the matrix.
- `builtin_themes() -> Result<Vec<Theme>, ThemeError>` — the twenty-two embedded
  themes, sorted by ID.
- `builtin_picker_entries() -> Result<Vec<PickerEntry>, ThemeError>` — picker
  metadata (label, group, order, mode, named swatches) in display order;
  `ThemeGroup` / `THEME_GROUPS` name the six picker groups.
- `THEME_PREFERENCE_STORAGE_KEY` (v2), `LEGACY_THEME_PREFERENCE_STORAGE_KEY`
  (v1), `PERSONAL_SETTINGS_STORAGE_KEY`, `LEGACY_SKIN_MIGRATION`, and
  `PICKER_METADATA_VERSION` (2) — the shared storage/migration constants the
  generated picker and prepaint artifacts are built from.
- `resolve_whole_theme_preference(&[Theme], Option<&str>, Option<&str>, Option<&str>) -> WholeThemePreference`
  — the pure v1-to-v2 precedence resolver (present v2 wins; then
  high-contrast legacy; then legacy skin; then legacy colour or `system`)
  that the generated prepaint script implements in JavaScript.
- `generate_css(&[Theme]) -> Result<String, ThemeError>`,
  `generate_picker_json(&[Theme]) -> Result<String, ThemeError>`, and
  `generate_prepaint_js(&[Theme]) -> Result<String, ThemeError>` — the three
  deterministic generated artifacts (the latter two require exactly the
  registry set).
- `check_builtin_css_parity()` (CSS only) and
  `check_builtin_generated_parity()` (CSS + picker + prepaint), with
  `embedded_css_snapshot()` / `embedded_picker_snapshot()` /
  `embedded_prepaint_snapshot()` returning the checked-in artifacts.

`ThemeError` variants are stable and contextual (they name the theme field or
token at fault); invalid color values are never echoed into error messages.

## Presentation boundary (what this crate does not own)

This crate is the single source for palettes, modes, picker metadata
(labels, groups, order, swatches), storage keys, and the legacy-skin
migration — in every consumer. Platform presentation stays with each
platform: web Layer 1 structure CSS and Layer 2 art files, display fonts,
and theme-specific editor follow recipes are owned by the consuming app
(in this repo: `ui/src/lib/themes/<id>.css`, `ui/src/lib/theme-scenes.ts`,
and `ui/src/lib/editor/follow-palettes.json`), keyed solely on the shared
theme ID from `picker.json`. A non-web consumer discovers the expressive
themes and their labels/groups/modes from the same generated picker
metadata and binds its own equivalent presentation to those IDs; the web
implementation in this repo is the reference for what each ID should look
like. Structure/art assets never introduce a second preference or pairing.

## Non-goals

No dynamic runtime theming engine, no user-uploaded themes beyond a single
validated JSON file checked through the CLI, no per-theme structure or art
assets in this crate (the expressive whole-theme palettes ship here; structure
and art layers are downstream), no seasonal auto-switching, and no `system`
theme ID — `system` stays a consumer-side preference forever.
