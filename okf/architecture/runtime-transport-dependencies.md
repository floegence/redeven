---
type: Runtime Contract
title: Runtime transport composition and Env App recovery
tags: [architecture, dependencies, terminal]
lifecycle: contract
reviewed_at: "2026-12-14"
---
# Summary

Flowersec owns acquisition, framing, retries, connection replacement, RPC and streams. Redeven maps product authorization onto one current Env App session; Floeterm owns the terminal lifecycle. Reconnecting restores access to the workspace but does not authorize replaying a user command whose outcome is unknown.

# Contract

Runtime uses terminal-go v0.28.2 and Flowersec Go v8.3.6. Env App, Code App and Desktop use Flowersec TypeScript v8.3.6. Public sessions retain Transport v5 with issuer-managed grants; there is no wire negotiation. Desktop Gateway and Center authenticate the Runtime service separately. Each Env App shares one current session across views. Register product RPCs as requests before session freeze; notifications cannot invoke them. The control grant notification has its own handler. Stop is one RPC command, without fallback.

Desktop and Runtime require compatibility epoch 76. For placement WebSockets, Desktop attests the browser-facing loopback authority from its own session. Runtime verifies the bridge token and binds that authority to its private listener with Flowersec. Direct local sessions retain exact socket matching. A terminal initial session failure ends the matching Desktop Open after the Env App paints its status. Password challenges remain interactive.

Local UI opens only `StateRoot/local-ui/flowersec-v8/authority.sqlite` and its adjacent `authority.key`, including for key rotation. Startup never imports authorizations from outside that directory. Invalid retained records or a missing key prevent startup; a valid restart retires outstanding grants. Dialers durably consume the opaque SDK lookup key before using a Cloud or Gateway grant. A later offer or a different JSON encoding never makes a spent credential usable again.

Published WebSocketHTTPServerOptions.ApplicationHandler composes Gateway HTTP/Runtime on one TLS endpoint; egress.HTTPSProxy supplies explicit Cloud routing. [Web Center](web-environment-center.md) uses published controller/pinned RuntimeTLS/in-process Connector without new wire/replay. Desktop SSH placementHTTP2 remains separate. [Terminal](runtime-terminal-lifecycle.md) owns framing/history/attachment/warmup.

Env App adapts published artifact sources to exact origin/environment across HTTPS,explicit HTTP,Cloud/private loopback,requiring matching Service Worker control. Reconnect uses discriminated source contract. Map Portal uppercase codes to Floe HTTP classifier; emit canonical Flowersec codes retaining terminal/retryable/Retry-After authority. Desktop generation/revision fences stale updates. One immutable diagnostic view,no business-request replay.

Redeven waits for Desktop SSH bridge readiness before requesting local credentials and bounds the product fetch/body to 15 seconds. Flowersec owns protocol retries. Failed session HTTP rejects mutations immediately. A retained view never queues them for reconnect. Terminal and file adapters advance by the byte count written and never replay an uncertain prefix. File readers close the write side after sending the request and wait for EOF after the declared response body. Cancellation closes the stream immediately.

Flower HTTP uses bound session fetch, including custom turns and uploads with stable idempotency, limits/cancellation and indeterminate progress until completion. Published `ProxyRequestInit.sessionBound` and host-only `ProxyServerOptions.SessionBoundRequests` remove Env elapsed/header/SSE-idle deadlines, not limits, cancellation or session termination. Generic proxies retain finite defaults; request metadata cannot grant server policy. Desktop request ownership interrupts blocked writes. Floe SSE preserves the flag. Shell model/directory/readiness share session and cancel on invalidation/pause/disposal. No wire extension; [Floret](../ai/floret-thread-runtime.md) owns historical repair.

# Boundaries

Upstream owns acquisition/retry/framing/replacement; product chooses profile and maps authorization. No prose classifiers, fallback URL, second controller, provenance bypass or background renewal. Session diagnostics never admit/reject work, close PTY or pause a session. Desktop bridge observation is not another transport.

# Evidence

## Transport composition
- `redeven:go.mod:10` - Source.
- `redeven:internal/agent/agent.go:20` - Published Flowersec controller, sessions, RPC and byte streams.

## Env App recovery

[Placement admission](../../internal/localui/placement_bridge_browser_test.go) verifies the built Env App reports `runtime_connected` through two distinct loopback ports. With built assets and Playwright installed, run `REDEVEN_PLACEMENT_BRIDGE_BROWSER=1 go test ./internal/localui -run '^TestPlacementBridge' -count=1`. Set `REDEVEN_PLACEMENT_BROWSER_ENGINE=webkit` for WebKit.

[Real encrypted-tunnel acceptance](../../internal/runtimeproxy/flower_session_browser_test.go): `REDEVEN_FLOWER_SESSION_ACCEPTANCE=1 go test ./internal/runtimeproxy -run '^TestFlowerSessionBoundBrowserE2E$' -count=1 -v -timeout=6m`. Published Go/browser tunnel, Floe parser and product binding keep one socket/command through 55 s header and 75 s response stalls and SSE silence. Verify cancellation/termination release and oversized body rejection.
