//! HTTP handlers: the chat turn endpoint, static UI serving, and fallbacks.
//!
//! Every rejection before streaming starts is a JSON body of the exact shape
//! `{"error":{"code":"<stable code>","message":"<generic message>"}}` with a
//! matching status. Messages never echo request data, provider output, or
//! filesystem paths.

use std::path::{Path, PathBuf};
use std::sync::Arc;

use laravel::axum::body::Body;
use laravel::axum::body::to_bytes;
use laravel::axum::extract::Request as AxumRequest;
use laravel::axum::http::{HeaderMap, Response as HttpResponse};
use laravel::cookie::{Cookie, SameSite};
use laravel::http::sse::{Event, EventStream};
use laravel::http::{IntoResponse as LaravelIntoResponse, Json, Response, StatusCode};
use laravel::routing::Router;
use serde::Deserialize;
use serde_json::{Value, json};

use crate::config::{
    AGENT_FILE, BINDING_COOKIE, CONVERSATION_HEADER, MAX_BODY_BYTES, MAX_PROMPT_BYTES,
};
use crate::provider;
use crate::security;
use crate::state::{AdmitError, AdmitOutcome, ServiceState};

/// The one accepted request body for `POST /api/chat/turns`. Unknown fields
/// (including any browser-supplied model, agent, session, or tool settings)
/// are rejected outright.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct TurnRequest {
    conversation: Option<String>,
    turn_id: String,
    text: String,
}

/// Builds a pre-stream JSON error response.
fn json_error(status: StatusCode, code: &str, message: &str) -> HttpResponse<Body> {
    Json(json!({"error": {"code": code, "message": message}}))
        .with_status(status)
        .into_http()
}

fn invalid_request() -> HttpResponse<Body> {
    json_error(
        StatusCode::BAD_REQUEST,
        "invalid_request",
        "Invalid request.",
    )
}

/// Reads a header as an owned string (non-UTF8/visible-ASCII values read as
/// absent, matching the framework's `Request::header`).
fn header_str(headers: &HeaderMap, name: &str) -> Option<String> {
    headers
        .get(name)
        .and_then(|v| v.to_str().ok())
        .map(ToOwned::to_owned)
}

/// Reads one cookie value from the raw `Cookie` header.
fn cookie_value(headers: &HeaderMap, name: &str) -> Option<String> {
    let raw = header_str(headers, "cookie")?;
    raw.split(';')
        .filter_map(|part| part.trim().split_once('='))
        .find(|(n, _)| *n == name)
        .map(|(_, v)| v.trim().to_owned())
}

/// Registers every route. The chat endpoint is a POST under the fixed
/// `/api/chat/turns` path; the catch-all GET serves the built UI; the
/// fallback answers unknown API paths with JSON 404 and everything else
/// with the static handler (which itself decides SPA fallback vs 404).
pub fn register_routes(route: &mut Router, state: Arc<ServiceState>) {
    let chat_state = Arc::clone(&state);
    // No LimitBody middleware here on purpose: the framework would reject
    // an over-limit Content-Length before the handler runs, with its own
    // HTML error page. The handler enforces the stricter MAX_BODY_BYTES
    // cap itself (declared length pre-check plus bounded read), so every
    // rejection keeps the documented JSON shape.
    route.post("/api/chat/turns", move |request: AxumRequest| {
        let state = Arc::clone(&chat_state);
        async move { chat_turn(state, request).await }
    });

    let static_state = Arc::clone(&state);
    route.get("/", move |request: AxumRequest| {
        let state = Arc::clone(&static_state);
        async move { serve_static(state, request, "").await }
    });
    let static_state = Arc::clone(&state);
    route.get("/{*path}", move |request: AxumRequest| {
        let state = Arc::clone(&static_state);
        async move {
            let path = request.uri().path().to_owned();
            serve_static(state, request, &path).await
        }
    });

    route.fallback(|request: AxumRequest| async move {
        let path = request.uri().path().to_owned();
        if path == "/api" || path.starts_with("/api/") {
            json_error(StatusCode::NOT_FOUND, "not_found", "Not found.")
        } else {
            // Non-GET methods on UI paths have no meaning here.
            json_error(
                StatusCode::METHOD_NOT_ALLOWED,
                "method_not_allowed",
                "Method not allowed.",
            )
        }
    });
}

/// Handles one chat turn. See the crate README for the full contract.
async fn chat_turn(state: Arc<ServiceState>, request: AxumRequest) -> HttpResponse<Body> {
    let port = state.config.port;

    let headers = request.headers().clone();
    // Host must name this loopback authority exactly.
    if !security::host_allowed(header_str(&headers, "host").as_deref(), port) {
        return json_error(
            StatusCode::FORBIDDEN,
            "forbidden_origin",
            "Request origin is not allowed.",
        );
    }
    // Mutations must carry an Origin (browsers always send one on POST
    // fetch) and it must be exactly this loopback origin.
    if !security::origin_allowed(header_str(&headers, "origin").as_deref(), port) {
        return json_error(
            StatusCode::FORBIDDEN,
            "forbidden_origin",
            "Request origin is not allowed.",
        );
    }
    let content_type_ok = header_str(&headers, "content-type").is_some_and(|ct| {
        let ct = ct.trim().to_ascii_lowercase();
        ct == "application/json" || ct.starts_with("application/json;")
    });
    if !content_type_ok {
        return json_error(
            StatusCode::UNSUPPORTED_MEDIA_TYPE,
            "unsupported_media_type",
            "Expected application/json.",
        );
    }
    if let Some(len) =
        header_str(&headers, "content-length").and_then(|v| v.trim().parse::<usize>().ok())
        && len > MAX_BODY_BYTES
    {
        return json_error(
            StatusCode::PAYLOAD_TOO_LARGE,
            "payload_too_large",
            "Request body is too large.",
        );
    }
    let cookie_token = cookie_value(&headers, BINDING_COOKIE);

    // Read the raw body ourselves so the schema is exact (unknown fields
    // rejected) and framework input transforms cannot alter the prompt.
    let body = match to_bytes(request.into_body(), MAX_BODY_BYTES).await {
        Ok(body) => body,
        Err(_) => {
            return json_error(
                StatusCode::PAYLOAD_TOO_LARGE,
                "payload_too_large",
                "Request body is too large.",
            );
        }
    };
    let parsed: TurnRequest = match serde_json::from_slice(&body) {
        Ok(parsed) => parsed,
        Err(_) => return invalid_request(),
    };
    if !security::is_valid_turn_id(&parsed.turn_id)
        || parsed.text.trim().is_empty()
        || parsed.text.len() > MAX_PROMPT_BYTES
    {
        return invalid_request();
    }

    // Resolve or create the conversation. The browser never supplies a
    // provider session, model, or working directory — only this opaque id.
    let (conversation, is_new) = match &parsed.conversation {
        Some(id) => {
            if !security::is_conversation_id(id) {
                return invalid_request();
            }
            let Some(conv) = state.conversation(id) else {
                return json_error(
                    StatusCode::NOT_FOUND,
                    "conversation_not_found",
                    "Conversation not found.",
                );
            };
            if !conv.binding_matches(cookie_token.as_deref()) {
                return json_error(
                    StatusCode::FORBIDDEN,
                    "conversation_forbidden",
                    "Conversation is bound to another browser.",
                );
            }
            (conv, false)
        }
        None => match create_conversation(&state) {
            Ok(conv) => (conv, true),
            Err(response) => return response,
        },
    };

    match state.admit_turn(&conversation, &parsed.turn_id, &parsed.text) {
        AdmitOutcome::Replay(events) => replay_response(&conversation.id, events, is_new),
        AdmitOutcome::TurnIdReused => json_error(
            StatusCode::CONFLICT,
            "turn_id_reused",
            "This turn_id was already used with different text.",
        ),
        AdmitOutcome::TurnFailed => json_error(
            StatusCode::CONFLICT,
            "turn_failed",
            "This turn_id already failed. Use a new turn_id to retry.",
        ),
        AdmitOutcome::Refused(AdmitError::ConversationBusy) => json_error(
            StatusCode::CONFLICT,
            "conversation_busy",
            "A turn is already in progress for this conversation.",
        ),
        AdmitOutcome::Refused(AdmitError::TooManyActiveTurns) => json_error(
            StatusCode::TOO_MANY_REQUESTS,
            "too_many_active_turns",
            "Too many active turns. Try again later with the same turn_id.",
        ),
        AdmitOutcome::Fresh(guard) => {
            let conversation_id = conversation.id.clone();
            let turn_id = parsed.turn_id.clone();
            let prompt = parsed.text.clone();
            let workdir = conversation.workdir.clone();
            let producer_state = Arc::clone(&state);
            let mut stream = EventStream::channel(async move |sse| {
                provider::run_turn(
                    producer_state,
                    guard,
                    conversation_id,
                    turn_id,
                    prompt,
                    workdir,
                    sse,
                )
                .await;
                Ok(())
            })
            .without_end_event();
            stream = stream.with_header(CONVERSATION_HEADER, conversation.id.clone());
            if is_new {
                stream =
                    stream.with_cookie(binding_cookie(conversation.binding_token().to_owned()));
            }
            Response::new(stream).into_http()
        }
    }
}

fn binding_cookie(token: String) -> Cookie {
    Cookie::new(BINDING_COOKIE, token)
        .path("/api/chat")
        .http_only(true)
        .same_site(SameSite::Strict)
        .max_age(std::time::Duration::from_secs(3_600))
}

/// Creates a conversation record plus its scratch working directory seeded
/// with the deny-all agent definition. Fails closed (500, generic) when the
/// scratch tree cannot be prepared.
fn create_conversation(
    state: &Arc<ServiceState>,
) -> Result<Arc<crate::state::Conversation>, HttpResponse<Body>> {
    let unavailable = || {
        json_error(
            StatusCode::INTERNAL_SERVER_ERROR,
            "provider_unavailable",
            "The provider is unavailable.",
        )
    };
    if state.sweep_and_count() >= crate::config::MAX_CONVERSATIONS {
        return Err(json_error(
            StatusCode::SERVICE_UNAVAILABLE,
            "conversation_limit",
            "Too many conversations. Try again later.",
        ));
    }
    let id = security::new_conversation_id().ok_or_else(unavailable)?;
    let token = security::new_binding_token().ok_or_else(unavailable)?;
    let workdir = state.config.scratch_root.join(&id);
    let agent_dir = workdir.join(".opencode").join("agents");
    if std::fs::create_dir_all(&agent_dir).is_err()
        || std::fs::write(agent_dir.join("chat.md"), AGENT_FILE).is_err()
    {
        return Err(json_error(
            StatusCode::INTERNAL_SERVER_ERROR,
            "provider_unavailable",
            "The provider is unavailable.",
        ));
    }
    state
        .create_conversation(id, token, workdir)
        .ok_or_else(|| {
            json_error(
                StatusCode::SERVICE_UNAVAILABLE,
                "conversation_limit",
                "Too many conversations. Try again later.",
            )
        })
}

/// Streams a completed turn's stored events back, byte-identical payloads,
/// without touching the provider.
fn replay_response(
    conversation_id: &str,
    events: Vec<(String, String)>,
    _is_new: bool,
) -> HttpResponse<Body> {
    let stream = EventStream::channel(async move |sse| {
        for (name, data) in &events {
            let value: Value = serde_json::from_str(data).unwrap_or(Value::Null);
            if sse
                .send(Event::new(name.clone(), Json(value)))
                .await
                .is_err()
            {
                break;
            }
        }
        Ok(())
    })
    .without_end_event()
    .with_header(CONVERSATION_HEADER, conversation_id.to_owned());
    Response::new(stream).into_http()
}

/// Serves one file from the built UI tree, or the SPA fallback.
///
/// `raw_path` is the request path (percent-encoded). Traversal segments are
/// rejected; the canonical target must stay inside the canonical UI dir.
/// Extensionless unknown paths fall back to `index.html`; missing files
/// with an extension are a plain 404. Unknown `/api/*` paths are JSON 404.
async fn serve_static(
    state: Arc<ServiceState>,
    request: AxumRequest,
    raw_path: &str,
) -> HttpResponse<Body> {
    let port = state.config.port;
    let headers = request.headers().clone();
    if !security::host_allowed(header_str(&headers, "host").as_deref(), port) {
        return json_error(
            StatusCode::FORBIDDEN,
            "forbidden_origin",
            "Request origin is not allowed.",
        );
    }
    if let Some(origin) = header_str(&headers, "origin")
        && !security::origin_allowed(Some(origin.as_str()), port)
    {
        return json_error(
            StatusCode::FORBIDDEN,
            "forbidden_origin",
            "Request origin is not allowed.",
        );
    }

    let Some(decoded) = security::percent_decode(if raw_path.is_empty() { "/" } else { raw_path })
    else {
        return plain_not_found();
    };
    if decoded == "/api" || decoded.starts_with("/api/") {
        return json_error(StatusCode::NOT_FOUND, "not_found", "Not found.");
    }

    let ui_dir = state.config.ui_dir.clone();
    let relative = decoded.trim_start_matches('/');
    let segments: Vec<&str> = relative.split('/').filter(|s| !s.is_empty()).collect();
    if segments
        .iter()
        .any(|s| *s == ".." || *s == "." || s.contains('\\') || s.chars().any(|c| c.is_control()))
    {
        return plain_not_found();
    }

    let mut target = ui_dir.join("index.html");
    let mut is_index = relative.is_empty();
    if !segments.is_empty() {
        let candidate: PathBuf = segments.iter().collect();
        let joined = ui_dir.join(&candidate);
        if joined.is_file() {
            match (ui_dir.canonicalize(), joined.canonicalize()) {
                (Ok(root), Ok(real)) if real.starts_with(&root) => {
                    target = real;
                    is_index = candidate.file_name().is_some_and(|n| n == "index.html");
                }
                _ => return plain_not_found(),
            }
        } else if has_extension(&candidate) {
            return plain_not_found();
        }
        // Extensionless unknown paths keep the index fallback.
    }

    let bytes = match tokio::fs::read(&target).await {
        Ok(bytes) => bytes,
        Err(_) => return plain_not_found(),
    };
    let content_type = content_type_for(&target);
    let cache = if is_index {
        "no-cache"
    } else if relative.starts_with("_app/immutable/") {
        "public, max-age=31536000, immutable"
    } else {
        "public, max-age=3600"
    };
    Response::new(bytes)
        .with_header("content-type", content_type)
        .with_header("cache-control", cache)
        .with_header("x-content-type-options", "nosniff")
        .into_http()
}

fn plain_not_found() -> HttpResponse<Body> {
    Response::new("Not found.")
        .with_status(StatusCode::NOT_FOUND)
        .with_header("content-type", "text/plain; charset=utf-8")
        .into_http()
}

fn has_extension(path: &Path) -> bool {
    path.extension().is_some_and(|e| !e.is_empty())
}

/// Minimal content-type map for built web assets.
fn content_type_for(path: &Path) -> &'static str {
    match path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_ascii_lowercase()
        .as_str()
    {
        "html" | "htm" => "text/html; charset=utf-8",
        "js" | "mjs" => "text/javascript; charset=utf-8",
        "css" => "text/css; charset=utf-8",
        "json" | "map" => "application/json",
        "svg" => "image/svg+xml",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "ico" => "image/x-icon",
        "txt" => "text/plain; charset=utf-8",
        "xml" => "application/xml",
        "woff" => "font/woff",
        "woff2" => "font/woff2",
        "ttf" => "font/ttf",
        "wasm" => "application/wasm",
        _ => "application/octet-stream",
    }
}
