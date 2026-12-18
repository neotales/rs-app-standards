# app-standards web UI

First web slice of the reference app: a searchable sample workspace with
editable files and live theme switching, built with SvelteKit as separate
reloadable views — Workspace (`/`), Logs (`/logs`), Diagnostics
(`/diagnostics`), Chat (`/chat`), Components (`/components/forms`,
`/components/lists`, and `/components/ai`), and Appearance (`/appearance`) — linked
from one slim header (a navigation sheet on narrow screens). Editor saves
and the theme preference stay in the browser's local storage. There is no
sign-in: the top-right menu is a browser-local profile only.

Which artifact you built decides whether a backend exists at all (the
header shows a mode indicator for the build you are running):

- **Server build** (`pnpm build`, the default): chat, server logs, and
  diagnostics use the same-origin `app-standards-server` APIs. Run the
  backend (see `../app-standards-server/README.md`) and open the UI
  through it. Chat sends only the typed text to the loopback server on
  the same origin; workspace files are never shared automatically.
- **Static build** (`pnpm build:static`, and `pnpm dev`): a preview for
  static hosts with no backend. It makes no `/api/*` requests at all:
  Logs shows a bounded browser-local activity log recorded from real
  actions, Diagnostics derives counts from that log, and Chat is an
  informational panel with no composer. Rebuild to switch artifacts;
  both write to `build/`.

## Run

```sh
pnpm install
pnpm dev          # static-mode dev server at http://localhost:4187 (browser-local views)
pnpm build        # server-mode build in build/ (for app-standards-server)
pnpm build:static # static-mode build in build/ (preview/static host; no backend requests)
pnpm check        # svelte-check
pnpm lint         # prettier + eslint + zero-cyan gate
pnpm test         # vitest (unit, component, axe, zero-cyan)
```

`APP_STANDARDS_BACKEND_MODE` is validated at build time (`server`,
`static`, or unset = server); an unknown value fails the build. The mode
is never probed at runtime — a static artifact simply never calls
`/api/*`. Serving the wrong artifact is visible from the header mode
label, and a server-mode build on a host with no backend ends terminally
on the first 404 instead of retrying.

Static hosting needs an SPA fallback so direct loads and reloads of
`/logs`, `/diagnostics`, `/chat`, `/components/forms`, `/components/lists`,
`/components/ai`, and `/appearance` reach the app (the
build also prerenders each route to a `.html` file). Missing asset files
and `/api/*` must stay plain 404s, never the HTML shell. The nginx
equivalent of the tested rules is:

```nginx
location /api/ { default_type text/plain; return 404 "Not found.\n"; }
location ~* \.[a-z0-9]+$ { try_files $uri =404; }
location / { try_files $uri $uri.html $uri/index.html /index.html; }
```

`app-standards-server` already follows the same rules with no server
changes: extensionless view paths fall back to `index.html`, `/api/*`
is never swallowed, and missing assets stay 404. A `favicon.ico` built
from the app icon ships in `static/`, so `/favicon.ico` resolves in
every build instead of 404ing.

## What it does

- Eight bundled example project files ("fieldnotes") in a Files/Search
  navigator (260px aside on wide screens, a sheet on narrow ones).
- Literal, case-insensitive search over the current file contents —
  including unsaved edits. Selecting a result jumps the editor caret to
  the match.
- One active file at a time in a line-numbered editor with per-file
  drafts, dirty indicators, Save (button or Cmd/Ctrl+S), and Reset behind
  a confirmation. Saved content persists in local storage; storage
  failures are shown instead of hiding the draft. Reset rebuilds the
  document with fresh undo history, so discarded edits cannot be undone
  back. Pressing Escape inside the editor moves focus to the editor
  picker in the toolbar (a visible "Esc to editor controls" hint and an
  `aria-describedby` name it; engine popups still dismiss on their first
  Escape). In the plain-text fallback, Tab indents in place while
  Shift+Tab is left to native reverse focus traversal and never rewrites
  the selection. The editor lives in the persistent shell layout, hidden
  (not unmounted) on other views, so navigating away and back preserves
  the draft, caret, scroll, and undo history as well as the chat
  conversation; a hard reload starts fresh, as before.
- Two editor engines behind a labelled picker in the editor toolbar:
  CodeMirror 6 by default (lazy-loaded), Monaco only on explicit choice
  with a fine pointer — never on touch, where the option is disabled —
  and a plain-textarea fallback if an engine fails to load. Switching
  engines keeps the document, caret, and focus; undo history does not
  transfer. Theme switches restyle either editor from the same
  `--vael-*` tokens (syntax colours included) without remounting.
  One shared path mapping (`src/lib/editor/languages.ts`) tokenizes the
  same files the same way in both engines: JSON/YAML plus the JavaScript
  family (`js`/`jsx`/`mjs`/`cjs` and `ts`/`tsx`/`mts`/`cts`), coloured by
  the same palette roles in Follow-application and preset palettes —
  TypeScript files are syntax-coloured, not plain text. Monaco registers
  its real TypeScript/JavaScript languages and serves them from the
  bundled local TypeScript worker (same-origin build output, never a
  CDN). The worker keeps syntax validation only: semantic/project
  diagnostics are off, because the sample files are standalone and their
  sibling imports would otherwise surface as false errors. Switching
  engines or palettes still preserves drafts, caret, and selection.
  Independent editor palettes (Personal settings → Editor palette,
  beside Appearance) restyle syntax, gutter, active line, selection,
  caret, and find-match in both engines the same way — see
  [Editor palettes](#editor-palettes-independent-of-the-app-themes)
  below.
- Shared offline schema intelligence for `config/workspace.json` and
  `config/workspace.yaml`: one bundled JSON Schema drives completions,
  hover descriptions, and diagnostics (syntax errors included) in both
  engines and both formats, with no network requests and no external
  schema references. Documents over 256 KB skip schema features and
  stay editable. Validation is debounced (300 ms); the YAML service
  reparses on every edit via monotonic document versions.
- Theme switching via the Appearance view (`/appearance`, also in
  Personal settings): the compact picker opener (palette icon plus the
  current theme name) opens a
  searchable, grouped chooser — System, then VaelJS (the four Jades),
  Bright (cobalt pair), Muted (silver and slate/crème pairs), Classic
  (amethyst pair), and Contrast (high-contrast pair). Rows show named
  canvas/surface/accent swatches, the mode, and a persistent check on the
  current theme, and are at least 44px tall. Selection applies the shared
  `data-vael-theme`/`data-theme` attributes, persists the preference, and
  changes attributes only, so editor/chat drafts, caret, and scroll are
  preserved. The theme groups, labels, swatches, system fallback pair, and
  before-paint startup mapping are all generated from the Rust theme
  registry (`picker.json` imported from the themes crate;
  `static/theme-prepaint.js` generated by `themes prepaint` and loaded
  from `app.html`) — never hand-listed in this app.
- Appearance view (`/appearance`): the dedicated page for the colour
  theme picker above, the independent editor palette picker (with its
  live sample), and the decorative skin controls — the existing controls,
  on one page. Full seasonal themes will be built on this page; density
  and motion stay in Personal settings. The selected tab/file states are
  real: tabs key on `aria-selected` (primary text, weight 600, a 2px
  accent rule; inactive labels are `--vael-text-secondary` at full
  opacity), and the current file row carries a persistent 3px accent
  marker (space reserved on every row) on top of `aria-current`.
- Component pages (`/components/forms`, `/components/lists`,
  `/components/ai`): three bookmarkable working pages grouping the
  shared shadcn-svelte controls over sample notebook data, so every
  seasonal theme renders real controls in real states. All three present
  the shared appearance picker bound to the shell (no separate skin
  controls and no page-local theme state), so switching theme mid-edit
  restyles the page with drafts, selection, and scroll intact, and later
  unified themes flow through the same picker. The shared
  `ComponentPageHeader` carries the sibling navigation between the three
  pages (the current page marked with `aria-current="page"`), wrapping
  on narrow screens; the single Components header entry above marks all
  three pages current and records the closed `components` view outcome. **Forms** is a coherent editable notebook entry:
  labelled title/place inputs, a category select, a textarea, a filing
  radio group, a sharing switch whose effect is preview-only (the
  preview reads “Shared (preview only)” and Lists does not change),
  read-only and disabled reference fields, inline validation (with
  focus moving to the first invalid field),
  primary/secondary/destructive actions, a reset confirmation,
  a preview, and a working save that keeps only an in-page snapshot —
  sample input is never stored, logged, or sent, and makes no requests
  in either build. **Lists & dialogs** is the sample notebook index:
  real search, status tabs, a sortable and selectable table with
  avatar fallbacks and plain status text, a per-row dropdown (view,
  filing change, delete behind a destructive confirmation), a detail
  sheet repeating the filing toggle and delete so the actions stay
  reachable when the table scrolls horizontally on narrow screens (a
  right-edge fade cues the off-screen columns), filing feedback that
  clears when the search or status tab changes, an empty state with
  search/reset actions, and index reset. Destructive confirmations use
  the shared solid-danger pair (white on the theme danger colour
  darkened with black), measured at least 4.5:1 resting and on hover on
  every built-in theme.
  **AI elements** is a labelled local demo (“Local demo · no model
  connected”), not live chat: questions are answered on this page only,
  from the bundled sample files, with streamed answers (Stop keeps the
  revealed text), cited source lines, follow-up prompts, edit/regenerate,
  and clear behind confirmation. Prompts and drafts stay in the tab —
  nothing is sent anywhere, stored, or written to the activity log (the
  log records only the closed `components` view outcome). The single
  Components header entry (icon-only between `md` and `lg`
  so the top navigation never overflows at 768px) lands on Forms, and
  each page links clearly to its siblings.
- Account menu (top-right, 44px trigger with a 32px portrait): a local
  profile is not an account — there is no sign-in and nothing leaves the
  browser. **Profile** (dialog) edits the display name (applied on Save)
  and picks a portrait from the 22 approved static SVGs; portraits apply
  immediately, and Reset returns to the portrait deterministically
  assigned from the opaque stable local profile id (same id, same slot,
  offline). Stored portrait choices from the earlier catalog migrate to
  their successors by slot on load and persist as canonical ids on the
  next successful save; the artwork at every slot is new on this upgrade
  (see [Local avatar portraits](#local-avatar-portraits) below).
  **Personal settings** (sheet) covers appearance
  (the shared theme picker above), the editor palette (its own
  searchable picker with a live sample, see below), density
  (Comfortable/Compact — compact
  only tightens spacing on fine pointers; coarse-pointer targets stay at
  least 44px), and motion (system/reduced/allowed; reduced turns
  animation off, and allowed still respects the OS reduced-motion
  setting). The **application defaults preview** is a separate, read-only
  dialog labelled as a local preview only: it lists the sample defaults a
  new local profile starts from next to your personal settings, grants no
  administrator access or other permissions, and applies nowhere else.
  Settings persist in browser storage alongside editor saves; a storage
  failure is shown in the open dialog while the change keeps applying for
  the tab. Every change is attribute-only on the root element, so editor
  and chat drafts, caret, focus, and scroll are preserved.
- Opt-in skins (Appearance view → Visual style, also in Personal
  settings → Visual style; independent of the fourteen colour themes, and switching a skin
  never resets the colour theme or editor palette/engine): Professional
  (default, no art, plain full-bleed shell), Winter Yuletide, Halloween,
  St Patrick’s, Spring Easter, Storybook, and Pixel Chronicle — six
  complete optional environments, not overlays. Each expressive skin
  restyles navigation (header rule and current-page marker), headings
  and typography, panel geometry, button/tab shapes, selection markers,
  and focus motifs in `src/app.css` (Layer 1, keyed on
  `html[data-vael-skin]`, colours only from the shared `--vael-*`
  tokens), and shows its paired illustrations (Layer 2) in deliberate
  places only: a focal crop of the 1440×420 panorama flush to the foot
  of the navigator rail (joined by the skin's structural edge, collapsing
  on short viewports before it displaces file rows; the editor stays
  opaque and full height), a single full-width panorama in the sticky
  Appearance preview (uncropped at mobile widths, so the Christmas team
  stays in frame), and the 400×360 companion close-up beside the preview
  label on wider screens. Identity lives in the controls, not the
  artwork: each skin's file marker has its own silhouette (ribbon notch,
  pointed arch, pill, egg, bookmark, block cursor) echoed at the editor
  toolbar joint and on the current route, so the six environments stay
  distinguishable with the art covered or gated off. No text sits on any
  illustration, and no art animates. Only the selected skin's two files
  are requested; art is skipped entirely on Save-Data,
  `prefers-reduced-data`, and 2g/slow-2g connections. High-contrast
  themes and forced-colors mode suppress skins altogether (the effective
  skin falls back to Professional). Switching skin preserves editor and
  chat drafts, caret, selection, and scroll, and the choice persists
  with the other personal settings (the old skin-motion switch is gone;
  its stored field is retained only so existing profiles load unchanged).
  Budgets are enforced in `tests/skins.test.ts` and pass: Layer 2 art
  (scene + close-up, gzip) measures Winter Yuletide 14,432 bytes,
  Halloween 11,681 bytes, St Patrick’s 12,147 bytes, Spring Easter
  12,660 bytes, Storybook 13,376 bytes, and Pixel Chronicle 14,083 bytes
  against the 15 KiB per-skin limit; each skin's Layer 1 CSS block is
  within the 6 KiB gzip limit.
- Logs view (`/logs`): in the server build, the full-height log dock
  tails the local server's opt-in application log
  stream when the server enables it (`APP_STANDARDS_OBS_ENABLED=1`, see
  `../app-standards-server/README.md`) and says so plainly when it does
  not — controls are disabled, not placeholders. Lines are preformatted,
  selectable JetBrains Mono showing local time, severity, source, and
  the sanitized message/fields; server-styled segments (bold/truecolor)
  render as text with token colours for severity. Explicit gap markers
  appear where history was evicted, never a silent stitch. Follow
  autoscroll (scrolling up turns it off), Pause/Resume (replays missed
  entries on resume), a view-only text/severity filter, Clear view
  (view only — server history and resume point stay), and Copy plain
  text are all real controls. The **Capture level (server)** picker is
  scoped separately from the viewer filter: it changes what the server
  records (session-guarded), while the filter only changes this view.
  Leaving the view (Back, Escape inside the dock, or the Workspace link)
  stops the stream; navigating back resumes from the last sequence.
  In the static build this view instead shows **Browser-local activity**:
  a bounded (512-entry) log recorded from real actions in this browser —
  file saves/resets/opens, search jumps, theme, editor palette and engine
  changes, settings commits, finished chat turns (server build), and view
  navigation — with derived levels, a text filter, a level filter,
  Pause/Resume (freezes the shown entries), Follow, Copy, and a confirmed
  Clear that removes the stored log. Entries hold only the action and a
  closed outcome code: no file names, search text, prompts, display
  names, or settings values, ever. Editor and chat drafts are untouched
  either way.
- Diagnostics view (`/diagnostics`): in the server build, reads
  the local server's opt-in persisted metrics
  (`GET /api/observability/metrics`, behind
  `APP_STANDARDS_OBS_METRICS_ENABLED=1` plus an explicit
  `APP_STANDARDS_OBS_METRICS_DB`, see `../app-standards-server/README.md`)
  and says so plainly when they are not enabled. A lightweight toolbar
  (range select: last hour / 6 hours / 24 hours / 7 days, Refresh,
  last-refreshed time) heads an aligned summary table (metric, attributes,
  unit, latest, in-range total) and per-kind sections: cumulative counters
  and gauges as time-series charts whose lines break at server restarts,
  histograms as bucket bars — each with its data table beside it as the
  accessible equivalent, and explicit “No data” states where a range holds
  no points (never a fabricated zero). These are local sample metrics
  stored by this server, labelled as not exported to OpenTelemetry.
  **Back** (or the Workspace link) returns to the editor with drafts
  untouched; all controls are 44px and tables scroll within their own
  container on narrow screens. In the static build there are no server
  metrics to show, so Diagnostics derives honest local counts instead:
  total and per-action/per-level activity counts, last activity time,
  unsaved-file count, and storage health as plain status — no tabs, no
  charts, and no fabricated series.
- Chat view (`/chat`): in the server build, a full view with New chat and
  close (close navigates back to the workspace). Turns stream as
  same-origin SSE (`POST /api/chat/turns`) with secure random single-use
  turn ids, conversation continuity via the server-issued id, Stop via
  AbortController, and no automatic retries. The transcript follows the
  stream only while already at the bottom; fenced code renders as plain
  `<pre>` text (no raw HTML). Leaving and returning keeps the
  conversation and never disturbs the editor. In the static build there
  is no composer at all: the view explains that chat runs only through
  the local server and that nothing is typed or sent anywhere.

## Themes and components

Colours come from the shared Astra theme sheet, imported directly at
build time from `../app-standards-themes/src/builtins/generated.css`
(no palette copy in this app). shadcn-svelte semantic tokens in
`src/app.css` are bound to the `--vael-*` tokens, and generic controls
(tabs, select, sheet, dialog, command, input-group, buttons, inputs, tables) are
real shadcn-svelte nova primitives from the CLI in
`src/lib/components/ui/` — including radio groups, switches, avatars,
dropdown menus, and alert dialogs, exercised together on the three
component pages. The appearance picker (`ThemePicker.svelte`) is
built on the Dialog + Command primitives; keyboard users can search,
arrow through the list, and confirm with Enter, while Esc closes without
changing anything.

### Editor palettes (independent of the app themes)

The editor syntax colours are a separate, typed registry
(`src/lib/editor/palettes.json` with `src/lib/editor/theme.ts`),
independent of the 31-token application schema above: each preset
carries its own editor background, foreground, surface, gutter,
active-line, selection, caret, and find-match colours plus syntax
roles (property, string, number, literal, keyword, type, variable,
operator, punctuation, comment, error). **Personal settings →
Editor palette** (beside Appearance) is a searchable shadcn-svelte
Dialog + Command picker — the same primitives as the appearance
picker — with a live sample rendered from the exact tokens the
engines use (JSON and YAML lines on the active line, with a
selection and gutter), named swatches, 44px rows, and the
highlighted palette's attribution under the sample. **Follow
application** (the default) renders the app `--vael-*` colours in
both engines; a high-contrast app theme and forced-colors mode
force those same application colours whatever palette is chosen,
and the stored choice applies again once the override lifts.

Switching palettes never remounts an editor: CodeMirror and the
textarea fallback read `--vael-editor-*` variables scoped to the
editor surface element (`data-vael-part="editor-surface"`, with
application-token fallbacks), and Monaco redefines its theme from
the shared registry. Drafts, caret, selection, focus, scroll,
undo history, the engine choice, and the app skin are all
preserved. Monaco still loads only on explicit choice with a fine
pointer — palettes add no load path on touch.

The fifteen presets are: **Originals** — Violet Oasis (original:
midnight violet ink, warm scarlet/coral, royal blue, gold strings;
created for this app from a publicly described mood only, with no
third-party theme file, name, or mapping copied) and the
GitHub-inspired Light Plus / Dark Plus (originals, not Primer or
GitHub themes and not affiliated with GitHub); **Dark adaptations**
— Tokyo Night, Monokai, Catppuccin Frappé, Catppuccin Mocha,
Dracula, GitHub Dark, VS Code Dark Modern, VS Code Dark+;
**Light adaptations** — Catppuccin Latte, GitHub Light, VS Code
Light Modern, VS Code Light+. Adaptations reuse MIT-licensed
upstream palettes only (no VSIX packages, no brand assets):
Tokyo Night (Copyright © 2018–present Enkia), Monokai and the
VS Code defaults (Copyright © 2015–present Microsoft
Corporation), Catppuccin (Copyright © 2021 Catppuccin), Dracula
(Copyright © 2016 Dracula Theme), and GitHub/Primer (Copyright
© 2020 Primer); each registry entry carries its notice and the
picker shows it. Every adapted colour is shifted out of the
banned cyan hue band and adjusted so all text tokens reach at
least 4.5:1 on the editor background, the active line, and the
selection colour — enforced by `tests/editor-palettes.test.ts`
(which also checks the HSL and OKLCH hue guards, find-match and
gutter contrast, and that the core JSON/YAML roles stay visibly
distinct). The palette JSON is runtime data, so it sits beside
the engines rather than in the generated application stylesheet;
no Rust theme files change.

### Shell hooks (`data-vael-part`)

Stable hooks on the app shell for skins and other presentational styling
(anchors only — no behaviour hangs off them; the effective skin is also
reported as `data-vael-skin` on the shell and on `<html>`):

| Hook                          | Region                                                       |
| ----------------------------- | ------------------------------------------------------------ |
| `shell`                       | Root app shell                                               |
| `app-header`                  | Header bar                                                   |
| `navigator`                   | Files/search navigator (one per rendered instance)           |
| `editor`                      | Editor toolbar + editing surface                             |
| `editor-surface`              | Editing surface carrying the editor palette variables        |
| `editor-palette-trigger`      | Editor palette picker trigger in personal settings           |
| `editor-palette-dialog`       | Editor palette picker dialog                                 |
| `editor-palette-sample`       | Live editor palette sample (settings sheet and picker)       |
| `chat`                        | Chat view                                                    |
| `logs`                        | Logs view (server dock, or browser-local activity)           |
| `diagnostics`                 | Diagnostics view (server metrics, or derived local counts)   |
| `backend-mode`                | Header mode indicator (server build vs static preview)       |
| `status`                      | Workspace status bar (caret line, save state)                |
| `status-alert`                | Storage/chat error alert (one per rendered alert)            |
| `appearance-dialog`           | Appearance picker dialog                                     |
| `account-trigger`             | Top-right 44px account menu trigger (32px avatar)            |
| `profile-dialog`              | Profile dialog (name and portrait)                           |
| `personal-settings`           | Personal settings sheet (appearance/skin/density/motion)     |
| `application-defaults-dialog` | Local application defaults preview dialog                    |
| `skin-rail`                   | Navigator-foot focal panorama crop (selected skin only)      |
| `skin-panorama`               | Appearance preview panorama (selected skin only)             |
| `skin-hearth`                 | Companion close-up in the Appearance preview (wider screens) |
| `component-forms`             | Forms component page (`/components/forms`)                   |
| `component-lists`             | Lists & dialogs component page (`/components/lists`)         |
| `component-entry-sheet`       | Entry detail sheet on the Lists page                         |
| `component-delete-dialog`     | Destructive entry-deletion confirmation (Lists page)         |
| `component-reset-dialog`      | Index reset confirmation (Lists page)                        |
| `component-empty`             | Empty state for a filtered-out index (Lists page)            |
| `ai-elements`                 | AI elements demo page (`/components/ai`, local only)         |

### Local avatar portraits

The 22 portraits are same-origin static SVGs in the versioned
`static/avatars-astra-v1/` directory,
indexed by the curated `src/lib/account/avatar-manifest.json` (stable
picker order, Shieldmaiden through Abbey Healer).
They are original artwork created for this sample — not derived from
Vaelhall data; `static/avatars-astra-v1/NOTICE.txt` carries the
provenance note named in the profile dialog. The earlier legacy
portraits remain served unchanged in `static/avatars/` for the
deployment overlap and rollback window (already-open older bundles
keep resolving their URLs); they stay MIT licensed — Copyright (c) 2026
Vaelhall contributors, `static/avatars/LICENSE-MIT.txt` — and are no
longer presented as current portraits: the manifest references only the
new originals, so a new bundle can never serve stale art under a new
name. Deterministic assignment keeps its slot rule (stable hash of the
opaque local id modulo 22, same order), so a profile keeps its slot;
every slot's artwork changed once on this upgrade, including the three
ids that kept their name (`ember-dragon`, `rune-raven`, `oath-knight`).
A stored legacy override migrates to the canonical id for its slot when
personal settings load (in memory; the next successful settings commit
persists the canonical id, and unrelated preferences are untouched).
An older bundle cannot read newly persisted canonical ids and may clear
such an override on a later commit of its own, so roll back only within
that caveat. The trigger loads only the current portrait;
the picker loads the set when the profile dialog opens.

Regenerate the shipped prepaint copy after changing themes:

```sh
cargo run --locked -- themes prepaint > ui/static/theme-prepaint.js
```
