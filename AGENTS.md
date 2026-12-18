# AGENTS.md

Single-repo reference app: all code lives here. Rust CLI, isolated-workspace Rune desktop, Rust mobile, Rust backend, and SvelteKit web, plus the six validation samples. This repo also owns the common themes for all Neotales apps.

## Planned vs shipped

Nothing here is shipped until it runs in this repo. Label every surface, sample, theme, and version planned or shipped, and check the repo contents before changing a label. Runnable in this repo: the shared theme library (`app-standards-themes`, non-published), the `app-standards` CLI themes commands (`list` / `check` / `css` / `picker` / `prepaint`) with the fourteen built-in Astra themes, the first web slice in `ui/` (searchable sample workspace, editable files in lazy CodeMirror 6 by default with opt-in desktop Monaco and a textarea fallback, shared offline JSON/YAML schema intelligence for the workspace config examples, live theme switching via the searchable grouped appearance picker, a local account menu (profile name/portrait, personal appearance/density/motion settings, opt-in decorative skins independent of the colour themes, and a read-only local application-defaults preview — browser-only, no sign-in), and chat wired to the backend below; editor saves still browser-local), and the loopback-only chat sample backend (`app-standards-server`, non-published: serves `ui/build`, streams `POST /api/chat/turns` as SSE; verified offline against a fake provider, live OpenCode turn still pending verification — see its README). Opt-in and outside the workspace (never built by `cargo test --workspace`, no sibling paths in tracked manifests): the `eng/laravel-combined` five-adapter smoke sample, run only via its VaelJS runner against local sibling checkouts — see `eng/README.md` for invocation, prerequisites, and the tested-vs-untested boundary (external adapters, `vaelx-laravel-audit` still unpublished). Planned: the wider CLI, desktop, mobile, the wider backend, and the remaining samples (terminal, SSH, Docker). Shipped externally, referenced from here: the foundation, Vaelx, and Laravel adapter crates below.

## Spec feedback loop

Samples validate specs. Run the sample, fix the spec or the code where they disagree (same change, this repo), then re-run. Never leave a spec describing behaviour no sample has exercised, and never call a run a pass you did not see.

## Layering rule (backend)

Write in dependency order only: shared Neotales foundation (`neotales-*`) -> Vaelx framework-neutral modules -> thin Laravel adapters. Domain behaviour belongs below Laravel; an adapter owns only providers, bindings, drivers, middleware, guards, and route mounts.

## Responsibilities to keep straight

- Config: `neotales-config` owns layered snapshots and provenance; `vaelx-laravel-config` bridges Laravel `Env` and the container, without `setenv`.
- Database/migrations: `neotales-dbapi` and `neotales-migration` own drivers and schema. No `sqlx` anywhere in this stack; never enable Laravel SQLx drivers as a fallback.
- Resilience: `neotales-retry`/`neotales-resilience` own policies; `vaelx-laravel-resilience` owns Laravel middleware, HTTP client wiring, and throttling.
- Auth: `vaelx-auth` owns the behaviour; `vaelx-laravel-auth` (crate in `rs-vaelx-auth`, not its own repo) owns guards, provider, and RBAC middleware.
- Audit: `vaelx-audit` and its DBAPI sink are framework-neutral. The Laravel audit adapter is not yet shipped: say so, and never invent its crate name, API, or install line.

## Versions

Current shipped external adapters target `laravel-rust` 0.2. Target is 0.4.0. Never present 0.4.0 as supported *for an adapter* until it is migrated, tested, and released against it, and support one framework version per adapter release. Scoped exception: the repo-local, non-published `app-standards-server` sample backend uses the published `laravel-rust` 0.4.0 directly (no default features, no sibling adapters, no SQLx); that does not make 0.4.0 supported by any adapter. Re-check the sibling `vaelx-*` READMEs before changing any version, feature, or dialect claim.

## Retries

Retries are opt-in for side effects: classify permanent vs transient, retry transient failures of idempotent operations only, and require explicit idempotency (key or deduplication) before a `POST`, `PATCH`, write, queue job, terminal command, file edit, SSH action, or Docker action may retry.

## Shared themes and UI stack

Themes are owned here and consumed by every surface; do not fork a palette or token set per app. Web: Svelte 5, SvelteKit 3, Tailwind v4, shadcn-svelte primitives mandatory instead of hand-rolled standard controls, `@lucide/svelte` icons, `--vael-*` tokens. CLI, desktop (Rune), and mobile apply the same shared themes natively. Zero cyan/teal/sky everywhere: HSL 165-205 banned.

Runnable theme rules (the theme library and CLI above, plus the `ui/` web slice consuming the same generated sheet):

- `app-standards-themes/src/builtins/<id>.json` (strict schema v1: `schema_version` 1, safe kebab `id`, `dark`/`light` mode, exactly the 31 flat `--vael-*` color tokens as `#RRGGBB`) is the single source of truth, embedded directly. `src/builtins/generated.css` is derived: regenerate with `cargo run --locked -- themes css > app-standards-themes/src/builtins/generated.css`, never hand-edit it; `themes check` and the test suite drift-check it, and the sheet must stay ≤ 4096 bytes gzipped.
- `system` is a preference, never a theme ID or a `data-vael-theme` value; the bare `:root` block plus its `prefers-color-scheme: light` fallback is the system resolution. High-contrast themes are the `high-contrast-*` IDs (7.0:1 text/status thresholds, `2px` borders).
- CLI exit codes: `0` ok, `1` invalid theme or CSS drift, `2` usage or I/O. `themes check [file]` is read-only; paths resolve against the current working directory. Diagnostics go to stderr; `themes css` writes only CSS to stdout.
- Gates for theme changes: `cargo fmt --all -- --check`, `cargo clippy --workspace --locked --all-targets -- -D warnings`, `cargo test --workspace --locked`, `cargo run --locked -- themes check`, `cargo run --locked -- themes list`.

Canonical detail:

- https://github.com/neotales/docs/blob/dev/standards/frontend.md
- https://github.com/neotales/docs/blob/dev/standards/vael-themes.md
- https://github.com/neotales/docs/blob/dev/standards/code-ergonomics.md

## Before finishing a change

- [ ] Planned/shipped labels still match what actually runs in this repo.
- [ ] Specs and code/sample fixes from the feedback loop landed together and the sample was re-run.
- [ ] The upgrade acceptance checklist in `README.md` still matches the claimed versions and scope.
- [ ] Every link resolves; no internal paths, notes, models, or secrets were added, public GitHub URLs only.
- [ ] Whitespace checks are clean (including new files) and both files end with a newline.
