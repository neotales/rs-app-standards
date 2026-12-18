# eng — workspace tooling and opt-in samples

Everything here is **outside** the Cargo workspace in the root `Cargo.toml`.
`cargo test --workspace --locked` never builds, links, or resolves anything
in this directory, and no tracked manifest in this repo names a sibling
checkout. Tooling here is run explicitly, on demand.

| Path | What it is |
|---|---|
| [`laravel-combined/`](laravel-combined/) | Opt-in five-adapter combined smoke sample: checked-in Rust sources plus a VaelJS runner that generates a disposable standalone consumer. |

## Combined five-adapter sample (`laravel-combined/`)

Preserves the combined integration gate as a runnable sample: one Laravel
application registering all five Laravel adapters together —

1. `vaelx-laravel-config` (layered config bridge),
2. `vaelx-laravel-dbapi` (SQLite `DbapiManager`),
3. `vaelx-laravel-auth` (Vael Auth over DBAPI),
4. `vaelx-laravel-resilience` (`ResilienceServiceProvider` /
   `ResilientHttpClient`),
5. `vaelx-laravel-audit` (audit pipeline over the same DBAPI connection) —

against a single published `laravel-rust` **0.4.0** (default features
disabled), including a SQLite audit roundtrip (`emit` → sink query →
`get_by_id`) on the auth/dbapi connection.

### Invocation

```sh
vjs eng/laravel-combined/run.vts
```

Useful options (`vjs eng/laravel-combined/run.vts --help` for the full list):

```sh
vjs eng/laravel-combined/run.vts --generate-only   # write the scratch consumer, run no cargo
vjs eng/laravel-combined/run.vts --keep            # keep the scratch dir after a passing run
vjs eng/laravel-combined/run.vts --sibling-root <path> --work-dir <path> --jobs 2
```

The runner:

1. Derives the sibling checkout root (default: this repo's parent
   directory; override with `--sibling-root` or
   `LARAVEL_COMBINED_SIBLING_ROOT`) and verifies the five adapter
   manifests exist there.
2. Copies `laravel-combined/sample/src/lib.rs` and
   `laravel-combined/sample/tests/combined.rs` into a fresh disposable
   directory (default `<tmpdir>/laravel-combined-sample`; override with
   `--work-dir` or `LARAVEL_COMBINED_WORK_DIR`) and writes a generated
   `Cargo.toml` there. Absolute sibling paths and the scratch-only
   `[patch.crates-io]` override for `vaelx-laravel-dbapi` exist **only**
   in that generated copy — never in a tracked manifest. The override
   forces the crates-io dependents (the auth workspace and
   `laravel-audit`) onto the same local DBAPI build instead of a second
   crates-io copy, so the tree resolves one local `vaelx-laravel-dbapi`.
3. Runs `cargo generate-lockfile`, verifies the resolved tree (exactly
   one `laravel-rust v0.4.0`, no `sqlx` anywhere, DBAPI local-only),
   then runs `cargo test --locked` in the scratch dir with its own
   `target/` (`CARGO_BUILD_JOBS` defaults to 2; `--jobs` overrides).
4. Removes the scratch dir after a passing run unless `--keep` is
   passed; on failure it is left in place for inspection and
   regenerated on the next run. A pre-existing directory without the
   runner's marker file is never cleaned — pass a different
   `--work-dir`.

### Prerequisites

- VaelJS (`vjs`) and Rust **1.100.0** (the workspace pin). When `rustup`
  is available the runner invokes cargo as `rustup run 1.100.0 cargo …`
  (override with `--toolchain` / `LARAVEL_COMBINED_TOOLCHAIN`); otherwise
  it runs plain `cargo` and the generated `rust-toolchain.toml` applies.
- The five sibling checkouts at the sibling root:
  `vaelx-laravel-config`, `vaelx-laravel-dbapi`,
  `vaelx-laravel-resilience`, `vaelx-auth` (crate `laravel-auth`), and
  `vaelx-audit` (crate `laravel-audit`).
- Network access to the crates.io index on first generation (the
  published `laravel-rust`, `vaelx-audit`, and foundation crates still
  resolve from crates.io), or pass `--offline` once a lockfile and
  registry cache exist. No services, credentials, or secrets are needed;
  the sample is loopback-free and uses in-memory SQLite.

### Status: tested vs untested; external and unpublished

- **Tested** (by running the runner): all five adapters compiling and
  linking together against one `laravel-rust` 0.4.0; one application
  booting with all five providers (config bridge value + provenance
  served over HTTP, `DbapiManager` default pool, `VaelAuth` tenant
  resolution, `ResilientHttpClient` request construction); and the
  SQLite audit roundtrip above.
- **Untested here**: auth HTTP flows (sign-up, sessions, API keys,
  guards/RBAC middleware over HTTP), resilience retry/queue/schedule
  behaviour and any real outbound HTTP call, config hot reload,
  file-backed SQLite, and every non-SQLite dialect (Postgres, MySQL,
  MariaDB, MSSQL, libSQL, D1). Each adapter's own repo tests cover its
  own surface; this sample only proves the five compose in one app.
- **External, unpublished in this context.** The adapters are consumed
  from local sibling checkouts, not from crates.io releases. In
  particular `vaelx-laravel-audit` is `publish = false` pending its
  manual crates.io bootstrap, and no adapter here makes a 0.4.0 support
  claim: passing this sample does not release, publish, or certify any
  of them. The sample is also not a shipped surface of this repo — it
  is opt-in validation tooling, excluded from the workspace build, the
  default gates, and CI.

### Layout

```text
eng/laravel-combined/
  run.vts                 VaelJS runner (generation + tree check + cargo test)
  sample/
    src/lib.rs            provider re-exports for the generated consumer
    tests/combined.rs     the combined single-application test
```
