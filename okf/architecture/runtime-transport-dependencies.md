---
type: Runtime Contract
title: Runtime transport composition and Env App recovery
tags: [architecture, dependencies, terminal]
lifecycle: contract
reviewed_at: "2026-12-16"
---
# Summary

Flowersec owns acquisition, framing, retries, connection replacement, RPC and streams. Redeven maps product authorization onto one current Env App session; Floeterm owns the terminal lifecycle. Reconnecting restores access to the workspace but does not authorize replaying a user command whose outcome is unknown.

# Contract

Runtime uses terminal-go v0.28.2 and Flowersec Go v8.3.6. Env App, Code App and Desktop use Flowersec TypeScript v8.3.6. Public sessions use fixed Transport v5 and issuer grants. Desktop Gateway and Center authenticate Runtime separately. Before freezing the shared Env session register request-only product RPCs, including one Stop without fallback. Handle control grant notifications separately.

Desktop and Runtime require epoch 77. Desktop attests session loopback authority for placement WebSockets. Runtime verifies bridge token and binds authority to private listener through Flowersec. Direct sockets require exact match. Unrecoverable initial session failure ends matching Desktop Open after status paint. Password challenges stay interactive.

Local UI uses only `StateRoot/local-ui/flowersec-v8/authority.sqlite` and adjacent `authority.key` even for rotation. Invalid records or missing key block startup. Valid restart retires outstanding grants. Spend opaque SDK keys durably before Cloud/Gateway dial, regardless of reoffer or reserialization.

WebSocketHTTPServerOptions.ApplicationHandler shares TLS across Gateway HTTP/Runtime. egress.HTTPSProxy routes Cloud explicitly. [Web Center](web-environment-center.md) uses published controller and pinned RuntimeTLS via the separate Connector. Keep Desktop SSH placementHTTP2 separate. [Terminal](runtime-terminal-lifecycle.md) owns framing/history/attachment/warmup.

Bind published artifact sources to origin/Environment and matching Service Worker across HTTPS, explicit HTTP, Cloud and private loopback. Reconnect by discriminated source. Map uppercase Portal codes via Floe HTTP classifier to canonical Flowersec outcomes preserving terminal/retryable/Retry-After. Fence updates by Desktop generation/revision. Expose one immutable diagnostic view.

Await Desktop SSH bridge before local credential fetch. Bound product fetch/body to 15 seconds. Reject mutations immediately after session HTTP failure, never queue for reconnect. Advance terminal and file writes by confirmed bytes only. File readers half-close after request and await EOF after declared body. Cancel closes immediately.

Bind Flower HTTP, custom turns and uploads to session with stable idempotency and indeterminate progress until complete. `ProxyRequestInit.sessionBound` survives Floe SSE. Host-only `ProxyServerOptions.SessionBoundRequests` lifts Env elapsed/header/SSE-idle deadlines, retaining limits, cancellation and termination. Generic proxies use finite defaults regardless of metadata. Desktop interrupts blocked writes. Shell model/directory/readiness share session and cancel on invalidation/pause/disposal. [Floret](../ai/floret-thread-runtime.md) repairs history.

# Boundaries

Product selects profiles and maps authorization. Exclude wire extensions, prose classifiers, fallback URLs, second controllers, provenance bypass and background renewal. Diagnostics cannot gate work, close PTYs or pause sessions.

# Evidence

## Transport composition
- `redeven:go.mod:10` - Source.
- `redeven:internal/agent/agent.go:20` - Published Flowersec controller, sessions, RPC and byte streams.

## Env App recovery

[Placement](../../internal/localui/placement_bridge_browser_test.go) checks `runtime_connected` across two loopback ports. With assets built and Playwright installed run `REDEVEN_PLACEMENT_BRIDGE_BROWSER=1 go test ./internal/localui -run '^TestPlacementBridge' -count=1`. WebKit uses `REDEVEN_PLACEMENT_BROWSER_ENGINE=webkit`.

[Encrypted tunnel](../../internal/runtimeproxy/flower_session_browser_test.go) uses `REDEVEN_FLOWER_SESSION_ACCEPTANCE=1 go test ./internal/runtimeproxy -run '^TestFlowerSessionBoundBrowserE2E$' -count=1 -v -timeout=6m`. Check one Go/browser socket and command through 55 s header and 75 s response stalls and SSE silence, plus cancellation, termination and oversize rejection.
