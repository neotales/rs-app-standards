# app-standards-server

Loopback-only local coding chat sample backend for the `app-standards`
reference app. It serves the built web UI (`ui/build`) and one chat endpoint
that streams assistant turns as normalized Server-Sent Events from a local
OpenCode CLI process the server owns end to end.

**Status: runnable in this repo, verified offline.** The server boots on
`127.0.0.1`, serves static files, and streams turns against the offline fake
provider (`tests/fixtures/fake_provider.sh`) in the test suite and in a local
smoke run. **Live verification against a real OpenCode model turn is still
pending** — no live prompt has been sent through this backend yet, and the
OpenCode-mode notes below say exactly what remains to be exercised. Nothing
here is published (`publish = false`).

The crate builds directly on the published `laravel-rust 0.4.0` with default
features disabled. It uses no sibling Vaelx adapters (none is released
against 0.4.0), no database, and no SQLx anywhere in the tree.

## Run it (fake provider, offline smoke)

```sh
mkdir -p /tmp/app-standards-chat/scratch
APP_STANDARDS_CHAT_PROVIDER=fake \
APP_STANDARDS_CHAT_FAKE_BIN="$PWD/app-standards-server/tests/fixtures/fake_provider.sh" \
APP_STANDARDS_CHAT_SCRATCH_DIR=/tmp/app-standards-chat/scratch \
APP_STANDARDS_UI_DIR=ui/build \
cargo run --locked -p app-standards-server
# then open http://127.0.0.1:8000/
```

Fake mode is for tests and this smoke run only. It requires an explicit
`APP_STANDARDS_CHAT_PROVIDER=fake`, refuses to start without
`APP_STANDARDS_CHAT_FAKE_BIN`, and prints a warning on stderr. There are no
fake responses in the default (OpenCode) configuration.

OpenCode mode (the real provider, pending live verification):

```sh
mkdir -p /tmp/app-standards-chat/scratch
APP_STANDARDS_CHAT_SCRATCH_DIR=/tmp/app-standards-chat/scratch \
APP_STANDARDS_UI_DIR=ui/build \
cargo run --locked -p app-standards-server
```

The operator's existing OpenCode sign-in (managed by OpenCode itself) is
used as-is. This server never reads credentials and never accepts provider
configuration from the browser.

## Configuration (operator environment only)

All configuration is read once at startup from this process's environment.
Invalid or missing required values fail closed with exit code 2 and a
generic stderr message. The browser can set none of this.

| Variable | Default | Meaning |
|---|---|---|
| `APP_STANDARDS_CHAT_PORT` | `8000` | Loopback port. `SERVER_PORT` is honoured as a fallback. |
| `APP_STANDARDS_UI_DIR` | `ui/build` | Built UI directory; must contain `index.html`. Canonicalised at startup. |
| `APP_STANDARDS_CHAT_PROVIDER` | `opencode` | `opencode` or `fake` (tests only). |
| `APP_STANDARDS_CHAT_FAKE_BIN` | — (required for `fake`) | Path to the fake provider executable. |
| `APP_STANDARDS_OPENCODE_BIN` | `opencode` | OpenCode executable (path or `PATH` name). |
| `APP_STANDARDS_CHAT_SCRATCH_DIR` | — (required) | Existing directory under which per-conversation scratch working directories are created. Must not be `/` and must not contain the UI directory. |
| `APP_STANDARDS_CHAT_TURN_TIMEOUT_SECS` | `120` | Per-turn provider deadline, 1–600 seconds. |
| `SERVER_HOST` | — | If set, must name a loopback address (`127.0.0.1`, `localhost`, `::1`); anything else refuses startup. The bind host is always forced to `127.0.0.1`. |

Fixed in code, never configurable: model `opencode-go/muse-ember-1.1` (no
fallback), agent `chat`, and every limit below.

## Client contract

### `POST /api/chat/turns`

One request per turn. Same-origin only from a page served by this server.

Headers the client must send:

- `Content-Type: application/json`
- `Origin` — automatically sent by browsers on POST; must be exactly
  `http://127.0.0.1:<port>`, `http://localhost:<port>`, or
  `http://[::1]:<port>`. Missing or foreign origins are refused.
- `Host` — must be the same loopback authority including the bound port.
- On subsequent turns: the binding cookie (below), sent automatically by
  same-origin `fetch`.

Body (JSON object; unknown fields are rejected):

```json
{
  "conversation": "chat_0123456789abcdef0123456789abcdef",
  "turn_id": "7f3a2d1e-0000-4000-8000-000000000001",
  "text": "Explain this repository"
}
```

| Field | Required | Rules |
|---|---|---|
| `conversation` | No (first turn) | Opaque id issued by this server (`chat_` + 32 lowercase hex). Omit to start a new conversation. Provider session ids, model names, and tool settings are never accepted here — sending them is an unknown-field error (400). |
| `turn_id` | Yes | Client-chosen idempotency key: 1–128 chars from `[A-Za-z0-9._-]`. One `turn_id` is one attempt (see deduplication). |
| `text` | Yes | Prompt text, non-empty after trimming, at most 8000 bytes. Passed to the provider on stdin, never via shell interpolation. |

### Success response: normalized SSE

`200` with `Content-Type: text/event-stream`. The client reads the body as a
stream (`fetch` + `ReadableStream`, or equivalent) and parses blocks
separated by blank lines; each block has an `event:` name and one `data:`
line containing a JSON object. Exactly one terminal event (`done` or
`error`) ends the turn, then the stream closes. There are no other event
types and no trailing sentinel event.

First turn (no `conversation` sent): the new conversation id is in the
`X-Chat-Conversation` response header and in every event payload, and the
binding cookie is set:

```http
Set-Cookie: app-standards-chat=<64 hex chars>; HttpOnly; SameSite=Strict; Path=/api/chat; Max-Age=3600
```

Store the conversation id from the header (or the first event) and send it
back on later turns. The cookie is scoped to `/api/chat`; do not read it
from script (it is `HttpOnly`) — the browser returns it automatically.

`delta` — one assistant text chunk. Provider text parts map 1:1, in order:

```text
event: delta
data: {"conversation":"chat_…","turn_id":"…","seq":1,"kind":"delta","text":"Hello"}
```

`done` — the turn finished cleanly (provider exit 0 with output seen):

```text
event: done
data: {"conversation":"chat_…","turn_id":"…","seq":3,"kind":"done"}
```

`error` — the turn failed after streaming had begun. `code` is stable;
`message` is generic and never contains provider output:

```text
event: error
data: {"conversation":"chat_…","turn_id":"…","seq":2,"kind":"error","code":"timeout","message":"The request timed out."}
```

Payload fields: `conversation` (string), `turn_id` (string), `seq` (integer,
strictly increasing per turn starting at 1 across all event types),
`kind` (mirrors the SSE event name), plus `text` on `delta` and
`code`/`message` on `error`. Parse the JSON; do not match on raw text.

### Cancellation

Abort the request (`AbortController.abort()`). The server observes the
disconnect, kills the provider child process, reaps it, marks the turn
cancelled, and releases the conversation for the next turn. A cancelled
turn is never replayed (below): continuing the conversation requires a
**new** `turn_id`. The server sends no `error` event for a client that has
already gone away.

### Deduplication (`turn_id` semantics)

The server never retries a provider call, and a `turn_id` is single-use
within a conversation:

- Same `turn_id` + same `text` after a **completed** turn → the stored
  events are replayed byte-identically (200 SSE). The provider does not run
  again. This is the safe retry path when a response was lost in transit
  after completion.
- Same `turn_id` + different `text` → `409 turn_id_reused`.
- Same `turn_id` after a failed/cancelled/timed-out turn →
  `409 turn_failed`. Use a fresh `turn_id` to make a new attempt; be aware
  the provider may have already recorded the earlier prompt in the session.
- A turn still in flight (same `turn_id`, or any turn in the same
  conversation) → `409 conversation_busy`.
- Rejections that happen **before** a turn is admitted (validation, origin,
  capacity — the JSON errors below) do not consume the `turn_id`; the same
  id may be reused after fixing the request.

### Pre-stream JSON errors

Anything refused before streaming starts is a JSON response, also for
`429`/`503`:

```json
{"error":{"code":"<stable code>","message":"<generic message>"}}
```

| Status | Code | Meaning |
|---|---|---|
| 400 | `invalid_request` | Malformed JSON, unknown fields, missing/wrong-typed fields, invalid `turn_id`, empty/oversized `text`, malformed `conversation` shape. |
| 403 | `forbidden_origin` | `Host` is not the exact loopback authority (including port), or `Origin` is missing/foreign. (A non-loopback host *name* is refused earlier, by Laravel's `TrustHosts`, with framework 400.) |
| 403 | `conversation_forbidden` | Conversation exists but the binding cookie is missing or wrong. |
| 404 | `conversation_not_found` | Well-formed `conversation` id this server did not issue (or has evicted). Unknown ids are never created on demand. |
| 404 | `not_found` | Unknown `/api/*` path. |
| 409 | `turn_id_reused` / `turn_failed` / `conversation_busy` | See deduplication above. |
| 413 | `payload_too_large` | Body over 32768 bytes (declared length or while reading). |
| 415 | `unsupported_media_type` | `Content-Type` is not `application/json`. |
| 429 | `too_many_active_turns` | Global in-flight cap (2) reached. `turn_id` not consumed. |
| 500 | `provider_unavailable` | Server-side setup failed (e.g. scratch directory could not be prepared). |
| 503 | `conversation_limit` | Conversation cap (32) reached. |

### In-stream error codes (`event: error`)

| Code | Meaning |
|---|---|
| `timeout` | Provider exceeded the per-turn deadline; the child was killed and reaped. |
| `provider_error` | Provider emitted an error event, or exited non-zero. Details are never forwarded. |
| `provider_unavailable` | Provider executable could not be started, or its stdin/stdout could not be used. |
| `malformed_provider_output` | A provider line was not usable (bad JSON, wrong shape, invalid/conflicting session id), or a clean exit produced no output at all. |
| `output_too_large` | Accumulated assistant text exceeded 65536 bytes; the child was killed. |

### Static UI serving

`GET /` and `GET /{path}` serve the configured UI directory on the same
origin. Rules: path traversal is rejected (no file outside the UI tree is
servable, symlinks included); a missing file with an extension is `404`;
an unknown extensionless path falls back to `index.html` (SPA routing);
unknown `/api/*` paths are JSON `404`, never the SPA. `index.html` is
`Cache-Control: no-cache`; `_app/immutable/` assets are
`public, max-age=31536000, immutable`; everything else is
`public, max-age=3600`. `Host`/`Origin` checks apply here too.

### Limits (all fixed, all enforced server-side)

| Limit | Value |
|---|---|
| Request body | 32768 bytes |
| Prompt text | 8000 bytes, non-empty trimmed |
| `turn_id` | 1–128 chars `[A-Za-z0-9._-]` |
| Provider line | 1 MiB per NDJSON line |
| Assistant text per turn | 65536 bytes accumulated |
| Concurrent turns (global) | 2 |
| Concurrent turns (per conversation) | 1 |
| Conversations in memory | 32, idle TTL 3600 s |
| Turn records retained (replay) | 32 per conversation |
| Per-turn deadline | 120 s default (env 1–600) |
| Server connections | 64 (`SERVER_MAX_CONNECTIONS` equivalent, set in config) |

Bodies over the framework's own 2 MiB default limit are rejected by Laravel
before the handler runs (framework 413); everything at or under it is
judged by the handler's stricter 32768-byte cap above.

## How a turn runs (provider contract)

For each admitted turn the server spawns exactly one child — argument array,
no shell — in the conversation's scratch working directory:

```text
opencode run --standalone --format json \
  --model opencode-go/muse-ember-1.1 --agent chat \
  [--session <server-held session id>]
```

Verified against `opencode run --help` (OpenCode v2.5.1 on the reference
machine) and the CLI-commands documentation: `--continue/-c`, `--session/-s`,
`--model/-m`, `--agent`, `--format json|default`, `--standalone`, and the
absence of any stdin flag are all as documented there. The server never
passes `--continue` (that would continue the operator's most recent session),
never `--auto`, `--fork`, `--worktree`, or `--file`, and never a fallback
model. The prompt is written to the child's stdin (no positional message);
`opencode run` reads piped stdin as the message when no message argument is
given. **That last behaviour, and a full live turn end to end, are part of
the pending live verification** — see below.

Session mapping is server-owned: the first turn omits `--session`, the
server captures the provider session id from the first event that carries
one (validated as `ses_` + safe characters; a conflicting later id is
malformed output), stores it against the conversation, and passes it via
`--session` on later turns. The browser never sees or supplies it.

Provider NDJSON normalisation: `text` parts become `delta` events (a
top-level `text_delta`/`delta` variant is also tolerated); `step_start` and
`step_finish` are consumed for session capture/completion only; `tool_use`
events are dropped silently — tool names, inputs, and outputs never reach
the browser; `error` events become one generic `error` event. A turn
succeeds only on clean provider exit with text or a finish event seen;
anything else is one of the in-stream errors above. The server never
auto-retries.

stderr is drained continuously to a sink and discarded: never logged, never
forwarded (provider diagnostics can contain prompts or credentials), and
prompts are never logged anywhere.

## Isolation, and where it stops

- **Deny-all agent.** Each conversation working directory is seeded with
  `.opencode/agents/chat.md`: mode `primary`, one `*`/`*` deny permission
  rule. At startup (OpenCode mode only) the server runs
  `opencode debug agents` inside a probe scratch directory, reads the
  *merged* agent definition, and refuses to start unless `chat` is primary
  and the effective permission list ends in a catch-all deny with no
  later `allow`/`ask` rule. This checks the local OpenCode configuration
  actually resolves deny-all (last-matching-rule-wins) instead of assuming
  the file alone guarantees it. Startup runs no prompt.
- **Scratch working directory.** One per conversation, under the operator's
  scratch root, used as the child cwd so OpenCode project discovery finds
  the seeded agent. This is working-directory isolation, not an operating
  system sandbox: the child still runs as the same user, OpenCode still
  merges global configuration, and permissions are policy enforced by
  OpenCode — which is precisely why the startup verification exists and
  why the containment claim is "deny-all tools under a verified merged
  policy", nothing stronger.
- **Loopback only.** The listener binds `127.0.0.1` (forced, regardless of
  environment), Laravel's `TrustHosts` trusts only loopback host names,
  and handlers re-check the exact `Host` authority (including port) and
  `Origin`. Framework debug pages are forced off.
- **Browser binding.** Conversations are bound to the `HttpOnly`,
  `SameSite=Strict` cookie issued at creation; another browser presenting
  the conversation id without that cookie is refused.
- **Process lifecycle.** Timeouts and provider errors kill (`SIGKILL` via
  `start_kill`) and reap the child with a bounded wait; client disconnect
  drops the producer, and `kill_on_drop` kills the child. Known caveat:
  killing is aimed at the direct child. A `--standalone` OpenCode server
  is a separate process tree; in the worst case a grandchild can outlive
  a force-killed parent. Process-group termination is **not** implemented
  — treat a wedged standalone server as an operator cleanup item.
- **Inheritance.** The child inherits the server process environment (that
  is how OpenCode finds its own sign-in and configuration). Do not run
  this server with unrelated secrets in its environment.
- **State lifetime.** Conversations, provider session mappings, and replay
  records live in memory only. Restarting forgets them; the provider-side
  sessions become unreachable orphans. One local user's sample, not a
  multi-tenant service.

## Fake provider (tests and smoke only)

`tests/fixtures/fake_provider.sh` speaks the same NDJSON protocol, takes
`[--session <id>]`, reads the prompt from stdin, and keeps per-session
counters in its working directory so continuity/isolation are observable in
the reply text (`reply session=ses_fake_N count=M`). Prompt markers:
`__sleep__` (emit one delta, record pid, sleep — for cancel/timeout tests),
`__malformed__` (emit a non-JSON line), `__error__` (emit an error event
carrying a secret-looking string that must never reach the browser, exit 3).

## Live verification — explicitly pending

Verified so far: workspace tests (in-process, fake provider), a loopback
smoke run with the fake provider (stream, continuity, replay, evil origin),
OpenCode-mode startup (deny-all verification passed on the reference
machine; static serving; evil origin refused before any provider call),
and fail-closed startup cases (missing scratch, non-loopback `SERVER_HOST`,
fake mode without a binary, missing UI directory — all exit 2).

Still pending, requiring an operator-approved live run (none has been sent):

1. One real turn end to end: prompt via stdin reaches the pinned
   `opencode-go/muse-ember-1.1` model under agent `chat`, deltas stream,
   `done` terminates, and the reply is a plain-text answer with no tool use.
2. Continuity: a second turn continues the same server-held session.
3. Cancellation against the real CLI (abort mid-turn kills the process).
4. Behaviour of `--standalone` startup latency within the turn deadline.

Until (1)–(4) are run and recorded, treat OpenCode-mode turns as
unverified. The fake-provider results above do not claim otherwise.

## Tests and gates

```sh
rustup run 1.100.0 cargo test --workspace --locked
rustup run 1.100.0 cargo fmt --all -- --check
rustup run 1.100.0 cargo clippy --workspace --locked --all-targets -- -D warnings
```

Integration tests (`tests/chat_http.rs`) cover: SSE stream shape, session
continuity and cross-conversation isolation, duplicate replay without
re-running the provider, `turn_id` conflicts and burned failed ids,
malformed provider output, provider-error non-leakage, disallowed
`Host`/`Origin`, unknown-field and oversized-body rejection, cookie
binding, static serving/traversal/SPA fallback, busy-turn conflicts,
timeout kill, and cancellation (producer drop) killing and reaping the
provider process. Unit tests cover the NDJSON parser, the deny-all
merge check, and the host/origin/percent-decoding matrices.
