---
type: Runtime Protocol
title: Native Runtime bridge
tags: [runtime, native, ssh, protocol, security]
lifecycle: contract
reviewed_at: "2026-10-22"
---
# Summary

`native-bridge --state-root` attaches to existing Runtime via owner socket. Stdio uses redeven-native-runtime-h2/1 and native-runtime CONNECT. No install, start, address fallback or Desktop credentials. Disconnect releases client only. Keep tokens, artifacts, grants and PSKs transient and unlogged.

# Contract

Use standard Environment layout and `0600` Unix management socket upgrade. Share Desktop’s bounded stdio HTTP/2 with distinct handler and identity. PING after 15 idle seconds. Close after 10 more without ACK.

# Boundaries

Dedicated loopback checks exact authority and native token. Reject Desktop headers. Limit routes to health, Runtime/Environment metadata, access status/unlock/logout and direct artifact issue/spend under current gate and read/write/execute caps.

# Evidence

- `cmd/redeven/native_bridge.go` handles CLI attachment and failure.
- `internal/nativebridge/`
- `internal/stdiobridge/` shares bounded HTTP/2 stdio with Desktop.
