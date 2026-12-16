---
type: Runtime Protocol
title: Native Runtime bridge
tags: [runtime, native, ssh, protocol, security]
lifecycle: contract
reviewed_at: "2026-10-22"
---
# Summary

native-bridge --state-root attaches only to existing Runtime via owner socket. Stdio uses redeven-native-runtime-h2/1 and native-runtime CONNECT. Missing/stopped/incompatible targets fail without install/start/address fallback/Desktop credentials; disconnect releases client only.

# Contract

Use the standard Environment layout and `0600` Unix management socket upgrade. Share Desktop’s bounded stdio HTTP/2 implementation with distinct handler and identity. PING after 15 idle seconds. Close after 10 more without ACK.

# Boundaries

Dedicated loopback checks exact authority and native token, rejecting Desktop headers. Limit routes to health, Runtime/Environment metadata, access status/unlock/logout and direct artifact issue/spend under current gate and read/write/execute caps.

Keep tokens, artifacts, grants and PSKs transient and out of logs.

# Evidence

- `cmd/redeven/native_bridge.go` owns CLI attachment and failure behavior.

- `internal/nativebridge/`

- `internal/stdiobridge/` owns bounded HTTP/2 stdio transport shared with Desktop.
