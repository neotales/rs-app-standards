//! Opt-in five-adapter combined sample (not a workspace member).
//!
//! These re-exports keep all five Laravel adapters linked into the
//! library target of the disposable standalone consumer that
//! `eng/laravel-combined/run.vts` generates; the behaviour is exercised
//! in `tests/combined.rs`. This source is never built by this repo's
//! normal `cargo test --workspace` (see `eng/README.md`).

pub use vaelx_laravel_audit::VaelAuditServiceProvider;
pub use vaelx_laravel_auth::VaelAuthServiceProvider;
pub use vaelx_laravel_config::NeotalesConfigServiceProvider;
pub use vaelx_laravel_dbapi::DbapiServiceProvider;
pub use vaelx_laravel_resilience::ResilienceServiceProvider;
