---
type: Desktop Contract
title: Desktop SSH runtime operations
tags: [desktop, ssh, runtime, process]
lifecycle: contract
reviewed_at: "2026-12-15"
---
# Summary

Desktop uses saved SSH connection/placement for host/container Runtime. Omitted password reuses exact private scope; changes fail during leases and never cross scopes. Explicit passwordless opens try configured keys/agent in batch mode even for password registrations; passive observations may defer.

# Contract

## Authentication and transport

Key transport by normalized destination/port/auth/executable/credential scope. macOS/Linux use ControlMaster. Windows uses bounded native OpenSSH with one child/private Bridge, no WSL or ControlMaster. Never substitute, replay or retry empty.

Keep transient Start/Restart/Update credentials through verification. Never save or accept them for observation. Connect Timeout covers probe/inventory/readiness. Budget package/startup separately. Windows x64 private-stdout askpass accepts passwords/passphrases only. Preserve host trust. Fail closed without helper or secrets in args/files/logs. Bounded includes omit wildcard/negated aliases from picker only. Save exact root and container engine/ID separately from label.

## Connection verification and opening

Limit probes to eight reusable connections and concurrent asset reads. Allow 10 s/request including queue and 30 s total for HTML/assets within caller deadlines. Honor cancellation. Require all assets. Stop on transport failure. Close owned connections only. Redact credentials. Asset failure cannot diagnose missing Runtime.

Stale management permits known placement as dial hint only. Start cancellable Open before checks. Share 30 s across preflight/retry/readiness, 15 s for bridge. On bridge/repeated stall coalesce exact-generation remote `true` (5 s). Local `-O check` cannot prove peer health. Preserve healthy transport. Fence replacements. Canceling one waiter leaves shared verification running. Retire owned masters/children only without QoS changes.

## Execution

Reuse one transport/platform probe per operation. Prepare small helper only for inventory/stop. Start/Stop never build. Update uses public dependencies (Desktop before Env), reports build/acquisition/upload and verifies before mutation. Validate Runtime/Computer/signed plugin archive once before writes (256 MiB compressed, 512 MiB expanded).

Check host `${TMPDIR:-/tmp}` free KiB against compressed size. Report both and stop on measured shortfall. Allow unknown space. Separate upload stall deadline from command timeout, resuming after final write. Exclude password prompt. Broken pipe allows 1 s for SSH diagnostics/exit. Require complete writes and receipt. On failure, stall, cancellation or loss TERM owned command then KILL after 1 s.

Require 0700 managed dirs/bin/executables and 0600 proof/stamps. Preserve live slot on normalization failure. Bind confirmed user/root or saved container ID. Start/Restart/Update/Reinstall may start container. Stop never does and accepts empty scope. Signal verified scope and record before/after. Wipe tolerates helper failure only with direct root isolation.

## Progress and results

Use exact signed GitHub installer without Portal duplicate. Read complete `Downloading Redeven:N%` records for acquisition/transfer. Separate stderr diagnostics from stdout stages. Companion cannot reset progress. Freeze on cancel/failure. Only activation switches slots. Download progress can reach 100% before activation.

Start operations before SSH. Separate connection, engine, preparation, command and readiness. Empty success waits until deadline. Distinguish nonzero exit, blocked Runtime and malformed nonempty output.

# Boundaries

Direct SSH alone grants lifecycle. Desktop controls bounded commands, ordering, deadlines and retries. No remote lock, heartbeat, supervisor or multiple owners. Never signal unrelated processes, substitute containers, delete home or prune globally.

# Evidence

`desktop/src/main/sshTransportManager.ts` and adjacent tests cover transport. `runtimeProbeConnections.test.ts` checks delays, deadlines, missing assets, cancellation and cleanup.
