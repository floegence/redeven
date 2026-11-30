---
type: Runtime Contract
title: Runtime transport composition and Env App recovery
tags: [architecture, dependencies, terminal]
lifecycle: contract
reviewed_at: "2026-11-24"
---
# Summary

Flowersec owns acquisition, framing, retries, connection replacement, RPC and streams. Redeven maps product authorization onto one current Env App session; Floeterm owns the terminal lifecycle. Reconnecting restores access to the workspace but does not authorize replaying a user command whose outcome is unknown.

# Contract

Runtime uses terminal-go v0.28.2 and Flowersec Go v7.4.0. Env App and Desktop use Flowersec TypeScript v7.4.0. Public sessions require Transport v5 on both peers and the issuing control plane; there is no wire negotiation. Each Env App shares one current protocol session; switching thread/Activity/Workbench/terminal/file cannot reconnect it. Register complete AI inventory in direct/remote profiles before session freeze; declared methods cannot become router404. Stop is one RPC lifecycle command,no fallback.

Desktop and Runtime require compatibility epoch 74 for this transport. Local UI opens only `StateRoot/local-ui/flowersec-v7/authority.sqlite` and its adjacent `authority.key`, including for key rotation. Startup never imports authorizations from outside that directory. Within it, invalid retained records or a missing decryption key still prevent startup; a valid restart retires outstanding one-shot grants.

Published WebSocketHTTPServerOptions.ApplicationHandler composes Gateway HTTP/Runtime on one TLS endpoint; egress.HTTPSProxy supplies explicit Cloud routing. [Web Center](web-environment-center.md) uses published controller/pinned RuntimeTLS/in-process Connector without new wire/replay. Desktop SSH placementHTTP2 remains separate. [Terminal](runtime-terminal-lifecycle.md) owns framing/history/attachment/warmup.

Env App adapts published artifact sources to exact origin/environment across HTTPS,explicit HTTP,Cloud/private loopback,requiring matching Service Worker control. Reconnect uses discriminated source contract. Map Portal uppercase codes to Floe HTTP classifier; emit canonical Flowersec codes retaining terminal/retryable/Retry-After authority. Desktop generation/revision fences stale updates. One immutable diagnostic view,no business-request replay.

Redeven coordinates its SSH bridge owner with the published acquisition source: wait for Desktop readiness before requesting local credentials and bound the product fetch/body to 15 seconds. Flowersec remains the only protocol retry authority. Failed session HTTP rejects mutations immediately; a retained view never queues them for reconnect. Existing published `SessionError` codes supply terminal-disconnect classification without interpreting message text or changing upstream wire contracts.

Flower HTTP uses bound session fetch, including custom turns and uploads with stable idempotency, limits/cancellation and indeterminate progress until completion. Published `ProxyRequestInit.sessionBound` and host-only `ProxyServerOptions.SessionBoundRequests` remove Env elapsed/header/SSE-idle deadlines, not limits, cancellation or session termination. Generic proxies retain finite defaults; request metadata cannot grant server policy. Desktop request ownership interrupts blocked writes. Floe SSE preserves the flag. Shell model/directory/readiness share session and cancel on invalidation/pause/disposal. No wire extension; [Floret](../ai/floret-thread-runtime.md) owns historical repair.

# Boundaries

Upstream owns acquisition/retry/framing/replacement; product chooses profile and maps authorization. No prose classifiers, fallback URL, second controller, provenance bypass or background renewal. Session diagnostics never admit/reject work, close PTY or pause a session. Desktop bridge observation is not another transport.

# Evidence

## Transport composition
- `redeven:go.mod:10` - Source.
- `redeven:internal/agent/agent.go:20` - Published Flowersec controller, sessions, RPC and byte streams.

## Env App recovery

[Real encrypted-tunnel acceptance](../../internal/runtimeproxy/flower_session_browser_test.go): `REDEVEN_FLOWER_SESSION_ACCEPTANCE=1 go test ./internal/runtimeproxy -run '^TestFlowerSessionBoundBrowserE2E$' -count=1 -v -timeout=6m`. Published Go/browser tunnel, Floe parser and product binding keep one socket/command through 55 s header and 75 s response stalls and SSE silence. Verify cancellation/termination release and oversized body rejection.
