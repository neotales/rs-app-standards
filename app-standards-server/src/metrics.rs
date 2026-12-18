//! Opt-in, local, persisted application metrics (SQLite sample).
//!
//! When the operator enables metrics (`APP_STANDARDS_OBS_METRICS_ENABLED`
//! plus an explicit `APP_STANDARDS_OBS_METRICS_DB` path, and log streaming —
//! see [`crate::observability`]), real sanitized application events are
//! recorded into a bounded in-memory aggregator and flushed to a file-backed
//! SQLite database through the published foundation crates
//! (`neotales-dbapi` + `neotales-dbapi-sqlite` for the driver/pool and
//! `neotales-migration` + `neotales-migration-sqlite` for the checksummed
//! schema — never SQLx, never an unreleased adapter). The browser reads them
//! back through the session-guarded `GET /api/observability/metrics` route
//! behind the same loopback Host/Origin and server-issued session guards as
//! the log tail.
//!
//! Semantics follow OpenTelemetry instrument shapes, but this is a *local
//! sample store*, not native OTLP: there is no OpenTelemetry SDK, no OTLP
//! exporter or collector endpoint, and no traces in this slice. The JSON
//! payload carries instrument name, kind, temporality, and unit per series
//! so the page never has to guess:
//!
//! - **Counter** (`cumulative` temporality): the running total since the
//!   current `boot_id`. A restart legitimately resets it to zero; points
//!   carry their `boot_id`, and window totals are computed per boot segment
//!   (see [`counter_window_delta`]), never by stitching across a restart.
//! - **Gauge** (no temporality): the last observed value.
//! - **Histogram** (`delta` temporality from this sampler): each flushed
//!   point covers one aggregator window `[start_at_ms, observed_at_ms]`
//!   with explicit millisecond bounds, bucket counts aligned to those
//!   bounds plus an implicit `+Inf` bucket, plus count and sum.
//!
//! Recording is synchronous and infallible from the caller's side: it only
//! updates the aggregator (bounded series/attribute cardinalities; excess
//! or non-allowlisted measurements are dropped and counted, never stored).
//! Persistence happens on a background flush (every
//! [`FLUSH_INTERVAL_SECS`] once a handler has spawned it) and on every
//! metrics read, which first flushes pending measurements and samples the
//! live gauges. A flush whose outcome is unknown (dispatched write/commit
//! without an authoritative result) drops that batch and counts it — it is
//! never blindly retried. Retention is bounded by age
//! ([`METRICS_RETENTION_MS`]) and by stored point count
//! ([`MAX_STORED_POINTS`]), pruned inside the flush transaction.
//!
//! Nothing sensitive can be a measurement: instruments and attribute
//! keys/values come from a fixed allowlist (stable outcome codes only —
//! never prompts, ids, paths, provider output, or headers), and the
//! database path never appears in errors or payloads.

use std::collections::{BTreeMap, HashMap};
use std::fmt;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use laravel::axum::body::Body;
use laravel::axum::extract::Request as AxumRequest;
use laravel::axum::http::Response as HttpResponse;
use laravel::http::StatusCode;
use neotales_dbapi::{DbError, Parameter, Pool, QueryOptions, Row, RowLimit};
use neotales_dbapi_sqlite::{SqliteConfig, SqliteDurability, SqlitePoolProvider};
use neotales_migration::{Migration, Migrations};
use neotales_migration_sqlite::SqliteBackend;
use serde::Serialize;
use serde_json::Value as JsonValue;

use crate::api;
use crate::observability;
use crate::security;
use crate::state::ServiceState;
use crate::validation::{FieldErrors, InvalidRequest, MSG_DUPLICATE_FIELD, MSG_UNKNOWN_FIELD};

/// Age bound for stored points, in milliseconds (7 days). Older points are
/// pruned during flush; query ranges never exceed it.
pub const METRICS_RETENTION_MS: i64 = 7 * 24 * 60 * 60 * 1_000;
/// Hard cap on stored points; the oldest are pruned past it during flush.
pub const MAX_STORED_POINTS: i64 = 100_000;
/// Hard cap on distinct series (instrument + attribute set) kept in memory.
pub const MAX_SERIES: usize = 512;
/// Hard cap on distinct series per instrument.
pub const MAX_SERIES_PER_INSTRUMENT: usize = 64;
/// Hard cap on points returned by one metrics read (all series combined).
pub const MAX_POINTS_RETURNED: usize = 5_000;
/// Background flush interval, in seconds (metrics reads also flush).
pub const FLUSH_INTERVAL_SECS: u64 = 5;
/// Explicit histogram upper bounds in milliseconds. Bucket counts are
/// aligned to these bounds plus one implicit `+Inf` bucket (last entry);
/// a measurement lands in the first bucket whose bound is `>=` it.
pub const HISTOGRAM_BOUNDS_MS: [f64; 10] = [
    5.0, 10.0, 25.0, 50.0, 100.0, 250.0, 500.0, 1_000.0, 2_500.0, 5_000.0,
];
/// Migration module name recorded in the ledger.
pub const METRICS_MODULE: &str = "metrics";
/// Migration binding fingerprint recorded in the ledger.
pub const METRICS_FINGERPRINT: &str = "app-standards/metrics/v1";
/// Ledger table name (the foundation default, so a future adapter adoption
/// shares the same history table).
pub const LEDGER_TABLE: &str = "neotales_migrations";

const MIGRATION_V1: &str = "\
CREATE TABLE metric_series (\
  series_id INTEGER PRIMARY KEY, \
  instrument TEXT NOT NULL, \
  kind TEXT NOT NULL CHECK (kind IN ('counter','gauge','histogram')), \
  temporality TEXT CHECK (temporality IS NULL OR temporality IN ('cumulative','delta')), \
  unit TEXT NOT NULL, \
  attrs_json TEXT NOT NULL, \
  first_at_ms INTEGER NOT NULL, \
  last_at_ms INTEGER NOT NULL, \
  last_value REAL, \
  UNIQUE (instrument, attrs_json)); \
CREATE TABLE metric_points (\
  id INTEGER PRIMARY KEY AUTOINCREMENT, \
  series_id INTEGER NOT NULL REFERENCES metric_series(series_id), \
  boot_id TEXT NOT NULL, \
  start_at_ms INTEGER, \
  observed_at_ms INTEGER NOT NULL, \
  value REAL, \
  bucket_bounds_json TEXT, \
  bucket_counts_json TEXT, \
  count INTEGER, \
  sum REAL); \
CREATE INDEX metric_points_series_time ON metric_points(series_id, observed_at_ms DESC);";

const MIGRATION_V1_DOWN: &str = "\
DROP INDEX IF EXISTS metric_points_series_time; \
DROP TABLE IF EXISTS metric_points; \
DROP TABLE IF EXISTS metric_series;";

/// Objects the v1 migration manages (for the backend's untracked-object
/// check): every table and index it creates.
const MANAGED_OBJECTS: [&str; 3] = [
    "metric_series",
    "metric_points",
    "metric_points_series_time",
];

/// Instrument kind, OpenTelemetry-shaped.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum InstrumentKind {
    /// Monotonic cumulative/delta counter.
    Counter,
    /// Last-value gauge.
    Gauge,
    /// Explicit-bucket histogram.
    Histogram,
}

impl InstrumentKind {
    /// Canonical wire name.
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Counter => "counter",
            Self::Gauge => "gauge",
            Self::Histogram => "histogram",
        }
    }
}

/// One allowed attribute for an instrument: a fixed key with a closed set
/// of allowed values. Anything outside the allowlist is dropped at the
/// recorder, never stored.
struct AttrSpec {
    key: &'static str,
    required: bool,
    values: &'static [&'static str],
}

const TURN_OUTCOMES: [&str; 8] = [
    "admitted",
    "ok",
    "provider_error",
    "timeout",
    "malformed_provider_output",
    "output_too_large",
    "provider_unavailable",
    "cancelled",
];

const TERMINAL_OUTCOMES: [&str; 7] = [
    "ok",
    "provider_error",
    "timeout",
    "malformed_provider_output",
    "output_too_large",
    "provider_unavailable",
    "cancelled",
];

/// One allowlisted instrument definition.
struct InstrumentSpec {
    name: &'static str,
    kind: InstrumentKind,
    temporality: Option<&'static str>,
    unit: &'static str,
    attrs: &'static [AttrSpec],
}

const OUTCOME_ATTR: [AttrSpec; 1] = [AttrSpec {
    key: "outcome",
    required: true,
    values: &TURN_OUTCOMES,
}];
const TERMINAL_OUTCOME_ATTR: [AttrSpec; 1] = [AttrSpec {
    key: "outcome",
    required: true,
    values: &TERMINAL_OUTCOMES,
}];

/// The closed instrument allowlist. A measurement naming anything else is
/// dropped and counted, never stored.
const INSTRUMENTS: [InstrumentSpec; 5] = [
    InstrumentSpec {
        name: "chat.turns",
        kind: InstrumentKind::Counter,
        temporality: Some("cumulative"),
        unit: "1",
        attrs: &OUTCOME_ATTR,
    },
    InstrumentSpec {
        name: "chat.turns.replayed",
        kind: InstrumentKind::Counter,
        temporality: Some("cumulative"),
        unit: "1",
        attrs: &[],
    },
    InstrumentSpec {
        name: "chat.turn.duration",
        kind: InstrumentKind::Histogram,
        temporality: Some("delta"),
        unit: "ms",
        attrs: &TERMINAL_OUTCOME_ATTR,
    },
    InstrumentSpec {
        name: "chat.active_turns",
        kind: InstrumentKind::Gauge,
        temporality: None,
        unit: "1",
        attrs: &[],
    },
    InstrumentSpec {
        name: "observability.log_subscribers",
        kind: InstrumentKind::Gauge,
        temporality: None,
        unit: "1",
        attrs: &[],
    },
];

fn spec_for(instrument: &str) -> Option<&'static InstrumentSpec> {
    INSTRUMENTS.iter().find(|spec| spec.name == instrument)
}

/// Sanitized metrics-store failure. Messages are generic: no SQL, values,
/// or filesystem paths are ever included.
#[derive(Debug)]
pub enum MetricsError {
    /// The store configuration is invalid (e.g. empty path or boot id).
    Configuration,
    /// A database operation failed.
    Database,
    /// Opening/migrating the database failed.
    Open,
}

impl fmt::Display for MetricsError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(match self {
            Self::Configuration => "metrics configuration is invalid",
            Self::Database => "metrics database operation failed",
            Self::Open => "metrics database could not be opened",
        })
    }
}

impl std::error::Error for MetricsError {}

/// Queryable metrics time range. Ranges are bounded to the retention age;
/// the page toolbar offers exactly these four.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum MetricsRange {
    /// Last hour.
    Hour,
    /// Last six hours.
    SixHours,
    /// Last day.
    Day,
    /// Last seven days (the retention bound).
    Week,
}

impl MetricsRange {
    /// Canonical wire name (`range=` query value).
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Hour => "1h",
            Self::SixHours => "6h",
            Self::Day => "24h",
            Self::Week => "7d",
        }
    }

    /// Parses a wire name. Returns `None` for anything else.
    pub fn parse(value: &str) -> Option<Self> {
        match value {
            "1h" => Some(Self::Hour),
            "6h" => Some(Self::SixHours),
            "24h" => Some(Self::Day),
            "7d" => Some(Self::Week),
            _ => None,
        }
    }

    /// Window length in milliseconds.
    pub fn duration_ms(self) -> i64 {
        match self {
            Self::Hour => 60 * 60 * 1_000,
            Self::SixHours => 6 * 60 * 60 * 1_000,
            Self::Day => 24 * 60 * 60 * 1_000,
            Self::Week => METRICS_RETENTION_MS,
        }
    }
}

/// One series identity: an allowlisted instrument plus its canonical
/// (sorted-key) attribute set. The canonical JSON of the attributes is the
/// stored identity (`UNIQUE (instrument, attrs_json)`).
#[derive(Debug, Clone, PartialEq, Eq, Hash, PartialOrd, Ord)]
struct SeriesKey {
    instrument: String,
    attrs: BTreeMap<String, String>,
}

impl SeriesKey {
    fn attrs_json(&self) -> String {
        serde_json::to_string(&self.attrs).unwrap_or_else(|_| "{}".to_owned())
    }
}

/// Aggregated state for one series since boot.
#[derive(Debug, Clone)]
struct Agg {
    cumulative: f64,
    flushed_cumulative: Option<f64>,
    gauge: Option<f64>,
    flushed_gauge: Option<f64>,
    hist_counts: Vec<u64>,
    hist_count: u64,
    hist_sum: f64,
    hist_window_start_ms: i64,
}

impl Agg {
    fn new(now_ms: i64) -> Self {
        Self {
            cumulative: 0.0,
            flushed_cumulative: None,
            gauge: None,
            flushed_gauge: None,
            hist_counts: vec![0; HISTOGRAM_BOUNDS_MS.len() + 1],
            hist_count: 0,
            hist_sum: 0.0,
            hist_window_start_ms: now_ms,
        }
    }

    fn counter_dirty(&self) -> bool {
        self.flushed_cumulative != Some(self.cumulative)
    }

    fn gauge_dirty(&self) -> bool {
        self.flushed_gauge != self.gauge && self.gauge.is_some()
    }

    fn hist_dirty(&self) -> bool {
        self.hist_count > 0
    }
}

/// Bounded in-memory aggregator. Recording never touches the database.
#[derive(Debug)]
struct Aggregator {
    map: HashMap<SeriesKey, Agg>,
    max_series: usize,
    max_per_instrument: usize,
    dropped_invalid: u64,
    dropped_cardinality: u64,
    dropped_flush_batches: u64,
    flush_errors: u64,
}

impl Default for Aggregator {
    fn default() -> Self {
        Self::with_caps(MAX_SERIES, MAX_SERIES_PER_INSTRUMENT)
    }
}

impl Aggregator {
    fn with_caps(max_series: usize, max_per_instrument: usize) -> Self {
        Self {
            map: HashMap::new(),
            max_series,
            max_per_instrument,
            dropped_invalid: 0,
            dropped_cardinality: 0,
            dropped_flush_batches: 0,
            flush_errors: 0,
        }
    }

    /// Measurements dropped at the recorder this boot (invalid + oversize
    /// cardinality).
    fn dropped_measurements(&self) -> u64 {
        self.dropped_invalid
            .saturating_add(self.dropped_cardinality)
    }

    /// Series with unflushed changes, judged by the series' own kind (the
    /// shared `Agg` fields for other kinds are inert zeros/None).
    fn pending_series(&self) -> usize {
        self.map
            .iter()
            .filter(
                |(key, agg)| match spec_for(&key.instrument).map(|spec| spec.kind) {
                    Some(InstrumentKind::Counter) => agg.counter_dirty(),
                    Some(InstrumentKind::Gauge) => agg.gauge_dirty(),
                    Some(InstrumentKind::Histogram) => agg.hist_dirty(),
                    None => false,
                },
            )
            .count()
    }

    /// Validates an attribute slice against a spec, returning the canonical
    /// sorted set, or `None` when invalid (unknown/duplicate key, unknown
    /// value, missing required key, oversize).
    fn validate_attrs(
        spec: &InstrumentSpec,
        attrs: &[(&str, &str)],
    ) -> Option<BTreeMap<String, String>> {
        if attrs.len() > 6 {
            return None;
        }
        let mut set: BTreeMap<String, String> = BTreeMap::new();
        for (key, value) in attrs {
            let allowed = spec.attrs.iter().find(|attr| attr.key == *key)?;
            if !allowed.values.contains(value) || value.len() > 64 {
                return None;
            }
            if set.insert((*key).to_owned(), (*value).to_owned()).is_some() {
                return None; // duplicate key
            }
        }
        for attr in spec.attrs {
            if attr.required && !set.contains_key(attr.key) {
                return None;
            }
        }
        Some(set)
    }

    /// Admits one series key, enforcing the cardinality caps for *new*
    /// series. Returns `false` (and counts the drop) when capped.
    fn admit(&mut self, key: &SeriesKey) -> bool {
        if self.map.contains_key(key) {
            return true;
        }
        let per_instrument = self
            .map
            .keys()
            .filter(|k| k.instrument == key.instrument)
            .count();
        if self.map.len() >= self.max_series || per_instrument >= self.max_per_instrument {
            self.dropped_cardinality += 1;
            return false;
        }
        self.map.insert(key.clone(), Agg::new(now_ms()));
        true
    }

    fn record_counter(&mut self, instrument: &str, attrs: &[(&str, &str)], delta: f64) {
        let Some(spec) = spec_for(instrument).filter(|s| s.kind == InstrumentKind::Counter) else {
            self.dropped_invalid += 1;
            return;
        };
        if !delta.is_finite() || delta <= 0.0 {
            self.dropped_invalid += 1;
            return;
        }
        let Some(set) = Self::validate_attrs(spec, attrs) else {
            self.dropped_invalid += 1;
            return;
        };
        let key = SeriesKey {
            instrument: instrument.to_owned(),
            attrs: set,
        };
        if self.admit(&key)
            && let Some(agg) = self.map.get_mut(&key)
        {
            agg.cumulative += delta;
        }
    }

    fn record_gauge(&mut self, instrument: &str, attrs: &[(&str, &str)], value: f64) {
        let Some(spec) = spec_for(instrument).filter(|s| s.kind == InstrumentKind::Gauge) else {
            self.dropped_invalid += 1;
            return;
        };
        if !value.is_finite() || value < 0.0 {
            self.dropped_invalid += 1;
            return;
        }
        let Some(set) = Self::validate_attrs(spec, attrs) else {
            self.dropped_invalid += 1;
            return;
        };
        let key = SeriesKey {
            instrument: instrument.to_owned(),
            attrs: set,
        };
        if self.admit(&key)
            && let Some(agg) = self.map.get_mut(&key)
        {
            agg.gauge = Some(value);
        }
    }

    fn record_histogram(&mut self, instrument: &str, attrs: &[(&str, &str)], value_ms: f64) {
        let Some(spec) = spec_for(instrument).filter(|s| s.kind == InstrumentKind::Histogram)
        else {
            self.dropped_invalid += 1;
            return;
        };
        if !value_ms.is_finite() || value_ms < 0.0 {
            self.dropped_invalid += 1;
            return;
        }
        let Some(set) = Self::validate_attrs(spec, attrs) else {
            self.dropped_invalid += 1;
            return;
        };
        let key = SeriesKey {
            instrument: instrument.to_owned(),
            attrs: set,
        };
        if self.admit(&key)
            && let Some(agg) = self.map.get_mut(&key)
        {
            let bucket = HISTOGRAM_BOUNDS_MS
                .iter()
                .position(|bound| value_ms <= *bound)
                .unwrap_or(HISTOGRAM_BOUNDS_MS.len());
            agg.hist_counts[bucket] += 1;
            agg.hist_count += 1;
            agg.hist_sum += value_ms;
        }
    }
}

/// `now` as unix milliseconds (0 before the epoch, which cannot occur for
/// a running server clock but keeps the arithmetic total).
fn now_ms() -> i64 {
    i64::try_from(
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map_or(0, |d| d.as_millis()),
    )
    .unwrap_or(i64::MAX)
}

/// One point prepared for flushing.
#[derive(Debug, Clone)]
struct FlushItem {
    key: SeriesKey,
    point: PointData,
}

/// The flushed snapshot of one series, used to reconcile the aggregator
/// after the write (success or outcome-unknown discard).
#[derive(Debug, Clone)]
struct FlushedSnapshot {
    key: SeriesKey,
    cumulative: Option<f64>,
    gauge: Option<f64>,
    hist_counts: Option<Vec<u64>>,
    hist_count: u64,
    hist_sum: f64,
}

/// One datapoint as stored/returned. Counter and gauge points carry
/// `value`; histogram (delta) points carry bounds/counts/count/sum.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct PointView {
    /// Window start for delta points; `null` for cumulative/gauge points.
    pub start_at_ms: Option<i64>,
    /// Observation time.
    pub observed_at_ms: i64,
    /// Boot that produced the point (restart identity for cumulative
    /// counters).
    pub boot_id: String,
    /// Counter cumulative total or gauge last value; `null` for histograms.
    pub value: Option<f64>,
    /// Explicit finite bucket bounds (histograms); counts align with these
    /// plus one trailing `+Inf` bucket.
    pub bucket_bounds: Option<Vec<f64>>,
    /// Bucket counts (histograms), aligned with `bucket_bounds` + `+Inf`.
    pub bucket_counts: Option<Vec<i64>>,
    /// Measurement count in the window (histograms).
    pub count: Option<i64>,
    /// Measurement sum in the window (histograms, unit `ms`).
    pub sum: Option<f64>,
}

type PointData = PointView;

/// One series as returned by the metrics read: identity, latest point,
/// window points, and the server-computed window aggregate. A series with
/// no points in the window has `points: []`, `window.point_count: 0`, and
/// null totals — the explicit "no data in this range", never a fake zero.
#[derive(Debug, Clone, Serialize)]
pub struct SeriesView {
    /// Allowlisted instrument name.
    pub instrument: String,
    /// `counter` / `gauge` / `histogram`.
    pub kind: String,
    /// `cumulative` / `delta`, or `null` for gauges.
    pub temporality: Option<String>,
    /// Unit (`1` dimensionless, `ms` for durations).
    pub unit: String,
    /// Canonical attribute set (allowlist values only).
    pub attrs: BTreeMap<String, String>,
    /// First stored point time for this series.
    pub first_at_ms: i64,
    /// Last stored point time for this series.
    pub last_at_ms: i64,
    /// Latest point overall, or `null` when none is retained.
    pub latest: Option<PointView>,
    /// Points inside the requested window, ascending by time.
    pub points: Vec<PointView>,
    /// Server-computed window aggregate.
    pub window: WindowAgg,
}

/// Window aggregate for one series. Totals are `null` (not zero) when the
/// window holds no points, so "no data" stays distinct from a real zero.
#[derive(Debug, Clone, Default, Serialize)]
pub struct WindowAgg {
    /// Points in the window.
    pub point_count: usize,
    /// Counter increase across the window, summed per boot segment (see
    /// [`counter_window_delta`]); `null` for non-counters / empty windows.
    pub delta: Option<f64>,
    /// Histogram measurement count summed over delta points in the window.
    pub count: Option<i64>,
    /// Histogram sum summed over delta points in the window.
    pub sum: Option<f64>,
    /// Histogram mean (`sum / count`) in `ms`; bucket estimates are never
    /// presented as exact percentiles.
    pub average_ms: Option<f64>,
    /// Histogram bucket counts summed over the window (bounds + `+Inf`).
    pub bucket_counts: Option<Vec<i64>>,
    /// Explicit finite bounds the bucket counts align with.
    pub bucket_bounds: Option<Vec<f64>>,
}

/// Fixed metrics limits echoed in every payload.
#[derive(Debug, Clone, Serialize)]
pub struct MetricsLimits {
    /// Retention age bound, in milliseconds.
    pub retention_ms: i64,
    /// Stored point cap.
    pub max_stored_points: i64,
    /// In-memory series cap.
    pub max_series: usize,
    /// Per-instrument series cap.
    pub max_series_per_instrument: usize,
    /// Points returned per read cap.
    pub max_points_returned: usize,
    /// Background flush interval, in seconds.
    pub flush_interval_secs: u64,
    /// Explicit histogram bounds, in milliseconds.
    pub histogram_bounds_ms: Vec<f64>,
}

/// Per-read counters (this boot, in memory).
#[derive(Debug, Clone, Serialize)]
pub struct MetricsMeta {
    /// Series count in the database.
    pub series_count: usize,
    /// Points included in this payload.
    pub points_returned: usize,
    /// Whether the point cap truncated this payload.
    pub truncated: bool,
    /// Measurements dropped at the recorder this boot.
    pub dropped_measurements: u64,
    /// Flush batches dropped after an unknown outcome this boot.
    pub dropped_flush_batches: u64,
    /// Flush attempts that failed before dispatch this boot.
    pub flush_errors: u64,
    /// Series with unflushed changes at read time (after this read's flush).
    pub pending_series: usize,
}

/// The metrics read payload.
#[derive(Debug, Clone, Serialize)]
pub struct MetricsPayload {
    /// Always `true` here (disabled servers answer `503` instead).
    pub enabled: bool,
    /// Truth tier: local sample store, not a native OTLP export.
    pub persistence: &'static str,
    /// Current process boot id (points from earlier boots carry theirs).
    pub boot_id: String,
    /// Server time of this read, unix ms.
    pub generated_at_ms: i64,
    /// Requested range wire name.
    pub range: String,
    /// Window start, unix ms.
    pub range_start_ms: i64,
    /// Window end (read time), unix ms.
    pub range_end_ms: i64,
    /// Per-series views.
    pub series: Vec<SeriesView>,
    /// Read counters.
    pub meta: MetricsMeta,
    /// Fixed caps.
    pub limits: MetricsLimits,
}

/// Outcome of one flush attempt (internal; surfaced only as counters).
#[derive(Debug, Clone, Copy, Default)]
pub struct FlushOutcome {
    /// Points written.
    pub written: usize,
    /// True when the batch was dropped after an unknown outcome.
    pub dropped_batch: bool,
    /// True when the attempt failed before any authoritative result.
    pub failed: bool,
}

/// The persisted metrics store: SQLite pool + in-memory aggregator.
///
/// Constructed through [`MetricsStore::open_async`], which connects the
/// pool and applies the v1 migration — so a store that exists is always
/// backed by a migrated database. Recording is synchronous; flushing and
/// querying are async. The store is shared (`Arc`) for the process and
/// never exposes the database path.
pub struct MetricsStore {
    pool: SqlitePoolProvider,
    boot_id: String,
    aggregator: Mutex<Aggregator>,
    flush_lock: tokio::sync::Mutex<()>,
}

impl MetricsStore {
    /// Opens (creating when absent) the SQLite database at `db_path`,
    /// applies the metrics migration, and returns the store bound to
    /// `boot_id` (the observability boot id, so log and metric restart
    /// identity agree). `:memory:` is accepted for tests (single
    /// connection, inherited durability); file-backed paths use WAL +
    /// `synchronous=FULL` via the durable policy.
    ///
    /// # Errors
    /// [`MetricsError::Configuration`] for an empty path or a boot id that
    /// is not 1–64 lowercase hex chars; [`MetricsError::Open`] for any
    /// connect/migration failure (sanitized — the path never appears).
    pub async fn open_async(
        db_path: impl Into<PathBuf>,
        boot_id: impl Into<String>,
    ) -> Result<Arc<Self>, MetricsError> {
        let db_path = db_path.into();
        let boot_id = boot_id.into();
        if db_path.as_os_str().is_empty()
            || boot_id.is_empty()
            || boot_id.len() > 64
            || !boot_id
                .bytes()
                .all(|b| b.is_ascii_hexdigit() && !b.is_ascii_uppercase())
        {
            return Err(MetricsError::Configuration);
        }
        let is_memory = db_path.as_os_str() == ":memory:";
        let config = if is_memory {
            SqliteConfig::new(&db_path)
                .busy_timeout(Duration::from_secs(5))
                .max_connections(1)
        } else {
            SqliteConfig::new(&db_path)
                .busy_timeout(Duration::from_secs(5))
                .max_connections(2)
                .durability(SqliteDurability::Durable)
        };
        let pool = SqlitePoolProvider::connect(config)
            .await
            .map_err(|_| MetricsError::Open)?;
        let migration = Migration::new(
            1,
            "create_metric_tables",
            MIGRATION_V1,
            Some(MIGRATION_V1_DOWN.to_owned()),
        )
        .map_err(|_| MetricsError::Open)?;
        let migrations = Migrations::new(vec![migration]).map_err(|_| MetricsError::Open)?;
        let backend = SqliteBackend::new(LEDGER_TABLE, 5_000).map_err(|_| MetricsError::Open)?;
        backend
            .up_with_pool(
                &pool,
                METRICS_MODULE,
                &migrations,
                METRICS_FINGERPRINT,
                &MANAGED_OBJECTS,
            )
            .await
            .map_err(|_| MetricsError::Open)?;
        Ok(Arc::new(Self {
            pool,
            boot_id,
            aggregator: Mutex::new(Aggregator::default()),
            flush_lock: tokio::sync::Mutex::new(()),
        }))
    }

    /// This process's boot id, stamped on every point flushed from now on.
    pub fn boot_id(&self) -> &str {
        &self.boot_id
    }

    /// Records a counter increment. Invalid instruments/attributes/values
    /// are dropped and counted; this never fails and never touches the
    /// database.
    pub fn record_counter(&self, instrument: &str, attrs: &[(&str, &str)], delta: f64) {
        self.aggregator
            .lock()
            .unwrap()
            .record_counter(instrument, attrs, delta);
    }

    /// Records a gauge value (see [`Self::record_counter`] for drops).
    pub fn record_gauge(&self, instrument: &str, attrs: &[(&str, &str)], value: f64) {
        self.aggregator
            .lock()
            .unwrap()
            .record_gauge(instrument, attrs, value);
    }

    /// Records one histogram measurement in milliseconds (see
    /// [`Self::record_counter`] for drops).
    pub fn record_histogram(&self, instrument: &str, attrs: &[(&str, &str)], value_ms: f64) {
        self.aggregator
            .lock()
            .unwrap()
            .record_histogram(instrument, attrs, value_ms);
    }

    /// Records the live gauges for `state` (active turns and log
    /// subscribers). Called by flush paths so gauge points always sample
    /// current truth rather than event-time approximations.
    pub fn sample_gauges(&self, state: &ServiceState) {
        let active = state.active_turn_count();
        self.record_gauge("chat.active_turns", &[], active as f64);
        let subscribers = state
            .observability()
            .map_or(0, |obs| obs.subscriber_count());
        self.record_gauge("observability.log_subscribers", &[], subscribers as f64);
    }

    /// Flushes pending measurements to SQLite in one transaction
    /// (including the retention prune). Serialized with other flushes.
    /// An outcome-unknown failure drops the batch (counted); a
    /// pre-dispatch failure keeps the measurements pending for the next
    /// flush. Either way the outcome is reported only to the caller.
    pub async fn flush(&self) -> FlushOutcome {
        let _guard = self.flush_lock.lock().await;
        let observed = now_ms();
        let (items, snapshots) = {
            let agg = self.aggregator.lock().unwrap();
            let mut keys: Vec<SeriesKey> = agg.map.keys().cloned().collect();
            keys.sort();
            let mut items = Vec::new();
            let mut snapshots = Vec::new();
            for key in keys {
                let Some(state) = agg.map.get(&key) else {
                    continue;
                };
                let Some(spec) = spec_for(&key.instrument) else {
                    continue;
                };
                match spec.kind {
                    InstrumentKind::Counter if state.counter_dirty() => {
                        items.push(FlushItem {
                            key: key.clone(),
                            point: PointView {
                                start_at_ms: None,
                                observed_at_ms: observed,
                                boot_id: self.boot_id.clone(),
                                value: Some(state.cumulative),
                                bucket_bounds: None,
                                bucket_counts: None,
                                count: None,
                                sum: None,
                            },
                        });
                        snapshots.push(FlushedSnapshot {
                            key: key.clone(),
                            cumulative: Some(state.cumulative),
                            gauge: None,
                            hist_counts: None,
                            hist_count: 0,
                            hist_sum: 0.0,
                        });
                    }
                    InstrumentKind::Gauge if state.gauge_dirty() => {
                        let value = state.gauge;
                        items.push(FlushItem {
                            key: key.clone(),
                            point: PointView {
                                start_at_ms: None,
                                observed_at_ms: observed,
                                boot_id: self.boot_id.clone(),
                                value,
                                bucket_bounds: None,
                                bucket_counts: None,
                                count: None,
                                sum: None,
                            },
                        });
                        snapshots.push(FlushedSnapshot {
                            key: key.clone(),
                            cumulative: None,
                            gauge: value,
                            hist_counts: None,
                            hist_count: 0,
                            hist_sum: 0.0,
                        });
                    }
                    InstrumentKind::Histogram if state.hist_dirty() => {
                        items.push(FlushItem {
                            key: key.clone(),
                            point: PointView {
                                start_at_ms: Some(state.hist_window_start_ms),
                                observed_at_ms: observed,
                                boot_id: self.boot_id.clone(),
                                value: None,
                                bucket_bounds: Some(HISTOGRAM_BOUNDS_MS.to_vec()),
                                bucket_counts: Some(
                                    state.hist_counts.iter().map(|c| *c as i64).collect(),
                                ),
                                count: Some(state.hist_count as i64),
                                sum: Some(state.hist_sum),
                            },
                        });
                        snapshots.push(FlushedSnapshot {
                            key: key.clone(),
                            cumulative: None,
                            gauge: None,
                            hist_counts: Some(state.hist_counts.clone()),
                            hist_count: state.hist_count,
                            hist_sum: state.hist_sum,
                        });
                    }
                    _ => {}
                }
            }
            (items, snapshots)
        };
        if items.is_empty() {
            return FlushOutcome::default();
        }
        let written = items.len();
        match self.write_batch(&items, observed).await {
            Ok(()) => {
                self.reconcile(&snapshots, observed);
                FlushOutcome {
                    written,
                    dropped_batch: false,
                    failed: false,
                }
            }
            Err(error) if error.is_outcome_unknown() => {
                // The batch may or may not be stored; replaying it could
                // double-count histogram windows. Drop it, counted.
                self.reconcile(&snapshots, observed);
                let mut agg = self.aggregator.lock().unwrap();
                agg.dropped_flush_batches += 1;
                FlushOutcome {
                    written: 0,
                    dropped_batch: true,
                    failed: false,
                }
            }
            Err(_) => {
                let mut agg = self.aggregator.lock().unwrap();
                agg.flush_errors += 1;
                FlushOutcome {
                    written: 0,
                    dropped_batch: false,
                    failed: true,
                }
            }
        }
    }

    /// Applies flushed snapshots to the aggregator: marks counter/gauge
    /// snapshots as flushed and subtracts histogram snapshots from the
    /// live window (measurements recorded during the write stay pending).
    fn reconcile(&self, snapshots: &[FlushedSnapshot], observed: i64) {
        let mut agg = self.aggregator.lock().unwrap();
        for snap in snapshots {
            let Some(state) = agg.map.get_mut(&snap.key) else {
                continue;
            };
            if let Some(value) = snap.cumulative {
                state.flushed_cumulative = Some(value);
            }
            if snap.gauge.is_some() {
                state.flushed_gauge = snap.gauge;
            }
            if let Some(counts) = &snap.hist_counts {
                for (live, flushed) in state.hist_counts.iter_mut().zip(counts.iter()) {
                    *live = live.saturating_sub(*flushed);
                }
                state.hist_count = state.hist_count.saturating_sub(snap.hist_count);
                state.hist_sum = (state.hist_sum - snap.hist_sum).max(0.0);
                if state.hist_count == 0 {
                    state.hist_window_start_ms = observed;
                }
            }
        }
    }

    /// Writes one batch plus the retention prune in a single transaction.
    async fn write_batch(&self, items: &[FlushItem], observed: i64) -> Result<(), DbError> {
        let mut session = self.pool.acquire_sqlite().await?;
        let mut tx = session.begin_immediate_async().await?;
        let result: Result<(), DbError> = async {
            for item in items {
                let spec = spec_for(&item.key.instrument).expect("allowlisted at record time");
                let attrs_json = item.key.attrs_json();
                let row = tx
                    .fetch_one_async(
                        "INSERT INTO metric_series \
                         (instrument, kind, temporality, unit, attrs_json, first_at_ms, last_at_ms, last_value) \
                         VALUES (?, ?, ?, ?, ?, ?, ?, ?) \
                         ON CONFLICT(instrument, attrs_json) DO UPDATE SET \
                           last_at_ms = excluded.last_at_ms, last_value = excluded.last_value \
                         RETURNING series_id",
                        QueryOptions::new()
                            .bind_text(item.key.instrument.clone())
                            .bind_text(spec.kind.as_str())
                            .bind(
                                spec.temporality.map_or_else(
                                    || Parameter::null(neotales_dbapi::DbType::Text),
                                    Parameter::text,
                                ),
                            )
                            .bind_text(spec.unit)
                            .bind_text(attrs_json)
                            .bind_i64(observed)
                            .bind_i64(observed)
                            .bind(item.point.value.map_or_else(
                                || Parameter::null(neotales_dbapi::DbType::F64),
                                |v| Parameter::f64(v).unwrap_or_else(|_| Parameter::null(neotales_dbapi::DbType::F64)),
                            )),
                    )
                    .await?;
                let series_id: i64 = row.read("series_id")?;
                tx.execute_async(
                    "INSERT INTO metric_points \
                     (series_id, boot_id, start_at_ms, observed_at_ms, value, bucket_bounds_json, bucket_counts_json, count, sum) \
                     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
                    QueryOptions::new()
                        .bind_i64(series_id)
                        .bind_text(item.point.boot_id.clone())
                        .bind(item.point.start_at_ms.map_or_else(
                            || Parameter::null(neotales_dbapi::DbType::I64),
                            Parameter::i64,
                        ))
                        .bind_i64(item.point.observed_at_ms)
                        .bind(item.point.value.map_or_else(
                            || Parameter::null(neotales_dbapi::DbType::F64),
                            |v| Parameter::f64(v).unwrap_or_else(|_| Parameter::null(neotales_dbapi::DbType::F64)),
                        ))
                        .bind(json_param(item.point.bucket_bounds.as_ref()))
                        .bind(json_param(item.point.bucket_counts.as_ref()))
                        .bind(item.point.count.map_or_else(
                            || Parameter::null(neotales_dbapi::DbType::I64),
                            Parameter::i64,
                        ))
                        .bind(item.point.sum.map_or_else(
                            || Parameter::null(neotales_dbapi::DbType::F64),
                            |v| Parameter::f64(v).unwrap_or_else(|_| Parameter::null(neotales_dbapi::DbType::F64)),
                        )),
                )
                .await?;
            }
            self.prune(&mut *tx, observed).await?;
            Ok(())
        }
        .await;
        match result {
            Ok(()) => tx.commit_async().await,
            Err(error) => {
                let _ = tx.rollback_async().await;
                Err(error)
            }
        }
    }

    /// Retention prune inside the flush transaction: age first, then the
    /// stored-point cap, each in bounded batches, then orphaned series.
    async fn prune(
        &self,
        tx: &mut (dyn neotales_dbapi::Transaction<'_> + '_),
        observed: i64,
    ) -> Result<(), DbError> {
        let cutoff = observed.saturating_sub(METRICS_RETENTION_MS);
        for _ in 0..10 {
            let affected = tx
                .execute_async(
                    "DELETE FROM metric_points WHERE id IN \
                     (SELECT id FROM metric_points WHERE observed_at_ms < ? ORDER BY observed_at_ms ASC LIMIT 1000)",
                    QueryOptions::new().bind_i64(cutoff),
                )
                .await?;
            if affected < 1_000 {
                break;
            }
        }
        let count_row = tx
            .fetch_one_async(
                "SELECT COUNT(*) AS n FROM metric_points",
                QueryOptions::new().row_limit(RowLimit::new(1, 64)?),
            )
            .await?;
        let count: i64 = count_row.read("n")?;
        let mut excess = count - MAX_STORED_POINTS;
        while excess > 0 {
            let affected = tx
                .execute_async(
                    "DELETE FROM metric_points WHERE id IN \
                     (SELECT id FROM metric_points ORDER BY observed_at_ms ASC, id ASC LIMIT 1000)",
                    QueryOptions::new(),
                )
                .await?;
            if affected == 0 {
                break;
            }
            excess -= affected as i64;
        }
        tx.execute_async(
            "DELETE FROM metric_series WHERE last_at_ms < ? AND NOT EXISTS \
             (SELECT 1 FROM metric_points WHERE metric_points.series_id = metric_series.series_id)",
            QueryOptions::new().bind_i64(cutoff),
        )
        .await?;
        Ok(())
    }

    /// Reads all series with their window points and aggregates for
    /// `range`. The caller flushes first (the handler does) so the read
    /// includes everything recorded so far.
    pub async fn query(&self, range: MetricsRange) -> Result<MetricsPayload, MetricsError> {
        let end_ms = now_ms();
        let start_ms = end_ms.saturating_sub(range.duration_ms());
        let series_rows = self
            .fetch_all(
                "SELECT series_id, instrument, kind, temporality, unit, attrs_json, first_at_ms, last_at_ms \
                 FROM metric_series ORDER BY instrument ASC, attrs_json ASC LIMIT 512",
                QueryOptions::new().limit(row_limit(MAX_SERIES, 1_048_576)?),
            )
            .await?;
        let latest_rows = self
            .fetch_all(
                "SELECT s.series_id AS series_id, p.boot_id AS boot_id, p.start_at_ms AS start_at_ms, \
                        p.observed_at_ms AS observed_at_ms, p.value AS value, \
                        p.bucket_bounds_json AS bucket_bounds_json, p.bucket_counts_json AS bucket_counts_json, \
                        p.count AS count, p.sum AS sum \
                 FROM metric_series s LEFT JOIN metric_points p \
                   ON p.id = (SELECT MAX(id) FROM metric_points WHERE series_id = s.series_id) \
                 ORDER BY s.series_id ASC LIMIT 512",
                QueryOptions::new().limit(row_limit(MAX_SERIES, 4_194_304)?),
            )
            .await?;
        let point_rows = self
            .fetch_all(
                "SELECT series_id, boot_id, start_at_ms, observed_at_ms, value, \
                        bucket_bounds_json, bucket_counts_json, count, sum \
                 FROM metric_points WHERE observed_at_ms >= ? \
                 ORDER BY series_id ASC, observed_at_ms ASC, id ASC LIMIT 5000",
                QueryOptions::new()
                    .bind_i64(start_ms)
                    .limit(row_limit(MAX_POINTS_RETURNED, 8_388_608)?),
            )
            .await?;
        let baseline_rows = self
            .fetch_all(
                "SELECT s.series_id AS series_id, p.boot_id AS boot_id, p.value AS value \
                 FROM metric_series s JOIN metric_points p \
                   ON p.id = (SELECT MAX(id) FROM metric_points \
                              WHERE series_id = s.series_id AND observed_at_ms < ?) \
                 LIMIT 512",
                QueryOptions::new()
                    .bind_i64(start_ms)
                    .limit(row_limit(MAX_SERIES, 1_048_576)?),
            )
            .await?;

        let truncated = point_rows.len() >= MAX_POINTS_RETURNED;
        let mut latest_by_series: HashMap<i64, PointView> = HashMap::new();
        for row in &latest_rows {
            if let (Ok(series_id), Ok(point)) = (row.read_at::<i64>(0), decode_point(row, 1))
                && (point.observed_at_ms > 0 || !point.boot_id.is_empty())
            {
                latest_by_series.insert(series_id, point);
            }
        }
        let mut baselines: HashMap<i64, (String, f64)> = HashMap::new();
        for row in &baseline_rows {
            if let (Ok(series_id), Ok(boot), Ok(value)) = (
                row.read_at::<i64>(0),
                row.read_at::<String>(1),
                row.read_at::<Option<f64>>(2),
            ) && let Some(value) = value
            {
                baselines.insert(series_id, (boot, value));
            }
        }
        let mut points_by_series: HashMap<i64, Vec<PointView>> = HashMap::new();
        for row in &point_rows {
            if let (Ok(series_id), Ok(point)) = (row.read_at::<i64>(0), decode_point(row, 1)) {
                points_by_series.entry(series_id).or_default().push(point);
            }
        }

        let agg = self.aggregator.lock().unwrap();
        let mut series_views = Vec::new();
        let mut points_returned = 0usize;
        for row in &series_rows {
            let Ok(series_id) = row.read_at::<i64>(0) else {
                continue;
            };
            let instrument: String = row.read_at(1).unwrap_or_default();
            let kind: String = row.read_at(2).unwrap_or_default();
            let temporality: Option<String> = row.read_at(3).unwrap_or(None);
            let unit: String = row.read_at(4).unwrap_or_default();
            let attrs_json: String = row.read_at(5).unwrap_or_default();
            let attrs: BTreeMap<String, String> =
                serde_json::from_str(&attrs_json).unwrap_or_default();
            let points = points_by_series.remove(&series_id).unwrap_or_default();
            points_returned += points.len();
            let window = window_agg(&kind, &points, baselines.get(&series_id));
            series_views.push(SeriesView {
                instrument,
                kind,
                temporality,
                unit,
                attrs,
                first_at_ms: row.read_at(6).unwrap_or(0),
                last_at_ms: row.read_at(7).unwrap_or(0),
                latest: latest_by_series.remove(&series_id),
                points,
                window,
            });
        }

        Ok(MetricsPayload {
            enabled: true,
            persistence: "sqlite_sample",
            boot_id: self.boot_id.clone(),
            generated_at_ms: end_ms,
            range: range.as_str().to_owned(),
            range_start_ms: start_ms,
            range_end_ms: end_ms,
            series: series_views,
            meta: MetricsMeta {
                series_count: series_rows.len(),
                points_returned,
                truncated,
                dropped_measurements: agg.dropped_measurements(),
                dropped_flush_batches: agg.dropped_flush_batches,
                flush_errors: agg.flush_errors,
                pending_series: agg.pending_series(),
            },
            limits: MetricsLimits {
                retention_ms: METRICS_RETENTION_MS,
                max_stored_points: MAX_STORED_POINTS,
                max_series: MAX_SERIES,
                max_series_per_instrument: MAX_SERIES_PER_INSTRUMENT,
                max_points_returned: MAX_POINTS_RETURNED,
                flush_interval_secs: FLUSH_INTERVAL_SECS,
                histogram_bounds_ms: HISTOGRAM_BOUNDS_MS.to_vec(),
            },
        })
    }

    async fn fetch_all(&self, sql: &str, options: QueryOptions) -> Result<Vec<Row>, MetricsError> {
        Pool::fetch_all_async(&self.pool, sql, options)
            .await
            .map_err(|_| MetricsError::Database)
    }
}

fn row_limit(rows: usize, bytes: usize) -> Result<RowLimit, MetricsError> {
    RowLimit::new(rows, bytes).map_err(|_| MetricsError::Database)
}

fn json_param<T: Serialize>(value: Option<&T>) -> Parameter {
    value.map_or_else(
        || Parameter::null(neotales_dbapi::DbType::Text),
        |v| Parameter::text(serde_json::to_string(v).unwrap_or_else(|_| "null".to_owned())),
    )
}

/// Decodes one point row whose point columns start at `offset` (0 when the
/// series id is not selected, 1 for the query shapes above).
fn decode_point(row: &Row, offset: usize) -> Result<PointView, DbError> {
    let boot_id: Option<String> = row.read_at(offset)?;
    let start_at_ms: Option<i64> = row.read_at(offset + 1)?;
    let observed_at_ms: i64 = row.read_at(offset + 2)?;
    let value: Option<f64> = row.read_at(offset + 3)?;
    let bounds_json: Option<String> = row.read_at(offset + 4)?;
    let counts_json: Option<String> = row.read_at(offset + 5)?;
    let count: Option<i64> = row.read_at(offset + 6)?;
    let sum: Option<f64> = row.read_at(offset + 7)?;
    Ok(PointView {
        start_at_ms,
        observed_at_ms,
        boot_id: boot_id.unwrap_or_default(),
        value,
        bucket_bounds: bounds_json
            .as_deref()
            .and_then(|json| serde_json::from_str(json).ok()),
        bucket_counts: counts_json
            .as_deref()
            .and_then(|json| serde_json::from_str(json).ok()),
        count,
        sum,
    })
}

/// Computes the window aggregate for one series from its window points
/// (and, for counters, the pre-window baseline point).
fn window_agg(kind: &str, points: &[PointView], baseline: Option<&(String, f64)>) -> WindowAgg {
    if points.is_empty() {
        return WindowAgg::default();
    }
    match kind {
        "counter" => WindowAgg {
            point_count: points.len(),
            delta: counter_window_delta(points, baseline),
            ..WindowAgg::default()
        },
        "histogram" => {
            let mut count: i64 = 0;
            let mut sum: f64 = 0.0;
            let mut buckets: Vec<i64> = vec![0; HISTOGRAM_BOUNDS_MS.len() + 1];
            for point in points {
                count += point.count.unwrap_or(0);
                sum += point.sum.unwrap_or(0.0);
                if let Some(counts) = &point.bucket_counts {
                    for (target, source) in buckets.iter_mut().zip(counts.iter()) {
                        *target += *source;
                    }
                }
            }
            WindowAgg {
                point_count: points.len(),
                delta: None,
                count: Some(count),
                sum: Some(sum),
                average_ms: (count > 0).then(|| sum / count as f64),
                bucket_counts: Some(buckets),
                bucket_bounds: Some(HISTOGRAM_BOUNDS_MS.to_vec()),
            }
        }
        _ => WindowAgg {
            point_count: points.len(),
            ..WindowAgg::default()
        },
    }
}

/// Counter increase across a window, summed per boot segment.
///
/// Cumulative counters reset at each boot. For the first segment, the
/// baseline is the last same-boot point before the window when one exists;
/// otherwise the segment's boot began inside the window (its cumulative
/// started at 0), so the baseline is 0. Later segments always baseline at
/// 0. Segment contributions are clamped at zero; within a boot the stored
/// values are monotonic by construction.
pub fn counter_window_delta(points: &[PointView], baseline: Option<&(String, f64)>) -> Option<f64> {
    if points.is_empty() {
        return None;
    }
    let mut total = 0.0f64;
    let mut segments: Vec<(String, f64)> = Vec::new(); // (boot, last value)
    for point in points {
        let value = point.value?;
        match segments.last_mut() {
            Some((boot, last)) if *boot == point.boot_id => *last = value,
            _ => segments.push((point.boot_id.clone(), value)),
        }
    }
    for (index, (boot, last)) in segments.iter().enumerate() {
        let base = if index == 0 {
            match baseline {
                Some((base_boot, base_value)) if *base_boot == *boot => *base_value,
                _ => 0.0,
            }
        } else {
            0.0
        };
        total += (*last - base).max(0.0);
    }
    Some(total)
}

/// Parses the metrics query string: only `range` is accepted (unknown keys
/// and duplicates are field errors, like every other query here).
fn parse_range_query(query: Option<&str>) -> Result<MetricsRange, FieldErrors> {
    let mut errors = FieldErrors::new();
    let mut range = MetricsRange::Day;
    let mut seen_range = false;
    let Some(query) = query.filter(|q| !q.is_empty()) else {
        return Ok(range);
    };
    for pair in query.split('&') {
        if pair.is_empty() {
            continue;
        }
        let (raw_key, raw_value) = pair.split_once('=').unwrap_or((pair, ""));
        let key = security::percent_decode(raw_key).unwrap_or_else(|| raw_key.to_owned());
        if key != "range" {
            errors.add(key, MSG_UNKNOWN_FIELD);
            continue;
        }
        if seen_range {
            errors.add("range", MSG_DUPLICATE_FIELD);
            continue;
        }
        seen_range = true;
        let decoded = security::percent_decode(raw_value).unwrap_or_default();
        match MetricsRange::parse(decoded.trim()) {
            Some(parsed) => range = parsed,
            None => errors.add("range", "must be one of 1h, 6h, 24h or 7d"),
        }
    }
    if errors.is_empty() {
        Ok(range)
    } else {
        Err(errors)
    }
}

/// `GET /api/observability/metrics?range=<1h|6h|24h|7d>` — persisted
/// application metrics for the window.
///
/// Guarded exactly like the other observability reads (loopback Host,
/// Origin-when-present, server-issued session). Observability disabled
/// answers `503 obs_disabled`; observability on but metrics off answers
/// `503 metrics_disabled`. The read first samples the live gauges and
/// flushes pending measurements, so it includes everything recorded so
/// far; the flush is internal persistence of already-recorded values, not
/// a client mutation. Unknown/duplicate query keys and bad ranges are
/// `400 invalid_request` field errors; a database failure is a generic
/// `503 metrics_unavailable`.
pub async fn metrics_handler(state: Arc<ServiceState>, request: AxumRequest) -> HttpResponse<Body> {
    let trace_id = api::new_trace_id();
    let trace = trace_id.as_deref();
    let headers = request.headers().clone();
    if let Err(response) = observability::check_host(&state, &headers, trace)
        .and_then(|()| observability::check_origin_if_present(&state, &headers, trace))
    {
        return response;
    }
    let obs = match observability::require_enabled(&state, trace) {
        Ok(obs) => obs,
        Err(response) => return response,
    };
    if let Err(response) = observability::check_session(&obs, &headers, trace) {
        return response;
    }
    let range = match parse_range_query(request.uri().query()) {
        Ok(range) => range,
        Err(errors) => {
            return api::invalid_request_response(trace, &InvalidRequest::Fields(errors));
        }
    };
    let Some(store) = state.metrics() else {
        return api::json_error(
            trace,
            StatusCode::SERVICE_UNAVAILABLE,
            "metrics_disabled",
            "Metrics are not enabled on this server.",
        );
    };
    state.ensure_metrics_flush_task();
    store.sample_gauges(&state);
    let _ = store.flush().await;
    match store.query(range).await {
        Ok(payload) => {
            let value = serde_json::to_value(payload).unwrap_or(JsonValue::Null);
            observability::json_success(&trace_id, value, StatusCode::OK)
        }
        Err(_) => api::json_error(
            trace,
            StatusCode::SERVICE_UNAVAILABLE,
            "metrics_unavailable",
            "Metrics are unavailable.",
        ),
    }
}

/// Whether the metrics route is enabled on this state (for status).
pub(crate) fn metrics_enabled(state: &ServiceState) -> bool {
    state.metrics().is_some()
}

#[cfg(test)]
mod tests {
    // Unit tests, permitted case (§ Testing: integration first): exact
    // assertions on pure aggregator/window logic whose branches (caps,
    // per-boot delta segments, bucket boundaries) HTTP traffic cannot
    // reach with the closed outcome allowlist. Persistence, restart, and
    // HTTP behaviour are covered end-to-end in
    // `tests/metrics_http.rs`.

    use super::*;

    fn point(boot: &str, value: f64) -> PointView {
        PointView {
            start_at_ms: None,
            observed_at_ms: 0,
            boot_id: boot.to_owned(),
            value: Some(value),
            bucket_bounds: None,
            bucket_counts: None,
            count: None,
            sum: None,
        }
    }

    #[test]
    fn counter_window_delta_segments_per_boot() {
        // Same boot, with a same-boot baseline before the window.
        let points = vec![point("boot-a", 10.0), point("boot-a", 25.0)];
        let baseline = ("boot-a".to_owned(), 4.0);
        assert_eq!(counter_window_delta(&points, Some(&baseline)), Some(21.0));
        // Same boot, no baseline (boot began inside the window).
        assert_eq!(counter_window_delta(&points, None), Some(25.0));
        // Restart inside the window: the new boot baselines at 0, and a
        // stale-boot baseline is ignored for the new segment.
        let points = vec![
            point("boot-a", 10.0),
            point("boot-a", 25.0),
            point("boot-b", 3.0),
            point("boot-b", 7.0),
        ];
        assert_eq!(counter_window_delta(&points, Some(&baseline)), Some(28.0));
        let stale = ("boot-z".to_owned(), 99.0);
        assert_eq!(counter_window_delta(&points, Some(&stale)), Some(32.0));
        // Empty window is "no data", never zero.
        assert_eq!(counter_window_delta(&[], None), None);
        // A real zero increase stays a real zero.
        let flat = vec![point("boot-a", 5.0), point("boot-a", 5.0)];
        let base = ("boot-a".to_owned(), 5.0);
        assert_eq!(counter_window_delta(&flat, Some(&base)), Some(0.0));
    }

    #[test]
    fn aggregator_enforces_allowlist_and_cardinality() {
        let mut agg = Aggregator::with_caps(3, 2);
        agg.record_counter("chat.turns", &[("outcome", "ok")], 1.0);
        agg.record_counter("chat.turns", &[("outcome", "ok")], 2.0);
        agg.record_counter("chat.turns", &[("outcome", "timeout")], 1.0);
        // Third distinct series of chat.turns exceeds the per-instrument cap.
        agg.record_counter("chat.turns", &[("outcome", "cancelled")], 1.0);
        // Invalid: unknown instrument, unknown value, missing required
        // attribute, non-positive delta, wrong-kind instrument.
        agg.record_counter("chat.unknown", &[], 1.0);
        agg.record_counter("chat.turns", &[("outcome", "explode")], 1.0);
        agg.record_counter("chat.turns", &[], 1.0);
        agg.record_counter("chat.turns", &[("outcome", "ok")], 0.0);
        agg.record_gauge("chat.turns", &[("outcome", "ok")], 1.0);
        agg.record_histogram("chat.turn.duration", &[("outcome", "ok")], -1.0);
        assert_eq!(agg.map.len(), 2);
        assert_eq!(agg.dropped_cardinality, 1);
        assert_eq!(agg.dropped_invalid, 6);
        let ok_key = agg
            .map
            .keys()
            .find(|k| k.attrs.get("outcome").map(String::as_str) == Some("ok"))
            .unwrap();
        assert_eq!(agg.map[ok_key].cumulative, 3.0);
    }

    #[test]
    fn histogram_buckets_align_with_bounds_plus_infinity() {
        let mut agg = Aggregator::default();
        for value in [0.0, 5.0, 5.1, 100.0, 100.1, 9_999.0] {
            agg.record_histogram("chat.turn.duration", &[("outcome", "ok")], value);
        }
        let key = agg.map.keys().next().unwrap();
        let state = &agg.map[key];
        // <=5: [0,5]; <=10: [5.1]; <=100: [100]; <=250: [100.1]; +Inf: [9999]
        assert_eq!(state.hist_counts, vec![2, 1, 0, 0, 1, 1, 0, 0, 0, 0, 1]);
        assert_eq!(state.hist_count, 6);
        assert!((state.hist_sum - 10_209.2).abs() < 1e-9);
    }

    #[test]
    fn range_parse_and_unknown_query_keys_are_bounded() {
        assert_eq!(MetricsRange::parse("1h"), Some(MetricsRange::Hour));
        assert_eq!(MetricsRange::parse("7d"), Some(MetricsRange::Week));
        assert_eq!(MetricsRange::parse("30d"), None);
        assert_eq!(parse_range_query(None).unwrap(), MetricsRange::Day);
        assert_eq!(
            parse_range_query(Some("range=6h")).unwrap(),
            MetricsRange::SixHours
        );
        let errors = parse_range_query(Some("range=6h&range=1h&since_ms=1")).unwrap_err();
        let json = errors.to_json();
        assert_eq!(json["range"][0], "duplicate field");
        assert_eq!(json["since_ms"][0], "unknown field");
        let errors = parse_range_query(Some("range=month")).unwrap_err();
        assert_eq!(
            errors.to_json()["range"][0],
            "must be one of 1h, 6h, 24h or 7d"
        );
    }

    #[tokio::test]
    async fn flush_prunes_points_older_than_the_retention_bound() {
        // Unit test, permitted case: seeding an aged point requires writing
        // the store directly (the public recorder always stamps now), and
        // the prune itself is then exercised through the public flush.
        let store = MetricsStore::open_async(":memory:", "a".repeat(32))
            .await
            .unwrap();
        store.record_counter("chat.turns", &[("outcome", "ok")], 1.0);
        assert_eq!(store.flush().await.written, 1);
        let aged = now_ms() - METRICS_RETENTION_MS - 1_000;
        let mut session = store.pool.acquire_async().await.unwrap();
        session
            .execute_async(
                "UPDATE metric_points SET observed_at_ms = ?",
                QueryOptions::new().bind_i64(aged),
            )
            .await
            .unwrap();
        drop(session);
        // The next flush prunes the aged point and stores the fresh one.
        store.record_counter("chat.turns", &[("outcome", "ok")], 1.0);
        assert_eq!(store.flush().await.written, 1);
        let payload = store.query(MetricsRange::Week).await.unwrap();
        let ok_series = payload
            .series
            .iter()
            .find(|entry| entry.instrument == "chat.turns")
            .expect("series survives pruning of its old point");
        assert_eq!(ok_series.points.len(), 1);
        assert_eq!(ok_series.points[0].value, Some(2.0));
        assert!(ok_series.points[0].observed_at_ms >= now_ms() - 60_000);
    }

    #[tokio::test]
    async fn open_rejects_bad_boot_ids_without_leaking_the_path() {
        let err = MetricsStore::open_async(":memory:", "NOT HEX!")
            .await
            .err()
            .unwrap();
        assert!(matches!(err, MetricsError::Configuration));
        let err =
            MetricsStore::open_async("/definitely/not/a/real/dir/metrics.sqlite", "a".repeat(32))
                .await
                .err()
                .unwrap();
        let rendered = format!("{err}");
        assert!(!rendered.contains("/definitely"), "{rendered}");
        assert!(!rendered.contains("metrics.sqlite"), "{rendered}");
    }
}
