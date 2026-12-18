//! HTTP integration tests for the loopback chat server.
//!
//! Every test runs the real Laravel router in-process against the offline
//! fake provider script (no model, no network, no OpenCode binary). The
//! fake's counters live in each conversation's scratch working directory,
//! which makes provider-session continuity and isolation observable purely
//! through the normalized SSE text.

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::time::Duration;

use app_standards_server::build_app;
use app_standards_server::config::{BINDING_COOKIE, ChatConfig, ProviderKind};
use app_standards_server::state::{ServiceState, TurnStatus};
use laravel::Application;
use laravel::stream::StreamExt;
use laravel::testing::{MakesHttpRequests, TestResponse};
use serde_json::{Value, json};
use tower::ServiceExt as _;

const HOST: &str = "127.0.0.1:8000";
const ORIGIN: &str = "http://127.0.0.1:8000";

struct TestSetup {
    app: Application,
    state: Arc<ServiceState>,
    root: PathBuf,
    scratch: PathBuf,
}

impl Drop for TestSetup {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.root);
    }
}

static COUNTER: AtomicUsize = AtomicUsize::new(0);

fn setup(turn_timeout_secs: u64) -> TestSetup {
    let n = COUNTER.fetch_add(1, Ordering::SeqCst);
    let root = std::env::temp_dir().join(format!(
        "app-standards-server-test-{}-{n}",
        std::process::id()
    ));
    let ui_dir = root.join("ui");
    let scratch = root.join("scratch");
    fs::create_dir_all(ui_dir.join("_app/immutable")).unwrap();
    fs::create_dir_all(&scratch).unwrap();
    fs::write(
        ui_dir.join("index.html"),
        "<!doctype html><html><title>chat ui</title>INDEX</html>",
    )
    .unwrap();
    fs::write(ui_dir.join("_app/immutable/app.js"), "console.log('ui');").unwrap();
    // Outside the UI tree: traversal attempts must never reach this file.
    fs::write(root.join("secret.txt"), "TOPSECRET").unwrap();

    let fake_src = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/fake_provider.sh");
    let fake_bin = root.join("fake_provider.sh");
    fs::copy(&fake_src, &fake_bin).unwrap();
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(&fake_bin, fs::Permissions::from_mode(0o755)).unwrap();
    }

    let config = ChatConfig {
        port: 8000,
        ui_dir: ui_dir.clone(),
        scratch_root: scratch.clone(),
        provider: ProviderKind::Fake { bin: fake_bin },
        turn_timeout: Duration::from_secs(turn_timeout_secs),
    };
    let state = ServiceState::new(config.clone());
    let app = build_app(config, Arc::clone(&state));
    TestSetup {
        app,
        state,
        root,
        scratch,
    }
}

/// Parses normalized SSE text into `(event name, JSON data)` pairs.
fn parse_sse(text: &str) -> Vec<(String, Value)> {
    let mut out = Vec::new();
    for block in text.split("\n\n") {
        let mut name = String::new();
        let mut data = String::new();
        for line in block.lines() {
            if let Some(rest) = line.strip_prefix("event:") {
                name = rest.trim().to_owned();
            } else if let Some(rest) = line.strip_prefix("data:") {
                if !data.is_empty() {
                    data.push('\n');
                }
                data.push_str(rest.trim());
            }
        }
        if !name.is_empty() && !data.is_empty() {
            out.push((
                name,
                serde_json::from_str(&data)
                    .unwrap_or_else(|e| panic!("SSE data not JSON: {e}: {block}")),
            ));
        }
    }
    out
}

fn delta_texts(events: &[(String, Value)]) -> Vec<String> {
    events
        .iter()
        .filter(|(name, _)| name == "delta")
        .map(|(_, v)| v["text"].as_str().unwrap_or_default().to_owned())
        .collect()
}

async fn post_turn(
    app: &Application,
    previous: Option<&TestResponse>,
    conversation: Option<&str>,
    turn_id: &str,
    text: &str,
) -> TestResponse {
    let mut body = json!({"turn_id": turn_id, "text": text});
    if let Some(conv) = conversation {
        body["conversation"] = json!(conv);
    }
    let mut req = app
        .post("/api/chat/turns")
        .header("host", HOST)
        .header("origin", ORIGIN);
    if let Some(prev) = previous {
        req = req.with_cookies_from(prev);
    }
    req.json(body).await
}

fn conversation_of(response: &TestResponse) -> String {
    response
        .header("x-chat-conversation")
        .expect("conversation header present")
        .to_owned()
}

#[tokio::test]
async fn streams_deltas_then_done_and_issues_conversation_and_cookie() {
    let s = setup(10);
    let response = post_turn(&s.app, None, None, "turn-1", "hello").await;

    assert_eq!(response.status().as_u16(), 200);
    response.assert_header("content-type", "text/event-stream");
    let conversation = conversation_of(&response);
    assert!(conversation.starts_with("chat_"), "{conversation}");
    assert!(
        response.cookie(BINDING_COOKIE).is_some(),
        "binding cookie must be set on first response"
    );

    let events = parse_sse(&response.text());
    let names: Vec<&str> = events.iter().map(|(n, _)| n.as_str()).collect();
    assert_eq!(names, ["delta", "delta", "done"], "events: {:?}", events);
    let seqs: Vec<u64> = events
        .iter()
        .map(|(_, v)| v["seq"].as_u64().unwrap())
        .collect();
    assert_eq!(seqs, [1, 2, 3]);
    for (_, v) in &events {
        assert_eq!(v["conversation"], conversation);
        assert_eq!(v["turn_id"], "turn-1");
        assert!(v.get("kind").is_some());
    }
    let texts = delta_texts(&events);
    assert!(texts[0].contains("ses_fake_1"), "{texts:?}");
    assert!(texts[0].contains("count=1"), "{texts:?}");
    assert_eq!(texts[1], "second-part");
    assert!(matches!(
        s.state
            .conversation(&conversation)
            .unwrap()
            .turn_status("turn-1"),
        Some(TurnStatus::Completed(_))
    ));
}

#[tokio::test]
async fn continuity_within_conversation_and_isolation_between_conversations() {
    let s = setup(10);

    let first = post_turn(&s.app, None, None, "t1", "hello").await;
    let conv_a = conversation_of(&first);
    let second = post_turn(&s.app, Some(&first), Some(&conv_a), "t2", "again").await;
    assert_eq!(second.status().as_u16(), 200);
    let texts = delta_texts(&parse_sse(&second.text()));
    assert!(
        texts[0].contains("ses_fake_1"),
        "same provider session: {texts:?}"
    );
    assert!(
        texts[0].contains("count=2"),
        "provider saw the second turn: {texts:?}"
    );

    // A different browser (no cookie jar) starts an isolated conversation.
    let other = post_turn(&s.app, None, None, "t1", "hello").await;
    let conv_b = conversation_of(&other);
    assert_ne!(conv_a, conv_b);
    let texts = delta_texts(&parse_sse(&other.text()));
    assert!(
        texts[0].contains("ses_fake_2"),
        "new provider session: {texts:?}"
    );
    assert!(texts[0].contains("count=1"), "fresh counter: {texts:?}");
}

#[tokio::test]
async fn duplicate_completed_turn_replays_without_rerunning_provider() {
    let s = setup(10);
    let first = post_turn(&s.app, None, None, "dup-1", "hello").await;
    let conv = conversation_of(&first);
    let first_text = first.text();

    let replay = post_turn(&s.app, Some(&first), Some(&conv), "dup-1", "hello").await;
    assert_eq!(replay.status().as_u16(), 200);
    assert_eq!(replay.text(), first_text, "replay must be byte-identical");

    // The provider did not run again: the next fresh turn is count=2, not 3.
    let next = post_turn(&s.app, Some(&first), Some(&conv), "dup-2", "hello").await;
    let texts = delta_texts(&parse_sse(&next.text()));
    assert!(texts[0].contains("count=2"), "{texts:?}");
}

#[tokio::test]
async fn turn_id_conflicts_and_failed_turn_ids_are_burned() {
    let s = setup(10);
    let first = post_turn(&s.app, None, None, "same-id", "hello").await;
    let conv = conversation_of(&first);

    let conflict = post_turn(
        &s.app,
        Some(&first),
        Some(&conv),
        "same-id",
        "different text",
    )
    .await;
    assert_eq!(conflict.status().as_u16(), 409);
    assert_eq!(conflict.json()["error"]["code"], "turn_id_reused");

    let failed = post_turn(
        &s.app,
        Some(&first),
        Some(&conv),
        "bad-1",
        "please __error__ now",
    )
    .await;
    assert_eq!(
        failed.status().as_u16(),
        200,
        "provider errors stream, not HTTP errors"
    );
    let events = parse_sse(&failed.text());
    assert_eq!(events.last().unwrap().0, "error");
    assert_eq!(events.last().unwrap().1["code"], "provider_error");

    let retry_same_id = post_turn(
        &s.app,
        Some(&first),
        Some(&conv),
        "bad-1",
        "please __error__ now",
    )
    .await;
    assert_eq!(retry_same_id.status().as_u16(), 409);
    assert_eq!(retry_same_id.json()["error"]["code"], "turn_failed");
}

#[tokio::test]
async fn malformed_provider_output_is_a_generic_error_event() {
    let s = setup(10);
    let response = post_turn(&s.app, None, None, "m1", "trigger __malformed__ please").await;
    assert_eq!(response.status().as_u16(), 200);
    let text = response.text();
    let events = parse_sse(&text);
    assert_eq!(events.last().unwrap().0, "error");
    assert_eq!(
        events.last().unwrap().1["code"],
        "malformed_provider_output"
    );
    assert!(
        !text.contains("this is not json"),
        "raw provider output must not leak: {text}"
    );
}

#[tokio::test]
async fn provider_error_details_never_reach_the_browser() {
    let s = setup(10);
    let response = post_turn(&s.app, None, None, "e1", "trigger __error__ please").await;
    let text = response.text();
    assert!(
        !text.contains("FAKE_SECRET_SHOULD_NOT_LEAK"),
        "provider error leaked: {text}"
    );
    assert!(
        !text.contains("FakeError"),
        "provider error type leaked: {text}"
    );
    let events = parse_sse(&text);
    assert_eq!(events.last().unwrap().0, "error");
    assert_eq!(events.last().unwrap().1["code"], "provider_error");
}

#[tokio::test]
async fn disallowed_origin_host_and_missing_origin_are_forbidden() {
    let s = setup(10);
    let body = json!({"turn_id": "o1", "text": "hello"});

    let evil_origin = s
        .app
        .post("/api/chat/turns")
        .header("host", HOST)
        .header("origin", "https://evil.example")
        .json(body.clone())
        .await;
    assert_eq!(evil_origin.status().as_u16(), 403);
    assert_eq!(evil_origin.json()["error"]["code"], "forbidden_origin");

    // A non-loopback host name is rejected by Laravel's TrustHosts layer
    // (400) before the handler runs; see the README contract.
    let evil_host = s
        .app
        .post("/api/chat/turns")
        .header("host", "evil.example:8000")
        .header("origin", ORIGIN)
        .json(body.clone())
        .await;
    assert_eq!(evil_host.status().as_u16(), 400);

    // A trusted loopback name on the wrong port passes TrustHosts but is
    // refused by the handler's exact-authority check.
    let wrong_port = s
        .app
        .post("/api/chat/turns")
        .header("host", "127.0.0.1:9000")
        .header("origin", ORIGIN)
        .json(body.clone())
        .await;
    assert_eq!(wrong_port.status().as_u16(), 403);
    assert_eq!(wrong_port.json()["error"]["code"], "forbidden_origin");

    let no_origin = s
        .app
        .post("/api/chat/turns")
        .header("host", HOST)
        .json(body)
        .await;
    assert_eq!(no_origin.status().as_u16(), 403);
    assert_eq!(no_origin.json()["error"]["code"], "forbidden_origin");
}

#[tokio::test]
async fn invalid_bodies_and_unknown_fields_are_rejected() {
    let s = setup(10);

    // Browser-supplied model/agent/session configuration is refused.
    let sneaky = s
        .app
        .post("/api/chat/turns")
        .header("host", HOST)
        .header("origin", ORIGIN)
        .json(json!({"turn_id": "x1", "text": "hi", "model": "other/model", "session": "ses_evil"}))
        .await;
    assert_eq!(sneaky.status().as_u16(), 400);
    assert_eq!(sneaky.json()["error"]["code"], "invalid_request");

    let empty_text = post_turn(&s.app, None, None, "x2", "   ").await;
    assert_eq!(empty_text.status().as_u16(), 400);

    let bad_turn_id = post_turn(&s.app, None, None, "has space", "hi").await;
    assert_eq!(bad_turn_id.status().as_u16(), 400);

    let not_json = s
        .app
        .post("/api/chat/turns")
        .header("host", HOST)
        .header("origin", ORIGIN)
        .header("content-type", "application/json")
        .body("{not json")
        .await;
    assert_eq!(not_json.status().as_u16(), 400);
    assert_eq!(not_json.json()["error"]["code"], "invalid_request");

    let too_long_text = "x".repeat(9_000);
    let long = post_turn(&s.app, None, None, "x3", &too_long_text).await;
    assert_eq!(long.status().as_u16(), 400);

    let big_body = format!("{{\"turn_id\":\"x4\",\"text\":\"{}\"}}", "y".repeat(40_000));
    let oversized = s
        .app
        .post("/api/chat/turns")
        .header("host", HOST)
        .header("origin", ORIGIN)
        .header("content-type", "application/json")
        .body(big_body)
        .await;
    assert_eq!(oversized.status().as_u16(), 413);
    assert_eq!(oversized.json()["error"]["code"], "payload_too_large");
}

#[tokio::test]
async fn conversation_binding_is_enforced() {
    let s = setup(10);
    let first = post_turn(&s.app, None, None, "b1", "hello").await;
    let conv = conversation_of(&first);

    // Another browser (no binding cookie) cannot continue it.
    let foreign = post_turn(&s.app, None, Some(&conv), "b2", "hello").await;
    assert_eq!(foreign.status().as_u16(), 403);
    assert_eq!(foreign.json()["error"]["code"], "conversation_forbidden");

    // A wrong cookie is equally refused.
    let wrong = s
        .app
        .post("/api/chat/turns")
        .header("host", HOST)
        .header("origin", ORIGIN)
        .cookie(BINDING_COOKIE, "deadbeef".repeat(8))
        .json(json!({"conversation": conv, "turn_id": "b3", "text": "hello"}))
        .await;
    assert_eq!(wrong.status().as_u16(), 403);

    // Unknown (well-formed) ids are 404, never created on demand.
    let unknown_id = format!("chat_{}", "0".repeat(32));
    let unknown = post_turn(&s.app, Some(&first), Some(&unknown_id), "b4", "hello").await;
    assert_eq!(unknown.status().as_u16(), 404);
    assert_eq!(unknown.json()["error"]["code"], "conversation_not_found");
}

#[tokio::test]
async fn static_ui_serving_spa_fallback_traversal_and_api_404() {
    let s = setup(10);

    let index = s.app.get("/").header("host", HOST).await;
    assert_eq!(index.status().as_u16(), 200);
    assert!(index.text().contains("INDEX"));
    index.assert_header("content-type", "text/html; charset=utf-8");

    let asset = s
        .app
        .get("/_app/immutable/app.js")
        .header("host", HOST)
        .await;
    assert_eq!(asset.status().as_u16(), 200);
    assert!(asset.text().contains("console.log"));
    asset.assert_header("content-type", "text/javascript; charset=utf-8");

    // SPA fallback for extensionless client routes.
    let spa = s.app.get("/some/client/route").header("host", HOST).await;
    assert_eq!(spa.status().as_u16(), 200);
    assert!(spa.text().contains("INDEX"));

    // Missing asset with extension: plain 404.
    let missing = s.app.get("/missing.js").header("host", HOST).await;
    assert_eq!(missing.status().as_u16(), 404);

    // Traversal never escapes the UI tree.
    for path in [
        "/%2e%2e/secret.txt",
        "/../secret.txt",
        "/_app/../../secret.txt",
    ] {
        let resp = s.app.get(path).header("host", HOST).await;
        assert_eq!(resp.status().as_u16(), 404, "path {path}");
        assert!(!resp.text().contains("TOPSECRET"), "path {path} leaked");
    }

    // Unknown API paths are JSON 404, not the SPA.
    let api = s.app.get("/api/nope").header("host", HOST).await;
    assert_eq!(api.status().as_u16(), 404);
    assert_eq!(api.json()["error"]["code"], "not_found");

    // Bad Host is refused on static routes too (framework TrustHosts: 400).
    let bad_host = s.app.get("/").header("host", "evil.example:8000").await;
    assert_eq!(bad_host.status().as_u16(), 400);
    // Trusted name, wrong port: the handler's exact-authority check (403).
    let wrong_port = s.app.get("/").header("host", "127.0.0.1:9000").await;
    assert_eq!(wrong_port.status().as_u16(), 403);
}

#[tokio::test]
async fn timeout_kills_the_provider_and_reports_a_timeout_error() {
    let s = setup(1);
    let response = tokio::time::timeout(
        Duration::from_secs(15),
        post_turn(&s.app, None, None, "slow-1", "please __sleep__ now"),
    )
    .await
    .expect("turn must finish (timeout) well within the harness bound");
    let events = parse_sse(&response.text());
    assert_eq!(events.last().unwrap().0, "error");
    assert_eq!(events.last().unwrap().1["code"], "timeout");
    assert_eq!(s.state.active_turn_count(), 0);
}

#[tokio::test]
async fn cancellation_kills_provider_releases_conversation_and_busy_conflicts() {
    let s = setup(10);
    let first = post_turn(&s.app, None, None, "c1", "hello").await;
    let conv_id = conversation_of(&first);
    let token = first.cookie(BINDING_COOKIE).expect("binding cookie");

    // Start a long-running turn over a raw streaming response.
    let body =
        json!({"conversation": conv_id, "turn_id": "sleep-1", "text": "please __sleep__ now"});
    let request = http::Request::post("http://127.0.0.1:8000/api/chat/turns")
        .header("host", HOST)
        .header("origin", ORIGIN)
        .header("content-type", "application/json")
        .header("cookie", format!("{BINDING_COOKIE}={token}"))
        .body(laravel::axum::body::Body::from(body.to_string()))
        .unwrap();
    let response = s.app.clone().into_router().oneshot(request).await.unwrap();
    assert_eq!(response.status().as_u16(), 200);
    let mut stream = response.into_body().into_data_stream();
    let first_chunk = tokio::time::timeout(Duration::from_secs(5), stream.next())
        .await
        .expect("first chunk arrives")
        .expect("stream item")
        .expect("chunk ok");
    assert!(String::from_utf8_lossy(&first_chunk).contains("started"));

    // While it runs: the same conversation refuses new turns, and the same
    // turn_id reports busy rather than being re-executed.
    let busy_new = post_turn(&s.app, Some(&first), Some(&conv_id), "other", "hello").await;
    assert_eq!(busy_new.status().as_u16(), 409);
    assert_eq!(busy_new.json()["error"]["code"], "conversation_busy");
    let busy_dup = post_turn(
        &s.app,
        Some(&first),
        Some(&conv_id),
        "sleep-1",
        "please __sleep__ now",
    )
    .await;
    assert_eq!(busy_dup.status().as_u16(), 409);
    assert_eq!(busy_dup.json()["error"]["code"], "conversation_busy");

    // The fake recorded its pid; capture it before cancelling.
    let workdir = s.scratch.join(&conv_id);
    let pid_file = workdir.join("fake-sleep.pid");
    let pid: Option<u32> = tokio::time::timeout(Duration::from_secs(5), async {
        loop {
            if let Ok(contents) = tokio::fs::read_to_string(&pid_file).await
                && let Ok(pid) = contents.trim().parse::<u32>()
            {
                return pid;
            }
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
    })
    .await
    .ok();

    // Client disconnect: drop the body mid-stream.
    drop(stream);

    // The turn is marked cancelled, capacity is released, and (on Linux)
    // the provider process is actually gone.
    let conv = s
        .state
        .conversation(&conv_id)
        .expect("conversation still exists");
    tokio::time::timeout(Duration::from_secs(5), async {
        loop {
            let cancelled = matches!(
                conv.turn_status("sleep-1"),
                Some(TurnStatus::Failed("cancelled"))
            );
            if cancelled && !conv.is_busy() && s.state.active_turn_count() == 0 {
                break;
            }
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
    })
    .await
    .expect("turn cleanup after disconnect");
    #[cfg(target_os = "linux")]
    if let Some(pid) = pid {
        tokio::time::timeout(Duration::from_secs(5), async {
            loop {
                if !Path::new(&format!("/proc/{pid}")).exists() {
                    break;
                }
                tokio::time::sleep(Duration::from_millis(10)).await;
            }
        })
        .await
        .expect("provider process must be reaped/killed after cancel");
    }

    // The conversation is usable again on the same provider session:
    // hello (count=1), cancelled sleep (count=2), now count=3.
    let after = post_turn(&s.app, Some(&first), Some(&conv_id), "c2", "hello again").await;
    assert_eq!(after.status().as_u16(), 200);
    let texts = delta_texts(&parse_sse(&after.text()));
    assert!(texts[0].contains("ses_fake_1"), "{texts:?}");
    assert!(texts[0].contains("count=3"), "{texts:?}");
}

#[test]
fn ui_fixtures_exist() {
    // Guard against accidentally renaming the fixture directories above.
    let s_root = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/fake_provider.sh");
    assert!(s_root.is_file());
}
