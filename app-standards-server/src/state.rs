//! In-memory conversation and turn state.
//!
//! All state lives in this process only. It is deliberately not persisted:
//! restarting the server forgets every conversation and its provider session
//! mapping (the provider-side sessions become unreachable orphans).
//!
//! Locks are `std::sync::Mutex` held only for short, non-awaiting sections.
//! That keeps the [`TurnGuard`] drop path (client disconnect cancels the
//! producer future at whatever `.await` it sits on) deadlock-free.

use std::collections::{HashMap, VecDeque};
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use crate::config::{ChatConfig, MAX_CONCURRENT_TURNS, MAX_CONVERSATIONS, MAX_TURNS_RETAINED};

/// Lifecycle of one client turn within a conversation.
#[derive(Debug, Clone)]
pub enum TurnStatus {
    /// The provider call is in flight.
    InFlight,
    /// The turn completed; the stored `(event name, JSON data)` pairs are the
    /// exact normalized SSE payloads, kept for duplicate replay.
    Completed(Vec<(String, String)>),
    /// The turn failed or was cancelled. The string is the stable error code
    /// sent to the client. A failed `turn_id` is burned: reuse requires a
    /// fresh id (see the server README).
    Failed(&'static str),
}

/// One turn record, keyed by the client's `turn_id`.
#[derive(Debug, Clone)]
pub struct TurnRecord {
    /// The exact prompt text first submitted with this `turn_id`.
    pub text: String,
    /// Current lifecycle status.
    pub status: TurnStatus,
}

struct ConvInner {
    busy: bool,
    turns: HashMap<String, TurnRecord>,
    order: VecDeque<String>,
    last_used: Instant,
}

/// One browser-bound conversation and its server-side provider session.
pub struct Conversation {
    /// Opaque browser-facing id (`chat_<hex>`).
    pub id: String,
    /// Per-conversation scratch working directory passed as the provider
    /// child's working directory.
    pub workdir: PathBuf,
    binding_token: String,
    inner: Mutex<ConvInner>,
    session: Mutex<Option<String>>,
}

impl Conversation {
    fn new(id: String, binding_token: String, workdir: PathBuf) -> Self {
        Self {
            id,
            workdir,
            binding_token,
            inner: Mutex::new(ConvInner {
                busy: false,
                turns: HashMap::new(),
                order: VecDeque::new(),
                last_used: Instant::now(),
            }),
            session: Mutex::new(None),
        }
    }

    /// The binding token issued to this conversation's browser. Internal
    /// only: used once, at creation, to set the binding cookie. Never logged
    /// or serialised.
    pub fn binding_token(&self) -> &str {
        &self.binding_token
    }

    /// Whether `token` is the binding token issued to this conversation's
    /// browser. Compared in constant time for equal-length inputs.
    pub fn binding_matches(&self, token: Option<&str>) -> bool {
        token.is_some_and(|t| crate::security::token_eq(&self.binding_token, t))
    }

    /// The provider (OpenCode) session id captured for this conversation, if
    /// an earlier turn established one. Never accepted from the browser.
    pub fn provider_session(&self) -> Option<String> {
        self.session.lock().unwrap().clone()
    }

    /// Stores a validated provider session id. The first valid id wins; a
    /// conflicting later id is ignored here (the producer treats a conflict
    /// as malformed output before calling this).
    pub fn store_provider_session(&self, session_id: &str) {
        let mut slot = self.session.lock().unwrap();
        if slot.is_none() {
            *slot = Some(session_id.to_owned());
        }
    }

    /// Snapshot of one turn's status (used by tests and admission checks).
    pub fn turn_status(&self, turn_id: &str) -> Option<TurnStatus> {
        self.inner
            .lock()
            .unwrap()
            .turns
            .get(turn_id)
            .map(|r| r.status.clone())
    }

    /// Whether a turn is currently running in this conversation.
    pub fn is_busy(&self) -> bool {
        self.inner.lock().unwrap().busy
    }
}

/// Shared server state handed to every handler.
pub struct ServiceState {
    /// Operator configuration.
    pub config: ChatConfig,
    conversations: Mutex<HashMap<String, Arc<Conversation>>>,
    active_turns: Mutex<usize>,
    observability: Option<Arc<crate::observability::ObservabilityState>>,
}

/// Why a fresh turn could not be admitted.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AdmitError {
    /// This conversation already has a turn in flight.
    ConversationBusy,
    /// The global in-flight turn limit is reached.
    TooManyActiveTurns,
}

/// Outcome of admitting a turn, before the provider runs.
pub enum AdmitOutcome {
    /// A fresh turn was recorded `InFlight`; the guard owns its cleanup.
    Fresh(TurnGuard),
    /// Exact duplicate of a completed turn: replay these stored events.
    Replay(Vec<(String, String)>),
    /// Same `turn_id` already submitted with different text.
    TurnIdReused,
    /// Same `turn_id` already failed or was cancelled.
    TurnFailed,
    /// Admission refused for capacity reasons; the `turn_id` is not consumed.
    Refused(AdmitError),
}

impl ServiceState {
    /// Creates shared state from validated operator configuration.
    /// Observability state is constructed only when the operator enabled
    /// it in config; otherwise the observability routes fail closed.
    pub fn new(config: ChatConfig) -> Arc<Self> {
        let observability = if config.obs_enabled {
            crate::observability::ObservabilityState::new(config.obs_capture_level)
        } else {
            None
        };
        Arc::new(Self {
            config,
            conversations: Mutex::new(HashMap::new()),
            active_turns: Mutex::new(0),
            observability,
        })
    }

    /// The opt-in observability state, when enabled and constructed.
    pub fn observability(&self) -> Option<&Arc<crate::observability::ObservabilityState>> {
        self.observability.as_ref()
    }

    /// Emits one sanitized application log event (no-op when observability
    /// is disabled). Callers pass static messages and stable outcome codes
    /// only — never prompts, ids, or provider detail; the trace id is the
    /// server-generated correlation id for the request.
    pub fn emit_log(
        &self,
        level: crate::observability::LogLevel,
        target: &str,
        message: &str,
        outcome: Option<&str>,
        trace_id: Option<&str>,
    ) {
        let Some(obs) = &self.observability else {
            return;
        };
        let fields: Vec<crate::observability::LogField> = outcome
            .map(|code| crate::observability::LogField::text("outcome", code))
            .into_iter()
            .collect();
        obs.emit(level, target, message, &fields, trace_id);
    }

    /// Looks up a conversation by browser id, enforcing the idle TTL on
    /// the access path itself: a conversation idle longer than
    /// `config.conversation_ttl` is evicted here and reads as not found
    /// (direct access does not revive it or reset its clock). A
    /// conversation with a turn currently running is exempt — it is
    /// returned untouched and expires only once idle again. Otherwise
    /// the lookup touches the idle clock.
    pub fn conversation(&self, id: &str) -> Option<Arc<Conversation>> {
        let ttl = self.config.conversation_ttl;
        let mut map = self.conversations.lock().unwrap();
        let conv = Arc::clone(map.get(id)?);
        {
            let mut inner = conv.inner.lock().unwrap();
            if !inner.busy && inner.last_used.elapsed() > ttl {
                drop(inner);
                map.remove(id);
                return None;
            }
            if !inner.busy {
                inner.last_used = Instant::now();
            }
        }
        Some(conv)
    }

    /// Removes a conversation that was created for a turn which was then
    /// refused for global capacity, so the refusal leaves no leaked
    /// conversation slot behind. Refuses (returns `false`) while a turn
    /// is running in it; the caller removes the scratch directory.
    pub fn remove_conversation(&self, id: &str) -> bool {
        let mut map = self.conversations.lock().unwrap();
        let Some(conv) = map.get(id) else {
            return false;
        };
        if conv.inner.lock().unwrap().busy {
            return false;
        }
        map.remove(id);
        true
    }

    /// Registers a new conversation with its scratch working directory.
    /// Returns `None` when the conversation cap is reached (after sweeping
    /// expired idle conversations).
    pub fn create_conversation(
        &self,
        id: String,
        binding_token: String,
        workdir: PathBuf,
    ) -> Option<Arc<Conversation>> {
        let mut map = self.conversations.lock().unwrap();
        sweep_expired_locked(&mut map, self.config.conversation_ttl);
        if map.len() >= MAX_CONVERSATIONS {
            return None;
        }
        let conv = Arc::new(Conversation::new(id.clone(), binding_token, workdir));
        map.insert(id, conv.clone());
        Some(conv)
    }

    /// Admits a turn into a conversation, applying the deduplication rules:
    ///
    /// - new `turn_id` → recorded `InFlight` (unless busy/capacity refuses,
    ///   in which case nothing is recorded);
    /// - same `turn_id`, same text, completed → replay;
    /// - same `turn_id`, different text → [`AdmitOutcome::TurnIdReused`];
    /// - same `turn_id`, in flight → busy refusal;
    /// - same `turn_id`, failed/cancelled → [`AdmitOutcome::TurnFailed`].
    pub fn admit_turn(
        self: &Arc<Self>,
        conv: &Arc<Conversation>,
        turn_id: &str,
        text: &str,
    ) -> AdmitOutcome {
        let mut inner = conv.inner.lock().unwrap();
        inner.last_used = Instant::now();
        if let Some(existing) = inner.turns.get(turn_id) {
            if existing.text != text {
                return AdmitOutcome::TurnIdReused;
            }
            return match &existing.status {
                TurnStatus::Completed(events) => AdmitOutcome::Replay(events.clone()),
                TurnStatus::InFlight => AdmitOutcome::Refused(AdmitError::ConversationBusy),
                TurnStatus::Failed(_) => AdmitOutcome::TurnFailed,
            };
        }
        if inner.busy {
            return AdmitOutcome::Refused(AdmitError::ConversationBusy);
        }
        {
            let mut active = self.active_turns.lock().unwrap();
            if *active >= MAX_CONCURRENT_TURNS {
                return AdmitOutcome::Refused(AdmitError::TooManyActiveTurns);
            }
            *active += 1;
        }
        inner.busy = true;
        inner.turns.insert(
            turn_id.to_owned(),
            TurnRecord {
                text: text.to_owned(),
                status: TurnStatus::InFlight,
            },
        );
        inner.order.push_back(turn_id.to_owned());
        while inner.order.len() > MAX_TURNS_RETAINED {
            let Some(oldest) = inner.order.pop_front() else {
                break;
            };
            let removable = matches!(
                inner.turns.get(&oldest).map(|r| &r.status),
                Some(TurnStatus::Completed(_)) | Some(TurnStatus::Failed(_))
            );
            if removable {
                inner.turns.remove(&oldest);
            }
        }
        AdmitOutcome::Fresh(TurnGuard {
            state: Arc::clone(self),
            conversation: Arc::clone(conv),
            turn_id: turn_id.to_owned(),
            slot_held: true,
        })
    }

    /// Sweeps expired conversations and returns how many remain. Lets the
    /// handler refuse at the conversation cap before seeding a scratch
    /// directory that would then be orphaned.
    pub fn sweep_and_count(&self) -> usize {
        let mut map = self.conversations.lock().unwrap();
        sweep_expired_locked(&mut map, self.config.conversation_ttl);
        map.len()
    }

    /// Number of turns currently running.
    pub fn active_turn_count(&self) -> usize {
        *self.active_turns.lock().unwrap()
    }
}

fn sweep_expired_locked(map: &mut HashMap<String, Arc<Conversation>>, ttl: Duration) {
    map.retain(|_, conv| {
        let inner = conv.inner.lock().unwrap();
        inner.busy || inner.last_used.elapsed() <= ttl
    });
}

/// Owns one in-flight turn. Dropping it — on normal completion, on error,
/// or because the client disconnected and Laravel dropped the producer —
/// releases the conversation busy flag and the global slot, and marks a
/// still-`InFlight` turn as `Failed("cancelled")`.
pub struct TurnGuard {
    state: Arc<ServiceState>,
    conversation: Arc<Conversation>,
    turn_id: String,
    slot_held: bool,
}

impl TurnGuard {
    /// Marks the turn completed with its normalized events (for replay).
    pub fn complete(&self, events: Vec<(String, String)>) {
        let mut inner = self.conversation.inner.lock().unwrap();
        if let Some(record) = inner.turns.get_mut(&self.turn_id) {
            record.status = TurnStatus::Completed(events);
        }
        inner.last_used = Instant::now();
    }

    /// Marks the turn failed with a stable client-visible error code.
    pub fn fail(&self, code: &'static str) {
        let mut inner = self.conversation.inner.lock().unwrap();
        if let Some(record) = inner.turns.get_mut(&self.turn_id)
            && matches!(record.status, TurnStatus::InFlight)
        {
            record.status = TurnStatus::Failed(code);
        }
        inner.last_used = Instant::now();
    }
}

impl Drop for TurnGuard {
    fn drop(&mut self) {
        {
            let mut inner = self.conversation.inner.lock().unwrap();
            inner.busy = false;
            if let Some(record) = inner.turns.get_mut(&self.turn_id)
                && matches!(record.status, TurnStatus::InFlight)
            {
                record.status = TurnStatus::Failed("cancelled");
            }
            inner.last_used = Instant::now();
        }
        if self.slot_held {
            let mut active = self.state.active_turns.lock().unwrap();
            *active = active.saturating_sub(1);
            self.slot_held = false;
        }
    }
}

#[cfg(test)]
mod tests {
    // Unit tests, permitted case (§ Testing: integration first): private
    // idle-clock invariants of `conversation()` that the public HTTP path
    // can only reach by waiting out a real TTL (the expiry behaviour
    // itself is also covered end-to-end in `tests/chat_http.rs`).

    use super::*;
    use crate::config::ProviderKind;

    fn test_state(ttl: Duration) -> Arc<ServiceState> {
        ServiceState::new(ChatConfig {
            port: 8000,
            ui_dir: PathBuf::from("ui"),
            scratch_root: PathBuf::from("scratch"),
            provider: ProviderKind::Fake {
                bin: PathBuf::from("fake-provider"),
            },
            turn_timeout: Duration::from_secs(10),
            conversation_ttl: ttl,
            obs_enabled: false,
            obs_capture_level: crate::observability::CaptureLevel::Info,
        })
    }

    fn backdate(conv: &Conversation, idle_for: Duration) {
        conv.inner.lock().unwrap().last_used = Instant::now() - idle_for;
    }

    #[test]
    fn lookup_enforces_idle_ttl_and_evicts() {
        let state = test_state(Duration::from_secs(60));
        let conv = state
            .create_conversation(
                "chat_test".to_owned(),
                "token".to_owned(),
                PathBuf::from("work"),
            )
            .unwrap();
        backdate(&conv, Duration::from_secs(120));
        assert!(
            state.conversation("chat_test").is_none(),
            "idle past TTL must not be revived by lookup"
        );
        assert_eq!(state.sweep_and_count(), 0, "expired entry is evicted");
    }

    #[test]
    fn lookup_within_ttl_touches_the_clock() {
        let state = test_state(Duration::from_secs(60));
        let conv = state
            .create_conversation(
                "chat_test".to_owned(),
                "token".to_owned(),
                PathBuf::from("work"),
            )
            .unwrap();
        backdate(&conv, Duration::from_secs(30));
        assert!(state.conversation("chat_test").is_some());
        assert!(
            conv.inner.lock().unwrap().last_used.elapsed() < Duration::from_secs(5),
            "a live lookup resets the idle clock"
        );
    }

    #[test]
    fn busy_conversation_is_exempt_from_ttl() {
        let state = test_state(Duration::from_secs(60));
        let conv = state
            .create_conversation(
                "chat_test".to_owned(),
                "token".to_owned(),
                PathBuf::from("work"),
            )
            .unwrap();
        conv.inner.lock().unwrap().busy = true;
        backdate(&conv, Duration::from_secs(7200));
        assert!(
            state.conversation("chat_test").is_some(),
            "a running turn keeps its conversation alive past the TTL"
        );
    }

    #[test]
    fn remove_conversation_refuses_while_busy() {
        let state = test_state(Duration::from_secs(60));
        let conv = state
            .create_conversation(
                "chat_test".to_owned(),
                "token".to_owned(),
                PathBuf::from("work"),
            )
            .unwrap();
        conv.inner.lock().unwrap().busy = true;
        assert!(!state.remove_conversation("chat_test"));
        conv.inner.lock().unwrap().busy = false;
        assert!(state.remove_conversation("chat_test"));
        assert_eq!(state.sweep_and_count(), 0);
    }
}
