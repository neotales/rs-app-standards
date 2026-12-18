# app-standards CLI

Runnable command-line front end for the shared themes owned by this repository
(binary name: `app-standards`). The theme definitions, validation matrix, and
CSS generation contract live in
[`app-standards-themes`](../app-standards-themes/README.md); this crate only
parses arguments and maps outcomes to the exit-code contract below. It is not
published and makes no release claims.

## Commands

```text
app-standards themes list
app-standards themes check [file]
app-standards themes css
app-standards themes picker
app-standards themes prepaint
```

| Command | Behaviour |
|---|---|
| `themes list` | Prints the fourteen built-in themes sorted by ID, one per line as `id<TAB>mode`. `system` is a consumer-side preference, never listed because it is not a theme ID. |
| `themes check` | With no file: validates all built-ins and verifies every checked-in generated artifact (CSS sheet, picker metadata, prepaint script) still matches what the registry generates from the builtin JSON (drift check), printing `ok: 14 builtin themes valid, generated parity ok`. With a file: strictly parses and validates that single schema-v1 theme JSON (relative paths resolve against the current working directory). The file is only read, never written. |
| `themes css` | Prints the deterministic generated CSS sheet for the built-ins to stdout and nothing else anywhere: the bare `:root` dark signature with its `@media (prefers-color-scheme: light)` system fallback, then one `:root[data-vael-theme="<id>"][data-theme="<mode>"]` block per theme with `color-scheme` and the font/radius structure tokens. |
| `themes picker` | Prints the deterministic generated picker metadata JSON (`picker.json` snapshot) to stdout and nothing else: version, storage key, system fallback pair, groups, prepaint mode map, and grouped theme entries with named swatches. |
| `themes prepaint` | Prints the deterministic generated before-paint startup script (`prepaint.js` snapshot) to stdout and nothing else: it maps a stored preference to its `data-vael-theme` / `data-theme` pair before first paint. |

`--help` / `-h` (optionally after `themes`) prints usage to stdout.

## Exit codes and diagnostics

| Code | Meaning |
|---|---|
| `0` | Success |
| `1` | Invalid theme, failed validation/contrast matrix, or generated-artifact drift |
| `2` | Usage error (unknown/missing/extra arguments) or I/O error (for example an unreadable check file) |

Diagnostics always go to stderr as `error: <contextual message>`; stdout carries
only the command's own output, so the `css` / `picker` / `prepaint` outputs are
safe to redirect straight into their generated snapshots:

```sh
cargo run --locked -- themes css > app-standards-themes/src/builtins/generated.css
cargo run --locked -- themes picker > app-standards-themes/src/builtins/picker.json
cargo run --locked -- themes prepaint > app-standards-themes/src/builtins/prepaint.js
cargo run --locked -- themes prepaint > ui/static/theme-prepaint.js
cargo run --locked -- themes check
cargo run --locked -- themes list
```

## Scope

This milestone is themes only. The desktop, mobile, backend, and web surfaces
and the six validation samples in the root README remain planned; they will
consume these themes and commands rather than growing their own copies.
